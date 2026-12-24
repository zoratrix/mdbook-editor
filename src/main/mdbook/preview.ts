// Предпросмотр книги: сборка настоящим mdBook в отдельный каталог и раздача
// результата локальным HTTP-сервером для iframe.
//
// Ключевые гарантии:
//  - сборка никогда не идёт в book/ и не в src/ (см. buildPreview);
//  - перед сборкой проверяется, что все страницы SUMMARY.md существуют —
//    иначе mdBook 0.4.x создал бы их в src/ (create-missing);
//  - при ошибке пересборки прошлый успешный предпросмотр сохраняется;
//  - одновременно выполняется не более одной сборки, последующие запросы
//    объединяются (очередь).

import { createReadStream, promises as fs, type Stats } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import type { PreviewState } from '../../shared/types'
import { buildPreview, type BuildResult } from './build'
import { formatBuildErrors } from './errors'
import { findMissingPages, readSummaryPages, type SummaryPage } from './summary-pages'

export const PREVIEW_DIR_NAME = path.join('.mdbook-editor', 'preview')

/** mdBook можно передать путём или результатом resolveMdbook(). */
export type PreviewMdbook = string | { path?: string; found?: boolean; error?: string }

export interface PreviewPageRef {
  relPath: string
  path?: string
  /** Альтернативное имя абсолютного пути (совместимо с ProjectService.listPages). */
  absolutePath?: string
}

export interface PreviewServiceOptions {
  /** Корень книги (каталог с book.toml). */
  bookRoot: string
  /** Абсолютный путь к каталогу исходников (src). */
  srcDir: string
  /** Путь к mdbook.exe или результат resolveMdbook(). */
  mdbook: PreviewMdbook
  /** Список страниц книги (из парсера SUMMARY). Если не задан — читаем сами. */
  listPages?: () => Promise<PreviewPageRef[]> | PreviewPageRef[]
  /** Уведомление об изменении состояния (для IPC). */
  onUpdate?: (state: PreviewState) => void
  /** Каталог предпросмотра. По умолчанию <bookRoot>/.mdbook-editor/preview. */
  previewDir?: string
  /** Таймаут одной сборки, мс. */
  buildTimeoutMs?: number
}

type PreviewMode = 'start' | 'refresh'

interface PendingRequest {
  page?: string
  mode: PreviewMode
  resolvers: Array<(state: PreviewState) => void>
}

