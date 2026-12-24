// Оформление книги: центрирование изображений в mdBook (HTML-вывод).
// Добавляет в book.toml [output.html] additional-css = ["mdbook-editor.css"]
// и создаёт сам файл стилей рядом с book.toml. Это работает и для сборки на
// GitHub Actions, потому что меняются исходники книги.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { parse, stringify } from 'smol-toml'
import type { BookStyleResult } from '../shared/types'
import { atomicWriteFile, backupFile } from './fsutil'
import { projectService } from './project'

const STYLE_FILE = 'mdbook-editor.css'
const STYLE_MARKER = '/* mdbook-editor: book style v1 */'
const STYLE_CONTENT = `${STYLE_MARKER}
/* Центрируем изображения в содержимом книги. */
#content img,
.content img,
main img {
  display: block;
  margin: 1.25em auto;
}
`

export async function ensureBookStyle(): Promise<BookStyleResult> {
  const config = projectService.current
  if (!config) return { changed: false, warnings: ['Книга не открыта.'] }
  const warnings: string[] = []
  let changed = false

  try {
    const cssPath = path.join(config.root, STYLE_FILE)
    const existingCss = fs.existsSync(cssPath) ? await fsp.readFile(cssPath, 'utf8') : null
    if (existingCss !== STYLE_CONTENT) {
      await atomicWriteFile(cssPath, STYLE_CONTENT)
      changed = true
    }

    const tomlPath = path.join(config.root, 'book.toml')
    const raw = await fsp.readFile(tomlPath, 'utf8')
    let data: Record<string, unknown>
    try {
      data = parse(raw) as Record<string, unknown>
    } catch (error) {
      return {
        changed,
        warnings: [
          `Не удалось разобрать book.toml: ${error instanceof Error ? error.message : String(error)}`
        ]
      }
    }
    const output = (data.output ?? {}) as Record<string, unknown>
    const html = (output.html ?? {}) as Record<string, unknown>
    const current = Array.isArray(html['additional-css'])
      ? (html['additional-css'] as unknown[]).filter((item): item is string => typeof item === 'string')
      : []
    if (!current.includes(STYLE_FILE)) {
      html['additional-css'] = [...current, STYLE_FILE]
      output.html = html
      data.output = output
      await backupFile(config.root, config.root, 'book.toml')
      await atomicWriteFile(tomlPath, `${stringify(data)}\n`)
      changed = true
    }
    if (!changed && current.includes(STYLE_FILE) && existingCss !== null) {
      // уже всё настроено
      return { changed: false }
    }
    if (warnings.length === 0) return { changed }
    return { changed, warnings }
  } catch (error) {
    return {
      changed,
      warnings: [`Не удалось применить оформление книги: ${error instanceof Error ? error.message : String(error)}`]
    }
  }
}
