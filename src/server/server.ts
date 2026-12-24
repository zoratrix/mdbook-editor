// Локальный HTTP+SSE сервер браузерной версии MDBook Editor.
//
// Заменяет IPC Electron: тот же набор операций, что в src/main/index.ts, но
// поверх HTTP на 127.0.0.1 с токеном приложения. Не импортирует electron.
import crypto from 'node:crypto'
import fs from 'node:fs'
import http, { type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import type {
  AppSettings,
  BookData,
  PageCreateInput,
  PageDeleteInput,
  PageMoveInput,
  PagePartInput,
  PageRenameInput,
  PageSeparatorInput,
  PagesResult,
  RecoveryItem,
  SaveResult
} from '../shared/types'
import { projectService } from '../main/project'
import { pageService } from '../main/pages'
import { importImageIntoBook } from '../main/image-import'
import { searchBook } from '../main/search'
import { ensureBookStyle } from '../main/book-style'
import { initializeBook, inspectBookFolder } from '../main/book-init'
import { clearJournal, findRecoverable, writeJournal } from '../main/fsutil'
import { isInside } from '../core/paths'
import {
  ApiError,
  optionalString,
  readJsonBody,
  requireString,
  sendJson,
  serveStaticFile
} from './http-util'
import { MdbookManager } from './mdbook'
import { pickFolder, pickImageFile, openExternalUrl, revealInFolder } from './shell'
import { resolveAppDataDir, SettingsStore } from './settings'
import { BookWatcher } from './watcher'

const IDLE_SHUTDOWN_MS = 15_000
const IDLE_RECHECK_MS = 5_000
const JOURNAL_MIN_INTERVAL_MS = 2_000

export interface AppServerOptions {
  /** Каталог дистрибутива: в нём renderer/, server/, resources/ (webapp). */
  appRoot: string
  port?: number
  token?: string
  /** Дополнительный приёмник лога (по умолчанию только файл server.log). */
  log?: (line: string) => void
  onShutdown?: (reason: string) => void
}

export class AppServer {
  private readonly appRoot: string
  private readonly token: string
  private readonly rendererRoot: string
  private readonly settings: SettingsStore
  private readonly watcher: BookWatcher
  private readonly mdbook: MdbookManager
  private readonly onShutdown?: (reason: string) => void
  private readonly clients = new Set<ServerResponse>()
  private readonly journalTimes = new Map<string, number>()
  private readonly startedAt = Date.now()

  private server: Server | null = null
  private port = 0
  private idleTimer: NodeJS.Timeout | null = null
  private busy = 0
  private shuttingDown = false
  private shutdownPromise: Promise<void> | null = null

  constructor(private readonly options: AppServerOptions) {
    this.appRoot = path.resolve(options.appRoot)
    this.rendererRoot = path.join(this.appRoot, 'renderer')
    this.token = options.token && options.token.length >= 8 ? options.token : crypto.randomBytes(16).toString('hex')
    this.onShutdown = options.onShutdown
    this.settings = new SettingsStore(resolveAppDataDir(), (message) => this.log(message))
    this.watcher = new BookWatcher((payload) => this.broadcast('book-changed', payload))
    this.mdbook = new MdbookManager(
      this.appRoot,
      this.settings,
      (state) => this.broadcast('preview-update', state),
      (message) => this.log(message)
    )
  }

  get currentPort(): number {
    return this.port
  }

  get appToken(): string {
    return this.token
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}/?token=${encodeURIComponent(this.token)}`
  }

  async start(): Promise<{ port: number; url: string }> {
    if (this.server) return { port: this.port, url: this.url }
    this.server = http.createServer((request, response) => {
      void this.handle(request, response)
    })
    this.server.on('clientError', (_error, socket) => {
      try {
        socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')
      } catch {
        /* сокет уже закрыт */
      }
    })
    this.port = await listen(this.server, this.options.port)
    this.log(`server: слушаю 127.0.0.1:${this.port} (PID ${process.pid})`)
    this.log(`server: renderer=${this.rendererRoot}`)
    return { port: this.port, url: this.url }
  }

  async stop(reason = 'stop'): Promise<void> {
    return this.shutdown(reason)
  }

  // ─── Логирование и события ─────────────────────────────────────────────────

  private log(message: string): void {
    const line = `${new Date().toISOString()} ${message}`
    try {
      fs.appendFileSync(path.join(this.appRoot, 'server.log'), line + '\n', 'utf8')
    } catch {
      /* лог не критичен */
    }
  }

  private broadcast(event: string, payload: unknown): void {
    if (this.clients.size === 0) return
    const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`
    for (const client of [...this.clients]) {
      try {
        client.write(data)
      } catch {
        this.clients.delete(client)
      }
    }
  }

  // ─── HTTP ─────────────────────────────────────────────────────────────────

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      const url = new URL(request.url ?? '/', `http://127.0.0.1:${this.port}`)
      const pathname = url.pathname

      if (!pathname.startsWith('/api/')) {
        await serveStaticFile(this.rendererRoot, pathname, response)
        return
      }

      if (pathname === '/api/asset' && (request.method ?? 'GET') === 'GET') {
        if (!this.checkToken(request, url)) {
          sendJson(response, 403, { error: 'Неверный токен приложения' })
          return
        }
        await this.serveAsset(url, response)
        return
      }

      if (!this.checkToken(request, url)) {
        sendJson(response, 403, { error: 'Неверный токен приложения' })
        return
      }

      const method = request.method ?? 'GET'

      if (pathname === '/api/events' && method === 'GET') {
        this.openEventStream(request, response)
        return
      }

      if (method === 'GET') {
        const result = await this.handleGet(pathname)
        sendJson(response, 200, result)
        return
      }

      if (method !== 'POST') {
        sendJson(response, 405, { error: 'Метод не поддерживается' })
        return
      }

      const body = await readJsonBody(request)
      const result = await this.handlePost(pathname, body)
      sendJson(response, 200, result === undefined ? {} : result)
    } catch (error) {
      if (error instanceof ApiError) {
        sendJson(response, error.status, { error: error.message })
        return
      }
      const message = error instanceof Error ? error.message : String(error)
      this.log(`api: ошибка: ${message}`)
      sendJson(response, 500, { error: message })
    }
  }

  /** Отдаёт изображение из книги для визуального редактора. */
  private async serveAsset(url: URL, response: ServerResponse): Promise<void> {
    const config = projectService.current
    if (!config) {
      sendJson(response, 404, { error: 'Книга не открыта' })
      return
    }
    const pageRel = url.searchParams.get('page') ?? ''
    const src = url.searchParams.get('src') ?? ''
    const clean = src.split('#')[0]?.split('?')[0] ?? ''
    if (!clean || /^[a-z][a-z0-9+.-]*:/i.test(clean) || clean.startsWith('//')) {
      sendJson(response, 404, { error: 'Недопустимый путь к изображению' })
      return
    }
    const pageDir = path.posix.dirname(pageRel.replace(/\\/g, '/'))
    const absolute = path.resolve(
      config.srcDir,
      pageDir === '.' ? '' : pageDir,
      clean.replace(/\\/g, '/').replace(/^\/+/, '')
    )
    const mime = imageMimeFor(absolute)
    if (!mime || !isInside(config.srcDir, absolute) || !fs.existsSync(absolute)) {
      sendJson(response, 404, { error: 'Изображение не найдено' })
      return
    }
    try {
      const data = await fs.promises.readFile(absolute)
      response.writeHead(200, {
        'Content-Type': mime,
        'Cache-Control': 'no-cache',
        'Content-Length': data.length
      })
      response.end(data)
    } catch {
      sendJson(response, 404, { error: 'Не удалось прочитать изображение' })
    }
  }

  private checkToken(request: IncomingMessage, url: URL): boolean {    const header = request.headers['x-app-token']
    if (typeof header === 'string' && safeEqual(header, this.token)) return true
    const query = url.searchParams.get('token')
    return query !== null && safeEqual(query, this.token)
  }

  private async handleGet(pathname: string): Promise<unknown> {
    switch (pathname) {
      case '/api/health':
        return {
          ok: true,
          pid: process.pid,
          port: this.port,
          uptimeMs: Date.now() - this.startedAt,
          appRoot: this.appRoot
        }
      case '/api/preview/state':
        return this.mdbook.getPreviewState()
      case '/api/recovery':
        return this.recovery()
      case '/api/settings':
        return this.settings.get()
      case '/api/book/refresh': {
        if (!projectService.current) throw new ApiError(400, 'Книга не открыта')
        const book = projectService.reloadBook()
        book.mdbook = await this.mdbook.info()
        return book
      }
      default:
        throw new ApiError(404, `Неизвестный запрос: ${pathname}`)
    }
  }

  private async handlePost(
    pathname: string,
    body: Record<string, unknown>
  ): Promise<unknown> {
    switch (pathname) {
      case '/api/open-book-dialog': {
        const picked = await pickFolder()
        if (picked.error) throw new ApiError(500, picked.error)
        if (!picked.path) return null
        return this.attachBook(picked.path)
      }
      case '/api/open-book':
        return this.attachBook(requireString(body, 'root'))
      case '/api/choose-book-folder': {
        const picked = await pickFolder()
        if (picked.error) throw new ApiError(500, picked.error)
        return picked.path
      }
      case '/api/inspect-book-folder':
        return inspectBookFolder(requireString(body, 'root'))
      case '/api/initialize-book': {
        const root = requireString(body, 'root')
        await initializeBook(root, { title: optionalString(body, 'title') })
        return this.attachBook(root)
      }
      case '/api/close-book':
        await this.closeBook()
        return {}
      case '/api/read-page':
        return projectService.readPage(requireString(body, 'relPath'))
      case '/api/save-page': {
        const relPath = requireString(body, 'relPath')
        const text = body.text
        if (typeof text !== 'string') throw new ApiError(400, 'Не передано поле «text»')
        const expectedHash = optionalString(body, 'expectedHash') ?? ''
        const result: SaveResult = await projectService.savePage(relPath, text, expectedHash)
        if (result.ok) {
          await pageService.syncTitleFromContent(relPath, text).catch(() => false)
          this.mdbook.refreshAfterSave(relPath)
        }
        return result
      }
      case '/api/write-journal': {
        const relPath = requireString(body, 'relPath')
        const text = body.text
        if (typeof text !== 'string') throw new ApiError(400, 'Не передано поле «text»')
        const config = projectService.current
        if (!config) return {}
        const key = `${config.root}:${relPath}`
        const now = Date.now()
        const last = this.journalTimes.get(key) ?? 0
        if (now - last < JOURNAL_MIN_INTERVAL_MS) return {}
        this.journalTimes.set(key, now)
        await writeJournal(config.root, relPath, text, '')
        return {}
      }
      case '/api/clear-journal': {
        const relPath = requireString(body, 'relPath')
        const config = projectService.current
        if (config) await clearJournal(config.root, relPath)
        return {}
      }
      case '/api/build':
        return this.withBusy(() => this.mdbook.build())
      case '/api/preview/start': {
        const pageRel = optionalString(body, 'pageRel') ?? ''
        return this.withBusy(() => this.mdbook.startPreview(pageRel))
      }
      case '/api/preview/refresh': {
        const pageRel = optionalString(body, 'pageRel') ?? ''
        return this.withBusy(() => this.mdbook.refreshPreview(pageRel))
      }
      case '/api/preview/stop':
        await this.mdbook.stopPreview()
        return {}
      case '/api/open-external':
        await openExternalUrl(requireString(body, 'url'))
        return {}
      case '/api/reveal-in-folder': {
        const config = projectService.current
        const absPath = requireString(body, 'absPath')
        if (!config || !isInside(config.root, absPath)) {
          throw new ApiError(400, 'Путь находится вне открытой книги')
        }
        await revealInFolder(absPath)
        return {}
      }
      case '/api/get-settings':
        return this.settings.get()
      case '/api/set-settings':
        return this.settings.update(sanitizeSettingsPatch(body.patch))
      case '/api/pages/create':
        return this.pageOperation(() => pageService.createPage(body as unknown as PageCreateInput))
      case '/api/pages/rename':
        return this.pageOperation(() => pageService.renamePage(body as unknown as PageRenameInput))
      case '/api/pages/delete':
        return this.pageOperation(() => pageService.deletePage(body as unknown as PageDeleteInput))
      case '/api/pages/move':
        return this.pageOperation(() => pageService.movePage(body as unknown as PageMoveInput))
      case '/api/pages/create-part':
        return this.pageOperation(() => pageService.createPart(body as unknown as PagePartInput))
      case '/api/pages/create-separator':
        return this.pageOperation(() =>
          pageService.createSeparator(body as unknown as PageSeparatorInput)
        )
      case '/api/image/pick': {
        const config = projectService.current
        if (!config) throw new ApiError(400, 'Книга не открыта')
        const pageRel = requireString(body, 'pageRel')
        const picked = await pickImageFile()
        if (picked.error) throw new ApiError(500, picked.error)
        if (!picked.path) return null
        return importImageIntoBook(config.srcDir, pageRel, picked.path)
      }
      case '/api/search': {
        const config = projectService.current
        if (!config) throw new ApiError(400, 'Книга не открыта')
        const query = requireString(body, 'query')
        return searchBook(config.srcDir, query)
      }
      case '/api/book/ensure-style':
        return ensureBookStyle()
      default:
        throw new ApiError(404, `Неизвестный запрос: ${pathname}`)
    }
  }

  private async withBusy<T>(action: () => Promise<T>): Promise<T> {
    this.busy += 1
    try {
      return await action()
    } finally {
      this.busy -= 1
      this.maybeScheduleIdleExit()
    }
  }

  /** Структурная операция: сохранить сведения о mdBook и обновить предпросмотр. */
  private async pageOperation(action: () => Promise<PagesResult>): Promise<PagesResult> {
    const result = await this.withBusy(action)
    try {
      const info = await this.mdbook.info()
      result.book.mdbook = info
      if (info.found) this.mdbook.refreshAfterSave('SUMMARY.md')
    } catch {
      /* сведения о mdBook не критичны для результата операции */
    }
    return result
  }

  private async recovery(): Promise<RecoveryItem[]> {
    const config = projectService.current
    if (!config) return []
    const items = await findRecoverable(config.root, config.srcDir)
    return items.map((item) => ({
      relPath: item.relPath,
      text: item.text,
      savedAt: item.savedAt
    }))
  }

  // ─── Книга ────────────────────────────────────────────────────────────────

  private async attachBook(root: string): Promise<BookData> {
    const trimmed = root.trim()
    if (!trimmed) throw new ApiError(400, 'Не указан путь к книге')
    const book = projectService.open(trimmed)
    await this.watcher.stop()
    await this.mdbook.dispose()
    this.settings.rememberRecentBook(book.config.root)
    book.mdbook = await this.mdbook.setup()
    this.watcher.start(book.config)
    this.log(`book: открыта «${book.config.title}» (${book.config.root}), mdbook found=${book.mdbook.found}`)
    return book
  }

  private async closeBook(): Promise<void> {
    await this.watcher.stop()
    await this.mdbook.stopPreview()
    await this.mdbook.dispose()
    projectService.close()
    this.log('book: закрыта')
  }

  // ─── SSE и автозавершение ─────────────────────────────────────────────────

  private openEventStream(request: IncomingMessage, response: ServerResponse): void {
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    })
    response.write(': connected\n\n')

    this.clients.add(response)
    if (this.idleTimer) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }

    const ping = setInterval(() => {
      try {
        response.write(': ping\n\n')
      } catch {
        /* соединение закрыто */
      }
    }, 20_000)

    const cleanup = (): void => {
      clearInterval(ping)
      if (!this.clients.delete(response)) return
      try {
        response.end()
      } catch {
        /* ignore */
      }
      this.maybeScheduleIdleExit()
    }
    request.on('close', cleanup)
    response.on('close', cleanup)
    this.log(`sse: подключился клиент (${this.clients.size})`)
  }

  private maybeScheduleIdleExit(): void {
    if (this.shuttingDown || this.idleTimer || this.clients.size > 0) return
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null
      void this.tryIdleExit()
    }, IDLE_SHUTDOWN_MS)
  }

  private async tryIdleExit(): Promise<void> {
    if (this.shuttingDown || this.clients.size > 0) return
    if (this.busy > 0) {
      this.idleTimer = setTimeout(() => {
        this.idleTimer = null
        void this.tryIdleExit()
      }, IDLE_RECHECK_MS)
      return
    }
    const preview = this.mdbook.getPreviewState()
    if (preview.building) {
      this.idleTimer = setTimeout(() => {
        this.idleTimer = null
        void this.tryIdleExit()
      }, IDLE_RECHECK_MS)
      return
    }
    if (preview.open) {
      this.log('idle: окно приложения закрыто — останавливаю предпросмотр')
      await this.mdbook.stopPreview()
    }
    this.log('idle: нет подключённых окон 15 с — завершаю сервер')
    await this.shutdown('idle')
  }

  private async shutdown(reason: string): Promise<void> {
    if (this.shutdownPromise) return this.shutdownPromise
    this.shuttingDown = true
    if (this.idleTimer) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
    for (const client of [...this.clients]) {
      try {
        client.end()
      } catch {
        /* ignore */
      }
    }
    this.clients.clear()

    this.shutdownPromise = (async () => {
      this.log(`shutdown: ${reason}`)
      await this.watcher.stop()
      await this.mdbook.dispose()
      projectService.close()
      await new Promise<void>((resolve) => {
        const server = this.server
        if (!server) {
          resolve()
          return
        }
        server.close(() => resolve())
        setTimeout(resolve, 2_000).unref()
      })
      this.server = null
      try {
        this.onShutdown?.(reason)
      } catch {
        /* ignore */
      }
    })()
    return this.shutdownPromise
  }
}

