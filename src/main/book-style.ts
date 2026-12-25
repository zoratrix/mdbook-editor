// Оформление книги: центрирование изображений в mdBook (HTML-вывод).
// Добавляет в book.toml [output.html] additional-css = ["mdbook-editor.css"]
// и создаёт сам файл стилей рядом с book.toml. Это работает и для сборки на
// GitHub Actions, потому что меняются исходники книги.
//
// Важно: если у книги уже есть собственная тема (папка theme/, свой
// output.html.theme или дополнительные стили), редактор НЕ трогает ни
// book.toml, ни её оформление. Иначе открытие книги ломало бы тему.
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Причина, по которой оформление книги считается собственным (тема), или
 * undefined — тогда можно подключать mdbook-editor.css.
 */
export function detectCustomTheme(
  bookRoot: string,
  data: Record<string, unknown>
): string | undefined {
  try {
    if (fs.statSync(path.join(bookRoot, 'theme')).isDirectory()) return 'папка theme/'
  } catch {
    /* папки theme/ нет */
  }
  const output = isRecord(data.output) ? data.output : {}
  const html = isRecord(output.html) ? output.html : {}
  if (typeof html.theme === 'string' && html.theme.trim()) return 'output.html.theme'
  const css = Array.isArray(html['additional-css']) ? html['additional-css'] : []
  const own = css
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && item !== STYLE_FILE)
  if (own.length > 0) return `additional-css: ${own.join(', ')}`
  return undefined
}

export async function ensureBookStyle(): Promise<BookStyleResult> {
  const config = projectService.current
  if (!config) return { changed: false, warnings: ['Книга не открыта.'] }
  const warnings: string[] = []
  let changed = false

  try {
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

    const customTheme = detectCustomTheme(config.root, data)
    if (customTheme) {
      // У книги своя тема: не переформатируем TOML и не добавляем старый
      // mdbook-editor.css (он конфликтует с новым оформлением).
      return {
        changed: false,
        skipped: true,
        reason: `У книги собственная тема (${customTheme}) — оформление не тронуто.`
      }
    }

    const cssPath = path.join(config.root, STYLE_FILE)
    const existingCss = fs.existsSync(cssPath) ? await fsp.readFile(cssPath, 'utf8') : null
    if (existingCss !== STYLE_CONTENT) {
      await atomicWriteFile(cssPath, STYLE_CONTENT)
      changed = true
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
