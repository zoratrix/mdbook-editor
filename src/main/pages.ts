// Сервис управления страницами книги: create/rename/delete/move.
//
// Работает поверх ProjectService (открытая книга, SUMMARY, страницы) и
// core/summaryEdit (локальное редактирование SUMMARY.md). Все изменения —
// атомарные, с резервной копией SUMMARY.md и файлов; при ошибке выполняется
// откат. Удалённые файлы не уничтожаются, а перемещаются в
// <bookRoot>/.mdbook-editor/trash/<timestamp>/.

import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import type {
  BookConfig,
  BookData,
  PageCreateInput,
  PageDeleteInput,
  PageMoveInput,
  PagePartInput,
  PageRenameInput,
  PageSeparatorInput,
  PagesResult
} from '../shared/types'
import { isInside, normalizeRelPath, toPosix } from '../core/paths'
import { parseSummary } from '../core/summary'
import {
  insertChapterEntry,
  insertPartTitle,
  insertSeparator,
  moveChapterEntry,
  removeChapterEntry,
  updateChapterEntry,
  validateChapterTitle,
  validatePageRelPath
} from '../core/summaryEdit'
import {
  atomicWriteFile,
  backupFile,
  editorDir,
  readTextFile
} from './fsutil'
import { projectService, ProjectService } from './project'

const CYRILLIC: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh',
  щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya'
}

/** Транслитерация названия в безопасное имя файла (латиница, нижний регистр, дефисы). */
export function slugifyTitle(title: string): string {
  const lower = title.toLowerCase()
  let result = ''
  for (const char of lower) {
    if (CYRILLIC[char] !== undefined) {
      result += CYRILLIC[char]
    } else if (/[a-z0-9]/.test(char)) {
      result += char
    } else if (char === ' ' || char === '-' || char === '_' || char === '.') {
      result += '-'
    }
  }
  const slug = result
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/g, '')
  return slug || 'page'
}

