import fs from 'node:fs'
import path from 'node:path'
import type { BookConfig, BookData, PageData, SaveResult } from '../shared/types'
import { loadBookConfig } from '../core/book'
import { parseSummary, type ParsedSummary } from '../core/summary'
import { resolveInside } from '../core/paths'
import {
  atomicWriteFile,
  backupFile,
  clearJournal,
  getFileState,
  hashText,
  readTextFile
} from './fsutil'

export interface PageEntry {
  relPath: string
  absolutePath: string
}

/**
 * Состояние открытой книги: конфигурация, дерево SUMMARY и операции со
 * страницами. Все пути проверяются на принадлежность каталогу src/.
 */
export class ProjectService {
  private config: BookConfig | null = null
  private summary: ParsedSummary | null = null
  /** bom/eol, определённые при открытии страницы (чтобы сохранить их при записи). */
  private textMeta = new Map<string, { bom: boolean; eol: 'lf' | 'crlf' }>()

  get current(): BookConfig | null {
    return this.config
  }

  get currentSummary(): ParsedSummary | null {
    return this.summary
  }

  open(root: string): BookData {
    const resolvedRoot = path.resolve(root)
    const config = loadBookConfig(resolvedRoot)
    const summaryText = fs.readFileSync(config.summaryPath, 'utf8')
    const summary = parseSummary(summaryText)
    this.config = config
    this.summary = summary
    this.textMeta.clear()
    return {
      config,
      tree: summary.tree,
      summaryText,
      mdbook: { found: false }
    }
  }

  close(): void {
    this.config = null
    this.summary = null
    this.textMeta.clear()
  }

  /**
   * Перечитывает книгу с диска (после изменения SUMMARY.md сервисом страниц).
   * Возвращает свежие config/tree/summaryText.
   */
  reloadBook(): BookData {
    const root = this.requireConfig().root
    return this.open(root)
  }

  private requireConfig(): BookConfig {
    if (!this.config) throw new Error('Книга не открыта')
    return this.config
  }

  pagePath(relPath: string): string {
    const config = this.requireConfig()
    return resolveInside(config.srcDir, relPath)
  }

  async readPage(relPath: string): Promise<PageData> {
    const absolute = this.pagePath(relPath)
    if (!fs.existsSync(absolute)) {
      throw new Error(`Файл страницы не найден: ${relPath}`)
    }
    const stat = fs.statSync(absolute)
    const file = await readTextFile(absolute)
    this.textMeta.set(relPath, { bom: file.bom, eol: file.eol })
    return {
      relPath,
      text: file.text,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      hash: hashText(file.text),
      bom: file.bom,
      eol: file.eol
    }
  }

  async savePage(relPath: string, text: string, expectedHash: string): Promise<SaveResult> {
    const config = this.requireConfig()
    const absolute = this.pagePath(relPath)
    const disk = await getFileState(absolute)

    if (disk.exists && expectedHash && disk.hash !== expectedHash) {
      return {
        ok: false,
        conflict: { mtimeMs: disk.mtimeMs, size: disk.size, hash: disk.hash }
      }
    }

    const meta = this.textMeta.get(relPath) ?? { bom: false, eol: 'lf' as const }
    try {
      await backupFile(config.root, config.srcDir, relPath)
      const payload = meta.bom ? `\uFEFF${text}` : text
      await atomicWriteFile(absolute, payload)
      await clearJournal(config.root, relPath)
      const stat = fs.statSync(absolute)
      const nextHash = hashText(text)
      this.textMeta.set(relPath, meta)
      return { ok: true, mtimeMs: stat.mtimeMs, hash: nextHash }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      }
    }
  }

  /** Проверка существования всех страниц из SUMMARY (для безопасной сборки). */
  validatePages(): { ok: boolean; missing: string[] } {
    const config = this.requireConfig()
    const summary = this.summary
    const missing: string[] = []
    if (!summary) return { ok: true, missing }
    for (const page of summary.pages) {
      const absolute = path.resolve(config.srcDir, page.path)
      if (!fs.existsSync(absolute)) missing.push(page.path)
    }
    return { ok: missing.length === 0, missing }
  }

  /** Все страницы книги (для предпросмотра и поиска). */
  listPages(): PageEntry[] {
    const config = this.requireConfig()
    const summary = this.summary
    if (!summary) return []
    return summary.pages.map((page) => ({
      relPath: page.path,
      absolutePath: path.resolve(config.srcDir, page.path)
    }))
  }
}

export const projectService = new ProjectService()
