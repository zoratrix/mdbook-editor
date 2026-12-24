import fs from 'node:fs'
import path from 'node:path'
import { parse as parseToml } from 'smol-toml'
import type { BookConfig } from '../shared/types'

export interface BookToml {
  title: string
  authors: string[]
  language: string
  /** Каталог исходников относительно корня книги. */
  src: string
}

export function parseBookToml(text: string): BookToml {
  let data: Record<string, unknown>
  try {
    data = parseToml(text) as Record<string, unknown>
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`Не удалось прочитать book.toml: ${message}`)
  }
  const book = (data.book ?? {}) as Record<string, unknown>
  const authors = Array.isArray(book.authors)
    ? book.authors.map((a) => String(a))
    : []
  return {
    title: typeof book.title === 'string' ? book.title : '',
    authors,
    language: typeof book.language === 'string' ? book.language : 'ru',
    src: typeof book.src === 'string' && book.src.trim() ? book.src.trim() : 'src'
  }
}

/** Открывает конфигурацию книги по корню проекта. */
export function loadBookConfig(root: string): BookConfig {
  const bookTomlPath = path.join(root, 'book.toml')
  if (!fs.existsSync(bookTomlPath)) {
    throw new Error(
      'В выбранной папке нет book.toml. Выберите папку, в которой находится book.toml (корень книги mdBook).'
    )
  }
  const toml = parseBookToml(fs.readFileSync(bookTomlPath, 'utf8'))
  const srcDir = path.resolve(root, toml.src)
  if (!fs.existsSync(srcDir)) {
    throw new Error(`Не найдена папка исходников книги: ${srcDir}`)
  }
  const summaryPath = path.join(srcDir, 'SUMMARY.md')
  if (!fs.existsSync(summaryPath)) {
    throw new Error('В папке исходников нет SUMMARY.md — это обязательный файл mdBook.')
  }
  return {
    root: path.resolve(root),
    title: toml.title || path.basename(path.resolve(root)),
    authors: toml.authors,
    language: toml.language,
    srcDir,
    summaryPath
  }
}
