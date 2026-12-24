// Минимальный разбор SUMMARY.md — используется предпросмотром для проверки,
// что все главы существуют ДО запуска mdBook. Это защита от create-missing:
// mdBook 0.4.x по умолчанию создаёт отсутствующие файлы прямо в src/.
//
// Полный парсер дерева живёт в другой части приложения; здесь только список
// путей глав. Функции чистые, кроме readSummaryPagePaths.

import { promises as fs } from 'node:fs'
import path from 'node:path'

export interface SummaryPage {
  /** Путь относительно src/, с прямыми слэшами. */
  relPath: string
  /** Абсолютный путь к файлу главы. */
  path: string
}

/** Достаёт пути глав из текста SUMMARY.md (префиксные, обычные, суффиксные). */
export function parseSummaryPagePaths(summaryText: string): string[] {
  const result: string[] = []
  const seen = new Set<string>()
  let inHtmlComment = false

  for (const rawLine of summaryText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')) {
    let line = rawLine
    if (inHtmlComment) {
      const end = line.indexOf('-->')
      if (end === -1) continue
      line = line.slice(end + 3)
      inHtmlComment = false
    }
    const commentStart = line.indexOf('<!--')
    if (commentStart !== -1) {
      const end = line.indexOf('-->', commentStart + 4)
      if (end === -1) {
        inHtmlComment = true
        line = line.slice(0, commentStart)
      } else {
        line = line.slice(0, commentStart) + line.slice(end + 3)
      }
    }

    // Префикс/суффикс: [Название](путь); обычная глава: - [Название](путь).
    const match = line.match(/^\s*(?:[-*+]|\d+\.)?\s*\[([^\]]*)\]\(\s*(?:<([^>]+)>|([^)\s]*))\s*\)/)
    if (!match) continue

    const target = (match[2] ?? match[3] ?? '').trim()
    if (!target) continue // черновик [Черновик]()
    if (/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(target)) continue // внешние/абсолютные

    const withoutHash = target.split(/[?#]/, 1)[0]
    let relPath = withoutHash.replace(/\\/g, '/').replace(/^\.\//, '')
    try {
      relPath = decodeURIComponent(relPath)
    } catch {
      // оставляем как есть, если %-последовательность битая
    }
    relPath = relPath.replace(/^\.\//, '').replace(/\/+/g, '/')
    if (!relPath || relPath.startsWith('../') || relPath === '..') continue

    const key = relPath.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(relPath)
  }

  return result
}

/** Читает SUMMARY.md и возвращает список страниц с абсолютными путями. */
export async function readSummaryPages(summaryPath: string): Promise<SummaryPage[]> {
  const text = await fs.readFile(summaryPath, 'utf8')
  const srcDir = path.dirname(summaryPath)
  return parseSummaryPagePaths(text).map((relPath) => ({
    relPath,
    path: path.join(srcDir, ...relPath.split('/'))
  }))
}

/** Возвращает страницы, файлов которых нет на диске. */
export async function findMissingPages(pages: readonly SummaryPage[]): Promise<SummaryPage[]> {
  const checks = await Promise.all(
    pages.map(async (page) => ((await isFile(page.path)) ? null : page))
  )
  return checks.filter((page): page is SummaryPage => page !== null)
}

async function isFile(filePath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(filePath)
    return stat.isFile()
  } catch {
    return false
  }
}