// ─── Вспомогательные функции ────────────────────────────────────────────────

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, 'utf8')
  const b = Buffer.from(right, 'utf8')
  if (a.length !== b.length) return false
  try {
    return crypto.timingSafeEqual(a, b)
  } catch {
    return false
  }
}

function listen(server: Server, port: number | undefined): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const attempt = (candidate: number, allowFallback: boolean): void => {
      const onError = (error: NodeJS.ErrnoException): void => {
        server.removeListener('error', onError)
        if (allowFallback && (error.code === 'EADDRINUSE' || error.code === 'EACCES')) {
          attempt(0, false)
          return
        }
        reject(error)
      }
      server.once('error', onError)
      server.listen(candidate, '127.0.0.1', () => {
        server.removeListener('error', onError)
        resolve((server.address() as AddressInfo).port)
      })
    }
    attempt(port ?? 0, port !== undefined)
  })
}

function sanitizeSettingsPatch(raw: unknown): Partial<AppSettings> {
  const patch: Partial<AppSettings> = {}
  if (raw === null || typeof raw !== 'object') return patch
  const body = raw as Record<string, unknown>
  if (typeof body.mdbookPath === 'string') patch.mdbookPath = body.mdbookPath.trim()
  if (typeof body.lastBookPath === 'string') patch.lastBookPath = body.lastBookPath
  if (typeof body.autoSaveMs === 'number' && Number.isFinite(body.autoSaveMs)) {
    patch.autoSaveMs = Math.min(Math.max(300, Math.round(body.autoSaveMs)), 10_000)
  }
  if (body.theme === 'light' || body.theme === 'dark') patch.theme = body.theme
  if (Array.isArray(body.recentBooks)) {
    patch.recentBooks = body.recentBooks.filter((item): item is string => typeof item === 'string')
  }
  return patch
}

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon'
}

function imageMimeFor(absolutePath: string): string | undefined {
  return IMAGE_MIME[path.extname(absolutePath).toLowerCase()]
}