/** Проверяет имя файла страницы (только basename, .md, допустимые символы Windows). */
export function validatePageFileName(value: string): string {
  let fileName = String(value ?? '').trim()
  if (!fileName) throw new Error('Имя файла не может быть пустым.')
  if (fileName.includes('/') || fileName.includes('\\')) {
    throw new Error('Имя файла не должно содержать путь — только имя, например new-page.md.')
  }
  if (/[<>:"|?*\u0000-\u001f]/.test(fileName)) {
    throw new Error('Имя файла содержит недопустимые для Windows символы: < > : " | ? *')
  }
  if (!/\.md$/i.test(fileName)) fileName += '.md'
  if (fileName === '.md' || fileName.startsWith('.')) {
    throw new Error('Имя файла не должно начинаться с точки.')
  }
  return fileName
}

export interface LinkRewriteResult {
  text: string
  replacements: number
}

/**
 * Заменяет относительные ссылки на страницу oldRel ссылками на newRel.
 * Не трогает блоки кода (```/~~~), инлайн-код и внешние/абсолютные ссылки.
 */
export function rewriteRelativePageLinks(
  markdown: string,
  sourceRel: string,
  oldRel: string,
  newRel: string
): LinkRewriteResult {
  const sourceDir = posixDir(sourceRel)
  const lines = splitWithEndings(markdown)
  const out: string[] = []
  let replacements = 0
  let fence: { char: string; length: number } | null = null

  const rewriteDestination = (destination: string): string | null => {
    const trimmed = destination.trim()
    if (!trimmed) return null
    let inner = trimmed
    let suffix = ''
    let angled = false
    if (trimmed.startsWith('<')) {
      const close = trimmed.indexOf('>')
      if (close < 0) return null
      inner = trimmed.slice(1, close)
      suffix = trimmed.slice(close + 1)
      angled = true
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(inner)) return null
    if (inner.startsWith('/') || inner.startsWith('#')) return null
    if (!suffix) {
      const hashIndex = inner.search(/[?#]/)
      if (hashIndex >= 0) {
        suffix = inner.slice(hashIndex)
        inner = inner.slice(0, hashIndex)
      }
    }
    if (!inner) return null
    let decoded = inner.replace(/\\/g, '/')
    try {
      decoded = decodeURIComponent(decoded)
    } catch {
      // оставляем как есть
    }
    const resolved = path.posix.normalize(path.posix.join(sourceDir, decoded))
    if (resolved !== oldRel) return null

    let relative = path.posix.relative(sourceDir, newRel)
    if (!relative) relative = path.posix.basename(newRel)
    if (!angled && destination.trim().startsWith('./') && !relative.startsWith('.')) {
      relative = `./${relative}`
    }
    replacements += 1
    if (angled) return `<${relative}${suffix}>`
    return /[\s()<>]/.test(relative) ? `<${relative}>${suffix}` : `${relative}${suffix}`
  }

  for (const line of lines) {
    const fenceMatch = line.text.match(/^\s*(`{3,}|~{3,})/)
    if (fenceMatch) {
      const marker = fenceMatch[1]!
      if (!fence) fence = { char: marker[0]!, length: marker.length }
      else if (marker[0] === fence.char && marker.length >= fence.length) fence = null
      out.push(line.text + line.ending)
      continue
    }
    if (fence) {
      out.push(line.text + line.ending)
      continue
    }

    let processed = line.text
    const codeSpans: string[] = []
    processed = processed.replace(/(`+)([\s\S]*?)\1/g, (span) => {
      const token = `\u0000CODE${codeSpans.length}\u0000`
      codeSpans.push(span)
      return token
    })

    processed = processed.replace(
      /(!?\[[^\]]*\]\(\s*)(<[^>]*>[^\s)]*|[^)\s]+)(\s*(?:"[^"]*")?\s*\))/g,
      (all, before: string, destination: string, after: string) => {
        const rewritten = rewriteDestination(destination)
        return rewritten === null ? all : `${before}${rewritten}${after}`
      }
    )

    const definition = processed.match(/^(\s*\[[^\]]+\]:\s*)(<[^>]*>[^\s]*|\S+)(.*)$/)
    if (definition) {
      const rewritten = rewriteDestination(definition[2]!)
      if (rewritten !== null) {
        processed = `${definition[1]}${rewritten}${definition[3]}`
      }
    }

    for (let index = 0; index < codeSpans.length; index++) {
      processed = processed.replace(`\u0000CODE${index}\u0000`, codeSpans[index]!)
    }
    out.push(processed + line.ending)
  }

  return { text: out.join(''), replacements }
}

export class PageService {
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly project: ProjectService = projectService) {}

  createPage(input: PageCreateInput): Promise<PagesResult> {
    return this.enqueue(() => this.createPageInternal(input))
  }

  renamePage(input: PageRenameInput): Promise<PagesResult> {
    return this.enqueue(() => this.renamePageInternal(input))
  }

  deletePage(input: PageDeleteInput): Promise<PagesResult> {
    return this.enqueue(() => this.deletePageInternal(input))
  }

  movePage(input: PageMoveInput): Promise<PagesResult> {
    return this.enqueue(() => this.movePageInternal(input))
  }

  /** Раздел (часть книги) — заголовок `# Название` в SUMMARY.md. */
  createPart(input: PagePartInput): Promise<PagesResult> {
    return this.enqueue(() => this.createPartInternal(input))
  }

  /** Горизонтальный разделитель `---` в SUMMARY.md. */
  createSeparator(input: PageSeparatorInput): Promise<PagesResult> {
    return this.enqueue(() => this.createSeparatorInternal(input))
  }

  /**
   * Обратная синхронизация: если на странице изменён первый H1,
   * обновляет название главы в SUMMARY.md.
   */
  async syncTitleFromContent(relPath: string, text: string): Promise<boolean> {
    const config = this.requireConfig()
    const normalized = validatePageRelPath(relPath)
    const heading = extractFirstH1(text)
    if (!heading) return false
    const summaryText = this.readSummary()
    const parsed = parseSummary(summaryText)
    const entry = parsed.pages.find((page) => page.path === normalized)
    if (!entry) return false
    let title: string
    try {
      title = validateChapterTitle(heading)
    } catch {
      return false
    }
    if (title === entry.title) return false
    const edit = updateChapterEntry(summaryText, normalized, { title })
    await backupFile(config.root, config.srcDir, 'SUMMARY.md')
    await atomicWriteFile(config.summaryPath, edit.text)
    return true
  }

  private async createPartInternal(input: PagePartInput): Promise<PagesResult> {
    const config = this.requireConfig()
    const summaryText = this.readSummary()
    const edit = insertPartTitle(summaryText, input.title, {
      afterRelPath: input.afterRelPath
    })
    await backupFile(config.root, config.srcDir, 'SUMMARY.md')
    await atomicWriteFile(config.summaryPath, edit.text)
    return {
      book: this.project.reloadBook(),
      warnings: edit.warnings.length ? edit.warnings : undefined
    }
  }

  private async createSeparatorInternal(input: PageSeparatorInput): Promise<PagesResult> {
    const config = this.requireConfig()
    const summaryText = this.readSummary()
    const edit = insertSeparator(summaryText, { afterRelPath: input.afterRelPath })
    await backupFile(config.root, config.srcDir, 'SUMMARY.md')
    await atomicWriteFile(config.summaryPath, edit.text)
    return {
      book: this.project.reloadBook(),
      warnings: edit.warnings.length ? edit.warnings : undefined
    }
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task)
    this.queue = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  // ─── create ───────────────────────────────────────────────────────────────

  private async createPageInternal(input: PageCreateInput): Promise<PagesResult> {
    const config = this.requireConfig()
    const title = validateChapterTitle(input.title)
    const warnings: string[] = []
    const summaryText = this.readSummary()
    const parsed = parseSummary(summaryText)

    const positionDir = input.parentRelPath
      ? parentDirectory(validatePageRelPath(input.parentRelPath))
      : input.afterRelPath
        ? posixDir(validatePageRelPath(input.afterRelPath))
        : ''

    const existingPaths = new Set(parsed.pages.map((page) => page.path))
    const fileName = input.fileName
      ? validatePageFileName(input.fileName)
      : this.chooseFileName(title, positionDir, existingPaths, config)
    const relPath = positionDir ? `${positionDir}/${fileName}` : fileName
    validatePageRelPath(relPath)

    const absolutePath = path.resolve(config.srcDir, ...relPath.split('/'))
    if (!isInside(config.srcDir, absolutePath)) {
      throw new Error('Путь новой страницы выходит за пределы src/.')
    }
    if (fs.existsSync(absolutePath)) {
      throw new Error(`Файл уже существует: ${relPath}`)
    }

    const edit = insertChapterEntry(summaryText, {
      title,
      path: relPath,
      parentRelPath: input.parentRelPath,
      afterRelPath: input.afterRelPath
    })
    warnings.push(...edit.warnings)

    await backupFile(config.root, config.srcDir, 'SUMMARY.md')
    let fileCreated = false
    try {
      await fsp.mkdir(path.dirname(absolutePath), { recursive: true })
      await atomicWriteFile(absolutePath, `# ${title}\n`)
      fileCreated = true
      await atomicWriteFile(config.summaryPath, edit.text)
    } catch (error) {
      if (fileCreated) await fsp.rm(absolutePath, { force: true }).catch(() => undefined)
      await atomicWriteFile(config.summaryPath, summaryText).catch(() => undefined)
      throw toError(error)
    }

    const book = this.project.reloadBook()
    const page = await this.project.readPage(relPath)
    return { book, page, warnings: warnings.length > 0 ? warnings : undefined }
  }

  private chooseFileName(
    title: string,
    dir: string,
    existingPaths: Set<string>,
    config: BookConfig
  ): string {
    const base = slugifyTitle(title)
    for (let attempt = 0; attempt < 100; attempt++) {
      const candidate = attempt === 0 ? `${base}.md` : `${base}-${attempt + 1}.md`
      const relPath = dir ? `${dir}/${candidate}` : candidate
      if (existingPaths.has(relPath)) continue
      const absolute = path.resolve(config.srcDir, ...relPath.split('/'))
      if (!fs.existsSync(absolute)) return candidate
    }
    throw new Error('Не удалось подобрать свободное имя файла для новой страницы.')
  }

  // ─── rename ───────────────────────────────────────────────────────────────

  private async renamePageInternal(input: PageRenameInput): Promise<PagesResult> {
    const config = this.requireConfig()
    const oldRel = validatePageRelPath(input.relPath)
    const summaryText = this.readSummary()
    const parsed = parseSummary(summaryText)
    const pageEntry = parsed.pages.find((page) => page.path === oldRel)
    if (!pageEntry) throw new Error(`Страница не найдена в SUMMARY.md: ${input.relPath}`)

    const oldAbs = path.resolve(config.srcDir, ...oldRel.split('/'))
    if (!fs.existsSync(oldAbs)) throw new Error(`Файл страницы не найден: ${oldRel}`)

    const oldBase = path.posix.basename(oldRel)
    const oldDir = posixDir(oldRel)
    let newRel = oldRel
    let fileMove = false
    if (input.newFileName !== undefined) {
      const fileName = validatePageFileName(input.newFileName)
      if (/^readme\.md$/i.test(oldBase)) {
        throw new Error(
          'README.md — титульная страница книги, её файл нельзя переименовывать. ' +
            'Можно изменить только название в SUMMARY.md.'
        )
      }
      if (/^readme\.md$/i.test(fileName)) {
        throw new Error('Имя README.md зарезервировано за титульной страницей книги.')
      }
      newRel = oldDir ? `${oldDir}/${fileName}` : fileName
      fileMove = newRel !== oldRel
      if (fileMove) {
        const newAbs = path.resolve(config.srcDir, ...newRel.split('/'))
        if (!isInside(config.srcDir, newAbs)) throw new Error('Новый путь выходит за пределы src/.')
        if (fs.existsSync(newAbs)) throw new Error(`Файл уже существует: ${newRel}`)
      }
    }

    const titleChanged = input.newTitle !== undefined
    if (!titleChanged && !fileMove) throw new Error('Нечего изменять: укажите новое название или имя файла.')

    const changes: { title?: string; path?: string } = {}
    if (titleChanged) changes.title = validateChapterTitle(input.newTitle!)
    if (fileMove) changes.path = newRel
    const edit = updateChapterEntry(summaryText, oldRel, changes)

    const warnings: string[] = []
    const newAbs = path.resolve(config.srcDir, ...newRel.split('/'))
    await backupFile(config.root, config.srcDir, 'SUMMARY.md')
    let moved = false
    let linkEdits: LinkFileEdit[] = []
    try {
      if (fileMove) {
        await backupFile(config.root, config.srcDir, oldRel)
        await fsp.mkdir(path.dirname(newAbs), { recursive: true })
        await fsp.rename(oldAbs, newAbs)
        moved = true
      }
      await atomicWriteFile(config.summaryPath, edit.text)
      if (fileMove && input.updateLinks) {
        const result = await this.rewriteLinksInBook(oldRel, newRel, config)
        linkEdits = result.edits
        warnings.push(
          result.replacements > 0
            ? `Обновлено ссылок: ${result.replacements} в ${result.files} файлах.`
            : 'Ссылок на старую страницу не найдено.'
        )
      }
    } catch (error) {
      await this.restoreLinkEdits(linkEdits)
      if (moved) {
        await fsp.rename(newAbs, oldAbs).catch(() => undefined)
      }
      await atomicWriteFile(config.summaryPath, summaryText).catch(() => undefined)
      throw toError(error)
    }

    const book = this.project.reloadBook()
    if (titleChanged) {
      try {
        await this.syncPageHeading(newRel, changes.title!, config)
      } catch (error) {
        warnings.push(
          `Не удалось обновить заголовок H1 на странице: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      }
    }
    const page = await this.project.readPage(newRel)
    return { book, page, warnings: warnings.length > 0 ? warnings : undefined }
  }

  /** Приводит первый заголовок H1 страницы к названию из SUMMARY. */
  private async syncPageHeading(relPath: string, title: string, config: BookConfig): Promise<void> {
    const absolute = path.resolve(config.srcDir, ...relPath.split('/'))
    const file = await readTextFile(absolute)
    const eol = file.eol === 'crlf' ? '\r\n' : '\n'
    let text = file.text
    const match = /(^|\n)(#{1,6})\s+[^\r\n]*/.exec(text)
    if (match) {
      const prefix = match[1] ?? ''
      const hashes = match[2] ?? '#'
      text = text.replace(/(^|\n)(#{1,6})\s+[^\r\n]*/, `${prefix}${hashes} ${title}`)
    } else {
      text = `# ${title}${eol}${eol}${text}`
    }
    if (text === file.text) return
    await backupFile(config.root, config.srcDir, relPath)
    const payload = file.bom ? `\uFEFF${text}` : text
    await atomicWriteFile(absolute, payload)
  }

  private async rewriteLinksInBook(
    oldRel: string,
    newRel: string,
    config: BookConfig
  ): Promise<{
    edits: LinkFileEdit[]
    replacements: number
    files: number
  }> {
    const edits: LinkFileEdit[] = []
    const files: string[] = []
    this.walkMarkdown(config.srcDir, files)
    let replacements = 0
    let changedFiles = 0

    for (const absolute of files) {
      if (path.resolve(absolute) === path.resolve(config.summaryPath)) continue
      const relPath = toPosix(path.relative(config.srcDir, absolute))
      const file = await readTextFile(absolute)
      const rewritten = rewriteRelativePageLinks(file.text, relPath, oldRel, newRel)
      if (rewritten.replacements === 0) continue
      replacements += rewritten.replacements
      changedFiles += 1
      edits.push({
        absolute,
        content: rewritten.text,
        original: file.text,
        hadBom: file.bom
      })
    }

    const written: LinkFileEdit[] = []
    try {
      for (const edit of edits) {
        const relPath = toPosix(path.relative(config.srcDir, edit.absolute))
        await backupFile(config.root, config.srcDir, relPath)
        const payload = `${edit.hadBom ? '\uFEFF' : ''}${edit.content}`
        await atomicWriteFile(edit.absolute, payload)
        written.push(edit)
      }
    } catch (error) {
      await this.restoreLinkEdits(written)
      throw toError(error)
    }

    return { edits: written, replacements, files: changedFiles }
  }

  private async restoreLinkEdits(edits: LinkFileEdit[]): Promise<void> {
    for (const edit of edits) {
      const payload = `${edit.hadBom ? '\uFEFF' : ''}${edit.original}`
      await atomicWriteFile(edit.absolute, payload).catch(() => undefined)
    }
  }

  private walkMarkdown(dir: string, result: string[]): void {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const absolute = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        this.walkMarkdown(absolute, result)
      } else if (entry.isFile() && /\.md$/i.test(entry.name)) {
        result.push(absolute)
      }
    }
  }

  // ─── delete ───────────────────────────────────────────────────────────────

  private async deletePageInternal(input: PageDeleteInput): Promise<PagesResult> {
    const config = this.requireConfig()
    const relPath = validatePageRelPath(input.relPath)
    const summaryText = this.readSummary()
    const parsed = parseSummary(summaryText)
    if (!parsed.pages.some((page) => page.path === relPath)) {
      throw new Error(`Страница не найдена в SUMMARY.md: ${input.relPath}`)
    }

    const edit = removeChapterEntry(summaryText, relPath)
    const warnings = [...edit.warnings]
    const absolute = path.resolve(config.srcDir, ...relPath.split('/'))
    let trashPath: string | undefined

    await backupFile(config.root, config.srcDir, 'SUMMARY.md')
    try {
      await atomicWriteFile(config.summaryPath, edit.text)
      if (input.deleteFile) {
        if (fs.existsSync(absolute)) {
          const stamp = `${new Date().toISOString().replace(/[:.]/g, '-')}-${Math.random()
            .toString(36)
            .slice(2, 6)}`
          trashPath = path.join(editorDir(config.root), 'trash', stamp, ...relPath.split('/'))
          await fsp.mkdir(path.dirname(trashPath), { recursive: true })
          try {
            await fsp.rename(absolute, trashPath)
          } catch (error) {
            const code = (error as NodeJS.ErrnoException).code
            if (code === 'EXDEV') {
              await fsp.mkdir(path.dirname(trashPath), { recursive: true })
              await fsp.copyFile(absolute, trashPath)
              await fsp.unlink(absolute)
            } else {
              throw error
            }
          }
        } else {
          warnings.push(`Файл страницы не найден и не был перемещён в корзину: ${relPath}`)
        }
      } else if (fs.existsSync(absolute)) {
        warnings.push('Страница убрана из SUMMARY.md, но файл на диске оставлен.')
      }
      const book = this.project.reloadBook()
      return { book, warnings: warnings.length > 0 ? warnings : undefined }
    } catch (error) {
      await atomicWriteFile(config.summaryPath, summaryText).catch(() => undefined)
      if (trashPath) {
        await fsp.mkdir(path.dirname(absolute), { recursive: true }).catch(() => undefined)
        await fsp.rename(trashPath, absolute).catch(() => undefined)
      }
      throw toError(error)
    }
  }

  // ─── move ─────────────────────────────────────────────────────────────────

  private async movePageInternal(input: PageMoveInput): Promise<PagesResult> {
    const config = this.requireConfig()
    const relPath = validatePageRelPath(input.relPath)
    if (
      !input.direction &&
      input.parentRelPath === undefined &&
      input.index === undefined
    ) {
      throw new Error('Не указано, куда перемещать страницу (direction или parentRelPath/index).')
    }
    const summaryText = this.readSummary()
    const parsed = parseSummary(summaryText)
    if (!parsed.pages.some((page) => page.path === relPath)) {
      throw new Error(`Страница не найдена в SUMMARY.md: ${input.relPath}`)
    }
    const edit = moveChapterEntry(summaryText, relPath, {
      parentRelPath: input.parentRelPath,
      index: input.index,
      direction: input.direction
    })

    await backupFile(config.root, config.srcDir, 'SUMMARY.md')
    try {
      await atomicWriteFile(config.summaryPath, edit.text)
    } catch (error) {
      await atomicWriteFile(config.summaryPath, summaryText).catch(() => undefined)
      throw toError(error)
    }
    const book = this.project.reloadBook()
    return { book, warnings: edit.warnings.length > 0 ? edit.warnings : undefined }
  }

  // ─── helpers ──────────────────────────────────────────────────────────────

  private requireConfig(): BookConfig {
    const config = this.project.current
    if (!config) throw new Error('Книга не открыта.')
    return config
  }

  private readSummary(): string {
    return fs.readFileSync(this.requireConfig().summaryPath, 'utf8')
  }
}

