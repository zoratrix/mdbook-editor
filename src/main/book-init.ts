// Создание новой книги mdBook и «достройка» обычной папки с Markdown-файлами.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { parse, stringify } from 'smol-toml'
import type { BookFolderInfo, InitializeBookInput } from '../shared/types'
import { isInside } from '../core/paths'
import { insertChapterEntry } from '../core/summaryEdit'
import { atomicWriteFile, backupFile } from './fsutil'
import { projectService } from './project'

const SKIP_DIRS = new Set([
  '.git',
  '.mdbook-editor',
  'node_modules',
  'book',
  'target',
  'dist',
  'build',
  '.cache'
])

function isSkippedDir(name: string): boolean {
  return SKIP_DIRS.has(name) || name.startsWith('.')
}

async function walkFiles(dir: string, base = dir, out: string[] = []): Promise<string[]> {
  let entries: fs.Dirent[]
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (isSkippedDir(entry.name)) continue
      await walkFiles(path.join(dir, entry.name), base, out)
    } else if (entry.isFile() && /\.md$/i.test(entry.name)) {
      const rel = path.relative(base, path.join(dir, entry.name)).split(path.sep).join('/')
      if (rel.toLowerCase() !== 'summary.md') out.push(rel)
    }
  }
  return out
}

function firstHeading(text: string): string | undefined {
  const lines = text.split(/\r?\n/)
  let fence: string | null = null
  for (const line of lines) {
    const trimmed = line.trim()
    const fenceMatch = /^(```+|~~~+)/.exec(trimmed)
    if (fenceMatch) {
      if (!fence) fence = fenceMatch[1]!
      else if (trimmed.startsWith(fence)) fence = null
      continue
    }
    if (fence) continue
    const match = /^\uFEFF?#\s+(.+?)\s*#*\s*$/.exec(line)
    if (match) return match[1]!.replace(/[*_`]/g, '').replace(/[\[\]]/g, '').trim()
  }
  return undefined
}

function safeTitle(raw: string, fallback: string): string {
  const cleaned = raw
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
  return cleaned || fallback || 'Страница'
}

function srcRelFromData(data: Record<string, unknown>): string {
  const book = (data.book ?? {}) as Record<string, unknown>
  const raw = typeof book.src === 'string' && book.src.trim() ? book.src.trim() : 'src'
  return raw
}

async function readData(tomlPath: string): Promise<Record<string, unknown> | null> {
  if (!fs.existsSync(tomlPath)) return null
  const raw = await fsp.readFile(tomlPath, 'utf8')
  return parse(raw) as Record<string, unknown>
}

async function hasAnyMarkdown(dir: string): Promise<boolean> {
  return (await walkFiles(dir)).length > 0
}

/** Информация о папке до создания/открытия книги. Ничего не меняет. */
export async function inspectBookFolder(rootInput: string): Promise<BookFolderInfo> {
  const root = path.resolve(rootInput)
  const hasBookToml = fs.existsSync(path.join(root, 'book.toml'))
  let data: Record<string, unknown> | null = null
  let problem: string | undefined
  let srcRel = 'src'
  try {
    data = await readData(path.join(root, 'book.toml'))
    if (data) srcRel = srcRelFromData(data)
  } catch (error) {
    problem = `book.toml не читается: ${error instanceof Error ? error.message : String(error)}`
  }

  const srcDir = path.resolve(root, srcRel)
  const hasSummary = fs.existsSync(path.join(srcDir, 'SUMMARY.md'))
  const missing: string[] = []
  if (!hasBookToml) missing.push('book.toml')
  if (!hasSummary) missing.push(`${srcRel.replace(/\\/g, '/').replace(/^\.\//, '')}/SUMMARY.md`)
  if (problem) missing.push('исправный book.toml')

  let mdFiles = 0
  const sourceDir = fs.existsSync(srcDir) && (await hasAnyMarkdown(srcDir)) ? srcDir : root
  if (fs.existsSync(sourceDir)) mdFiles = (await walkFiles(sourceDir)).length

  let suggestedTitle = path.basename(root) || 'Моя книга'
  if (data) {
    const book = (data.book ?? {}) as Record<string, unknown>
    if (typeof book.title === 'string' && book.title.trim()) suggestedTitle = book.title.trim()
  }

  return {
    root,
    isBook: hasBookToml && hasSummary && !problem,
    hasBookToml,
    hasSummary,
    missing,
    suggestedTitle,
    mdFiles,
    problem
  }
}

