import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'

export function hashText(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex')
}

export interface TextFile {
  text: string
  bom: boolean
  eol: 'lf' | 'crlf'
}

/** Читает markdown-текст, отделяя BOM; сообщает преобладающий EOL. */
export async function readTextFile(filePath: string): Promise<TextFile> {
  const buffer = await fsp.readFile(filePath)
  let text = buffer.toString('utf8')
  let bom = false
  if (text.charCodeAt(0) === 0xfeff) {
    bom = true
    text = text.slice(1)
  }
  const crlf = (text.match(/\r\n/g) ?? []).length
  const lf = (text.match(/\n/g) ?? []).length - crlf
  return { text, bom, eol: crlf > lf ? 'crlf' : 'lf' }
}

/**
 * Атомарная запись: временный файл в той же папке → fsync → rename.
 * На Windows rename может временно блокироваться (антивирус, открытый файл),
 * поэтому повторяем с небольшой паузой.
 */
export async function atomicWriteFile(filePath: string, content: string): Promise<void> {
  const dir = path.dirname(filePath)
  await fsp.mkdir(dir, { recursive: true })
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`
  )
  const handle = await fsp.open(tmpPath, 'w')
  try {
    await handle.writeFile(content, 'utf8')
    await handle.sync()
  } finally {
    await handle.close()
  }
  let lastError: unknown
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      await fsp.rename(tmpPath, filePath)
      return
    } catch (error) {
      lastError = error
      await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)))
    }
  }
  await fsp.rm(tmpPath, { force: true }).catch(() => undefined)
  throw lastError instanceof Error ? lastError : new Error('Не удалось записать файл')
}

/** Служебный каталог приложения внутри книги. */
export function editorDir(bookRoot: string): string {
  return path.join(bookRoot, '.mdbook-editor')
}

/** Резервная копия предыдущей версии файла (последние 20 версий). */
export async function backupFile(bookRoot: string, srcDir: string, relPath: string): Promise<void> {
  const absolute = path.join(srcDir, relPath)
  if (!fs.existsSync(absolute)) return
  const safeName = relPath.replace(/[\\/]/g, '__')
  const backupDir = path.join(editorDir(bookRoot), 'backups', safeName)
  await fsp.mkdir(backupDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  await fsp.copyFile(absolute, path.join(backupDir, `${stamp}.md`))
  const files = (await fsp.readdir(backupDir)).sort()
  for (const old of files.slice(0, Math.max(0, files.length - 20))) {
    await fsp.rm(path.join(backupDir, old), { force: true }).catch(() => undefined)
  }
}

interface JournalData {
  relPath: string
  text: string
  savedAt: number
  baseHash: string
}

function journalPath(bookRoot: string, relPath: string): string {
  const safe = crypto.createHash('sha1').update(relPath).digest('hex')
  return path.join(editorDir(bookRoot), 'journal', `${safe}.json`)
}

/** Снимок «грязной» страницы для восстановления после сбоя. */
export async function writeJournal(
  bookRoot: string,
  relPath: string,
  text: string,
  baseHash: string
): Promise<void> {
  const file = journalPath(bookRoot, relPath)
  await fsp.mkdir(path.dirname(file), { recursive: true })
  const data: JournalData = { relPath, text, savedAt: Date.now(), baseHash }
  await atomicWriteFile(file, JSON.stringify(data))
}

export async function clearJournal(bookRoot: string, relPath: string): Promise<void> {
  await fsp.rm(journalPath(bookRoot, relPath), { force: true }).catch(() => undefined)
}

export async function readAllJournals(bookRoot: string): Promise<JournalData[]> {
  const dir = path.join(editorDir(bookRoot), 'journal')
  if (!fs.existsSync(dir)) return []
  const result: JournalData[] = []
  for (const file of await fsp.readdir(dir)) {
    if (!file.endsWith('.json')) continue
    try {
      const data = JSON.parse(
        await fsp.readFile(path.join(dir, file), 'utf8')
      ) as JournalData
      if (data && typeof data.text === 'string') result.push(data)
    } catch {
      // повреждённый журнал пропускаем
    }
  }
  return result
}

/** Есть ли в журнале изменения, отличающиеся от текущего файла. */
export async function findRecoverable(bookRoot: string, srcDir: string): Promise<JournalData[]> {
  const journals = await readAllJournals(bookRoot)
  const result: JournalData[] = []
  for (const journal of journals) {
    const absolute = path.join(srcDir, journal.relPath)
    if (!fs.existsSync(absolute)) {
      result.push(journal)
      continue
    }
    const current = await readTextFile(absolute)
    if (hashText(current.text) !== hashText(journal.text)) result.push(journal)
  }
  return result
}

export interface FileState {
  exists: boolean
  mtimeMs: number
  size: number
  hash: string
}

export async function getFileState(filePath: string): Promise<FileState> {
  if (!fs.existsSync(filePath)) {
    return { exists: false, mtimeMs: 0, size: 0, hash: '' }
  }
  const stat = await fsp.stat(filePath)
  const file = await readTextFile(filePath)
  return { exists: true, mtimeMs: stat.mtimeMs, size: stat.size, hash: hashText(file.text) }
}