function posixDir(relPath: string): string {
  const normalized = normalizeRelPath(relPath)
  const index = normalized.lastIndexOf('/')
  return index < 0 ? '' : normalized.slice(0, index)
}

/**
 * Каталог для дочерних страниц главы: `chapter-1.md` → `chapter-1`,
 * `chapter-1/section.md` → `chapter-1/section`. Для README.md — его каталог.
 */
function parentDirectory(relPath: string): string {
  const normalized = normalizeRelPath(relPath)
  const base = normalized.slice(normalized.lastIndexOf('/') + 1)
  if (/^readme\.md$/i.test(base)) return posixDir(normalized)
  return normalized.replace(/\.md$/i, '')
}

interface LineWithEnding {
  text: string
  ending: string
}

interface LinkFileEdit {
  absolute: string
  content: string
  original: string
  hadBom: boolean
}

function splitWithEndings(text: string): LineWithEnding[] {
  const lines: LineWithEnding[] = []
  const re = /\r\n|\n/g
  let last = 0
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    lines.push({ text: text.slice(last, match.index), ending: match[0] })
    last = re.lastIndex
  }
  lines.push({ text: text.slice(last), ending: '' })
  return lines
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}

export const pageService = new PageService()

// Удобные обёртки для IPC/HTTP-слоя (работают с глобальным projectService).
export const createPage = (input: PageCreateInput): Promise<PagesResult> =>
  pageService.createPage(input)
export const renamePage = (input: PageRenameInput): Promise<PagesResult> =>
  pageService.renamePage(input)
export const deletePage = (input: PageDeleteInput): Promise<PagesResult> =>
  pageService.deletePage(input)
export const movePage = (input: PageMoveInput): Promise<PagesResult> =>
  pageService.movePage(input)

/** Первый заголовок H1 вне блоков кода. */
function extractFirstH1(text: string): string | undefined {
  const lines = text.split(/\r?\n/)
  let fence: string | null = null
  for (const line of lines) {
    const trimmed = line.trim()
    const fenceMatch = /^(```+|~~~+)/.exec(trimmed)
    if (fenceMatch) {
      const marker = fenceMatch[1]!
      if (!fence) fence = marker
      else if (trimmed.startsWith(fence)) fence = null
      continue
    }
    if (fence) continue
    const match = /^\uFEFF?#\s+(.+?)\s*#*\s*$/.exec(line)
    if (match) return match[1]!
  }
  return undefined
}