/** Заменяет обратные слэши и убирает ./; возвращает undefined для пустого пути. */
export function normalizePageRel(pageRel: string | undefined | null): string | undefined {
  if (!pageRel) return undefined
  let value = pageRel.trim().replace(/\\/g, '/').split(/[?#]/, 1)[0]
  while (value.startsWith('./')) value = value.slice(2)
  value = value.replace(/^\/+/, '').replace(/\/{2,}/g, '/')
  if (!value || value === '.' || value.split('/').includes('..')) return undefined
  return value
}

/**
 * Преобразует путь страницы (относительно src) в путь HTML внутри вывода.
 * README.md -> index.html; отсутствующий файл -> index.html.
 */
export function pageToPreviewPath(pageRel: string | undefined | null, fileExists = true): string {
  const normalized = normalizePageRel(pageRel)
  if (!normalized || !fileExists) return 'index.html'
  if (/\.html$/i.test(normalized)) return normalized

  const parts = normalized.split('/')
  const base = parts.pop() ?? ''
  const directory = parts.join('/')

  const name = base.replace(/\.md$/i, '').toLowerCase()
  if (name === 'readme') {
    return directory ? `${directory}/index.html` : 'index.html'
  }
  if (/\.md$/i.test(base)) {
    return `${directory ? `${directory}/` : ''}${base.slice(0, -3)}.html`
  }
  return `${normalized}.html`
}

/** URL страницы предпросмотра на локальном сервере. */
export function buildPreviewUrl(
  port: number,
  pageRel: string | undefined | null,
  pageExists = true
): string {
  return previewUrlForPath(port, pageToPreviewPath(pageRel, pageExists))
}

/** URL по уже вычисленному относительному пути HTML. */
export function previewUrlForPath(port: number, relativeHtmlPath: string): string {
  const encoded = relativeHtmlPath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
  return `http://127.0.0.1:${port}/${encoded}`
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm'
}

/** MIME-тип по расширению файла. */
export function mimeTypeForPath(filePath: string): string {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream'
}

/**
 * Безопасно преобразует URL-путь запроса в абсолютный путь файла внутри
 * каталога предпросмотра. Возвращает null при попытке выйти за пределы.
 */
export function resolvePreviewRequestPath(previewDir: string, requestPath: string): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(requestPath.split(/[?#]/, 1)[0] || '/')
  } catch {
    return null
  }
  if (decoded.includes('\0')) return null

  let pathname = decoded.replace(/\\/g, '/')
  const rawSegments = pathname.split('/').filter(Boolean)
  if (rawSegments.includes('..')) return null
  if (!pathname.startsWith('/')) pathname = `/${pathname}`
  pathname = path.posix.normalize(pathname)
  if (pathname.endsWith('/')) pathname += 'index.html'
  if (pathname === '/' || pathname === '') pathname = '/index.html'

  const relative = pathname.replace(/^\/+/, '')
  if (/^[a-zA-Z]:/.test(relative)) return null

  const root = path.resolve(previewDir)
  const resolved = path.resolve(root, ...relative.split('/'))
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`
  if (resolved !== root && !resolved.startsWith(prefix)) return null
  return resolved
}

/** Служба предпросмотра одной книги. */
export class PreviewService {
  private readonly bookRoot: string
  private readonly srcDir: string
  private readonly exe: string
  private readonly summaryPath: string
  private readonly previewDir: string
  private readonly listPages?: () => Promise<PreviewPageRef[]> | PreviewPageRef[]
  private readonly onUpdate?: (state: PreviewState) => void
  private readonly buildTimeoutMs?: number
  private readonly mdbookError?: string

  private state: PreviewState = { open: false, building: false }
  private server: Server | null = null
  private port?: number
  private lastLog = ''
  private lastGood: { page?: string; url?: string; port?: number; builtAt?: number } = {}
  private buildInFlight = false
  private pending: PendingRequest | null = null
  private abortController: AbortController | null = null
  private currentRun: Promise<PreviewState> | null = null
  private stopped = true

  constructor(options: PreviewServiceOptions) {
    this.bookRoot = path.resolve(options.bookRoot)
    this.srcDir = path.resolve(options.srcDir)
    this.summaryPath = path.join(this.srcDir, 'SUMMARY.md')
    this.previewDir = path.resolve(options.previewDir ?? path.join(this.bookRoot, PREVIEW_DIR_NAME))
    this.exe = typeof options.mdbook === 'string' ? options.mdbook : options.mdbook.path ?? ''
    this.mdbookError = typeof options.mdbook === 'string' ? undefined : options.mdbook.error
    this.listPages = options.listPages
    this.onUpdate = options.onUpdate
    this.buildTimeoutMs = options.buildTimeoutMs
  }

  getState(): PreviewState {
    return { ...this.state }
  }

  /** Полный лог последней сборки (stderr + stdout mdBook). */
  getLastLog(): string {
    return this.lastLog
  }

  getPreviewDir(): string {
    return this.previewDir
  }

  /** Запускает предпросмотр и открывает страницу. */
  start(pageRel: string): Promise<PreviewState> {
    this.stopped = false
    return this.request(normalizePageRel(pageRel), 'start')
  }

  /** Пересобирает и открывает страницу (с объединением одновременных запросов). */
  refresh(pageRel: string): Promise<PreviewState> {
    this.stopped = false
    return this.request(normalizePageRel(pageRel), 'refresh')
  }

  /** Останавливает сервер, отменяет сборку и очищает каталог предпросмотра. */
  async stop(): Promise<void> {
    this.stopped = true
    const pending = this.pending
    this.pending = null
    pending?.resolvers.forEach((resolve) => resolve(this.getState()))

    this.abortController?.abort()
    const running = this.currentRun
    if (running) {
      await Promise.race([running.catch(() => undefined), delay(5_000)])
    }

    await this.closeServer()
    await fs.rm(this.previewDir, { recursive: true, force: true }).catch(() => undefined)
    this.lastGood = {}
    this.setState({ open: false, building: false, url: undefined, port: undefined, error: undefined })
  }

  private request(page: string | undefined, mode: PreviewMode): Promise<PreviewState> {
    return new Promise<PreviewState>((resolve) => {
      if (this.buildInFlight) {
        if (this.pending) {
          this.pending.page = page
          this.pending.mode = mode
          this.pending.resolvers.push(resolve)
        } else {
          this.pending = { page, mode, resolvers: [resolve] }
        }
        return
      }
      const run = this.run(page, mode)
      this.currentRun = run
      void run.then(resolve, () => resolve(this.getState()))
    })
  }

  private async run(page: string | undefined, mode: PreviewMode): Promise<PreviewState> {
    this.buildInFlight = true
    try {
      return await this.execute(page, mode)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return this.failState(`Не удалось выполнить предпросмотр: ${message}`)
    } finally {
      this.buildInFlight = false
      this.currentRun = null
      const next = this.pending
      this.pending = null
      if (next && !this.stopped) {
        const promise = this.run(next.page, next.mode)
        this.currentRun = promise
        promise.then(
          (state) => next.resolvers.forEach((resolve) => resolve(state)),
          () => next.resolvers.forEach((resolve) => resolve(this.getState()))
        )
      } else if (next) {
        next.resolvers.forEach((resolve) => resolve(this.getState()))
      }
    }
  }

  private async execute(page: string | undefined, mode: PreviewMode): Promise<PreviewState> {
    if (this.stopped) return this.getState()
    if (!this.exe) {
      return this.failState(
        `mdBook не найден: предпросмотр невозможен без mdbook.exe.${
          this.mdbookError ? ` (${this.mdbookError})` : ''
        }`
      )
    }

    const pages = await this.collectPages()
    if (pages.length === 0) {
      return this.failState('В SUMMARY.md не найдено ни одной главы — предпросмотр невозможен.')
    }

    const missing = await findMissingPages(pages)
    if (missing.length > 0) {
      const list = missing
        .slice(0, 5)
        .map((entry) => entry.relPath)
        .join(', ')
      const suffix = missing.length > 5 ? ` и ещё ${missing.length - 5}` : ''
      return this.failState(
        `Не хватает файлов глав: ${list}${suffix}. Предпросмотр отменён, чтобы mdBook ` +
          'не создал эти файлы автоматически в папке src.'
      )
    }

    const requested = page ?? pages[0]?.relPath
    if (requested && !pages.some((entry) => samePath(entry.relPath, requested))) {
      return this.failState(`Страница не входит в SUMMARY.md: ${requested}`)
    }

    this.setState({ building: true, error: undefined })
    await fs.mkdir(this.previewDir, { recursive: true }).catch(() => undefined)

    const controller = new AbortController()
    this.abortController = controller
    let result: BuildResult
    try {
      result = await buildPreview({
        bookRoot: this.bookRoot,
        exe: this.exe,
        destDir: this.previewDir,
        signal: controller.signal,
        timeoutMs: this.buildTimeoutMs
      })
    } finally {
      this.abortController = null
    }
    this.lastLog = result.log

    if (result.cancelled && this.stopped) return this.getState()

    if (!result.ok) {
      const errorText =
        formatBuildErrors(result.errors) ||
        `Сборка mdBook завершилась с кодом ${result.code}${result.timedOut ? ' (таймаут)' : ''}.`
      debugLog(`build failed: ${errorText}`)
      return this.failState(errorText)
    }

    const port = await this.ensureServer()
    const builtAt = Date.now()
    let htmlPath = pageToPreviewPath(requested, true)
    if (!(await isFile(path.join(this.previewDir, ...htmlPath.split('/'))))) {
      htmlPath = 'index.html'
    }
    const url = previewUrlForPath(port, htmlPath)

    this.lastGood = { page: requested, url, port, builtAt }
    const state: PreviewState = {
      open: true,
      building: false,
      url,
      port,
      page: requested,
      error: undefined,
      lastBuiltAt: builtAt
    }
    this.setState(state)
    debugLog(`preview ready (${mode}): ${url}`)
    return this.getState()
  }

  private async collectPages(): Promise<SummaryPage[]> {
    let pages: PreviewPageRef[]
    if (this.listPages) {
      pages = await this.listPages()
    } else {
      pages = await readSummaryPages(this.summaryPath)
    }

    const result: SummaryPage[] = []
    const seen = new Set<string>()
    for (const page of pages) {
      const relPath = normalizePageRel(page.relPath)
      if (!relPath) continue
      const key = relPath.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      const absolutePath = page.path ?? page.absolutePath
      result.push({
        relPath,
        path: absolutePath
          ? path.resolve(absolutePath)
          : path.join(this.srcDir, ...relPath.split('/'))
      })
    }
    return result
  }

  private failState(message: string): PreviewState {
    const keepPreview = Boolean(this.server && this.lastGood.url)
    if (keepPreview) {
      this.setState({ building: false, error: message })
      return this.getState()
    }

    void this.closeServer()
    this.setState({
      open: false,
      building: false,
      error: message,
      url: undefined,
      port: undefined,
      page: undefined
    })
    return this.getState()
  }

  private setState(patch: Partial<PreviewState>): void {
    this.state = { ...this.state, ...patch }
    if (!this.onUpdate) return
    try {
      this.onUpdate(this.getState())
    } catch (error) {
      debugLog(`onUpdate failed: ${String(error)}`)
    }
  }

  private async ensureServer(): Promise<number> {
    if (this.server && this.port) return this.port

    const server = createServer((request, response) => {
      void this.handleRequest(request, response)
    })
    const port = await new Promise<number>((resolve, reject) => {
      const onError = (error: Error): void => {
        server.off('listening', onListening)
        reject(error)
      }
      const onListening = (): void => {
        server.off('error', onError)
        const address = server.address() as AddressInfo | null
        resolve(address?.port ?? 0)
      }
      server.once('error', onError)
      server.once('listening', onListening)
      server.listen(0, '127.0.0.1')
    })
    this.server = server
    this.port = port
    debugLog(`server listening on 127.0.0.1:${port}`)
    return port
  }

  private async closeServer(): Promise<void> {
    const server = this.server
    this.server = null
    this.port = undefined
    if (!server) return
    await new Promise<void>((resolve) => {
      const done = (): void => resolve()
      try {
        server.close(done)
      } catch {
        resolve()
      }
      const timer = setTimeout(() => {
        try {
          server.closeAllConnections?.()
        } catch {
          // ignore
        }
        resolve()
      }, 2_000)
      timer.unref?.()
      try {
        server.closeAllConnections?.()
      } catch {
        // ignore
      }
    })
  }

  private async handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const method = request.method ?? 'GET'
    if (method !== 'GET' && method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('Method Not Allowed')
      return
    }

    try {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1')
      const filePath = resolvePreviewRequestPath(this.previewDir, url.pathname)
      if (!filePath) {
        response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' })
        response.end('Forbidden')
        return
      }

      let target = filePath
      let stat = await statFile(target)
      if (!stat && !path.extname(target)) {
        target = `${target}.html`
        stat = await statFile(target)
      }

      if (!stat) {
        const notFound = path.join(this.previewDir, '404.html')
        const notFoundStat = await statFile(notFound)
        if (notFoundStat) {
          await this.sendFile(response, notFound, notFoundStat, 404, method === 'HEAD')
        } else {
          response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
          response.end(method === 'HEAD' ? undefined : '404 Not Found')
        }
        return
      }

      if (stat.isDirectory()) {
        await this.sendFile(
          response,
          path.join(target, 'index.html'),
          await statFile(path.join(target, 'index.html')),
          200,
          method === 'HEAD'
        )
        return
      }

      await this.sendFile(response, target, stat, 200, method === 'HEAD')
    } catch (error) {
      debugLog(`request failed: ${String(error)}`)
      if (!response.headersSent) {
        response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
      }
      response.end('Internal preview error')
    }
  }

  private async sendFile(
    response: ServerResponse,
    filePath: string,
    stat: Stats | null,
    status: number,
    headOnly: boolean
  ): Promise<void> {
    if (!stat || !stat.isFile()) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end(headOnly ? undefined : '404 Not Found')
      return
    }

    response.writeHead(status, {
      'Content-Type': mimeTypeForPath(filePath),
      'Content-Length': String(stat.size),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    })
    if (headOnly) {
      response.end()
      return
    }

    await new Promise<void>((resolve) => {
      const stream = createReadStream(filePath)
      stream.on('error', () => {
        if (!response.headersSent) response.writeHead(500)
        response.end()
        resolve()
      })
      stream.on('end', resolve)
      stream.pipe(response)
    })
  }
}

async function statFile(filePath: string): Promise<Stats | null> {
  try {
    return await fs.stat(filePath)
  } catch {
    return null
  }
}

async function isFile(filePath: string): Promise<boolean> {
  const stat = await statFile(filePath)
  return Boolean(stat?.isFile())
}

function samePath(a: string, b: string): boolean {
  return a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase()
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    timer.unref?.()
  })
}

function debugLog(message: string): void {
  if (process.env.NODE_ENV === 'development') console.debug(`[preview] ${message}`)
}