/** Копирует содержимое обычной папки в src/, не удаляя оригиналы. */
async function copyContentIntoRoot(root: string, srcDir: string): Promise<number> {
  let copied = 0
  const entries = await fsp.readdir(root, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.name === 'book.toml' || entry.name === 'src') continue
    if (entry.isDirectory() && isSkippedDir(entry.name)) continue
    if (entry.isFile() && entry.name === 'mdbook-editor.css') continue
    const from = path.join(root, entry.name)
    const to = path.join(srcDir, entry.name)
    try {
      await fsp.mkdir(path.dirname(to), { recursive: true })
      if (fs.existsSync(to)) continue
      await fsp.cp(from, to, { recursive: true })
      if (/\.md$/i.test(entry.name) || entry.isDirectory()) copied += 1
    } catch {
      /* отдельный файл не скопировался — книгу всё равно можно создать */
    }
  }
  return copied
}

async function generateSummary(srcDir: string): Promise<string> {
  const files = (await walkFiles(srcDir)).sort((a, b) => a.localeCompare(b, 'ru'))
  const readme = files.find((file) => file.toLowerCase() === 'readme.md')
  let text = '# Summary\n\n'
  const ordered = readme ? [readme, ...files.filter((file) => file !== readme)] : files
  for (const rel of ordered) {
    let title = path.basename(rel).replace(/\.md$/i, '')
    try {
      const content = await fsp.readFile(path.join(srcDir, rel), 'utf8')
      const heading = firstHeading(content)
      if (heading) title = heading
    } catch {
      /* имя файла как запасной вариант */
    }
    if (rel === readme) {
      title = title === 'README' || title === 'Readme' ? 'Введение' : title
    }
    const clean = safeTitle(title, path.basename(rel, path.extname(rel)))
    try {
      const edit = insertChapterEntry(text, { title: clean, path: rel })
      text = edit.text
    } catch {
      // экзотическое имя файла: пробуем без заголовка из файла
      try {
        text = insertChapterEntry(text, {
          title: path.basename(rel).replace(/\.md$/i, '').slice(0, 80),
          path: rel
        }).text
      } catch {
        /* файл останется без записи — не валим создание книги */
      }
    }
  }
  if (text.trim() === '# Summary') text = '# Summary\n\n[Введение](README.md)\n'
  return text
}

/**
 * Создаёт/досоздаёт книгу:
 * - book.toml (если нет);
 * - src/ (если нет), переносит туда копии содержимого обычной папки;
 * - README.md (если нет);
 * - SUMMARY.md (если нет) со всеми найденными .md.
 */
export async function initializeBook(rootInput: string, input: InitializeBookInput = {}): Promise<string> {
  const root = path.resolve(rootInput)
  await fsp.mkdir(root, { recursive: true })
  const tomlPath = path.join(root, 'book.toml')
  const hadToml = fs.existsSync(tomlPath)
  let data: Record<string, unknown>
  if (hadToml) {
    let raw: string
    try {
      raw = await fsp.readFile(tomlPath, 'utf8')
      data = parse(raw) as Record<string, unknown>
    } catch (error) {
      throw new Error(
        `book.toml есть, но не читается: ${error instanceof Error ? error.message : String(error)}. Исправьте файл вручную.`
      )
    }
  } else {
    data = {}
  }
  const book = ((data.book ?? {}) as Record<string, unknown>)
  const title =
    input.title?.trim() ||
    (typeof book.title === 'string' && book.title.trim()) ||
    path.basename(root) ||
    'Моя книга'
  book.title = title
  if (typeof book.language !== 'string' || !book.language) book.language = 'ru'
  if (!Array.isArray(book.authors)) book.authors = []
  data.book = book
  const srcRel = srcRelFromData(data)
  const srcDir = path.resolve(root, srcRel)
  if (!isInside(root, srcDir)) throw new Error('Путь к исходникам книги выходит за пределы выбранной папки.')

  let tomlChanged = !hadToml
  const beforeToml = hadToml ? await fsp.readFile(tomlPath, 'utf8') : ''
  const nextToml = `${stringify(data)}\n`
  if (hadToml && nextToml !== beforeToml) tomlChanged = true
  if (tomlChanged) {
    if (hadToml) await backupFile(root, root, 'book.toml')
    await atomicWriteFile(tomlPath, nextToml)
  }

  await fsp.mkdir(srcDir, { recursive: true })
  const srcHasMd = await hasAnyMarkdown(srcDir)
  if (!srcHasMd && srcDir !== root && (await hasAnyMarkdown(root))) {
    await copyContentIntoRoot(root, srcDir)
  }

  const summaryPath = path.join(srcDir, 'SUMMARY.md')
  const summaryExisted = fs.existsSync(summaryPath)
  if (!summaryExisted) {
    // Создаём титульную страницу до генерации оглавления, чтобы она попала
    // первой. Если SUMMARY.md уже есть — не трогаем его и не навязываем README.
    const readmePath = path.join(srcDir, 'README.md')
    if (!fs.existsSync(readmePath)) {
      await atomicWriteFile(
        readmePath,
        `# ${title}\n\nЗдесь будет ваша книга. Отредактируйте этот текст в визуальном редакторе.\n`
      )
    }
    await atomicWriteFile(summaryPath, await generateSummary(srcDir))
  }
  return root
}
