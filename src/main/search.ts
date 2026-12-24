import fs from 'node:fs/promises'
import path from 'node:path'
import type { SearchMatch } from '../shared/types'

const SKIP_DIRS = new Set(['.mdbook-editor', 'book', 'node_modules', '.git'])

async function collectMarkdownFiles(dir: string, result: string[]): Promise<void> {
  const entries = await fs.readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.isDirectory()) continue
    const absolute = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      await collectMarkdownFiles(absolute, result)
      continue
    }
    if (entry.isFile() && /\.md$/i.test(entry.name)) result.push(absolute)
  }
}

/** Простой регистронезависимый поиск по страницам книги. */
export async function searchBook(
  srcDir: string,
  query: string,
  limit = 200
): Promise<SearchMatch[]> {
  const needle = query.trim().toLowerCase()
  if (needle.length < 2) return []
  const files: string[] = []
  await collectMarkdownFiles(srcDir, files)
  const matches: SearchMatch[] = []
  for (const absolute of files) {
    if (matches.length >= limit) break
    let text: string
    try {
      text = await fs.readFile(absolute, 'utf8')
    } catch {
      continue
    }
    if (text.startsWith('\uFEFF')) text = text.slice(1)
    const relPath = path.relative(srcDir, absolute).split(path.sep).join('/')
    const lines = text.split(/\r?\n/)
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index] ?? ''
      if (line.toLowerCase().includes(needle)) {
        const trimmed = line.trim()
        matches.push({
          relPath,
          line: index + 1,
          preview: trimmed.length > 220 ? `${trimmed.slice(0, 220)}…` : trimmed
        })
        if (matches.length >= limit) break
      }
    }
  }
  return matches
}
