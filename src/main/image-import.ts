import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { isInside } from '../core/paths'

const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.svg',
  '.webp',
  '.avif',
  '.bmp'
])

export interface ImportedImage {
  /** Путь относительно текущей страницы (для Markdown). */
  relativePath: string
  absolutePath: string
}

function posixRelative(fromDir: string, toPath: string): string {
  return path.relative(fromDir, toPath).split(path.sep).join('/')
}

/**
 * Импортирует изображение в книгу:
 * - файл уже внутри src/ — используем как есть;
 * - снаружи — копируем в src/assets с уникальным именем.
 * Возвращает относительный путь от текущей страницы.
 */
export async function importImageIntoBook(
  srcDir: string,
  pageRel: string,
  sourcePath: string
): Promise<ImportedImage> {
  const resolvedSource = path.resolve(sourcePath)
  const ext = path.extname(resolvedSource).toLowerCase()
  if (!IMAGE_EXTENSIONS.has(ext)) {
    throw new Error(`Формат ${ext || '(без расширения)'} не поддерживается для изображений.`)
  }
  if (!fs.existsSync(resolvedSource)) {
    throw new Error(`Файл не найден: ${resolvedSource}`)
  }
  const pageDir = path.resolve(srcDir, path.posix.dirname(pageRel.replace(/\\/g, '/')))
  if (isInside(srcDir, resolvedSource)) {
    return {
      relativePath: posixRelative(pageDir, resolvedSource),
      absolutePath: resolvedSource
    }
  }

  const assetsDir = path.join(srcDir, 'assets')
  await fsp.mkdir(assetsDir, { recursive: true })
  const originalBase = path.basename(resolvedSource, ext)
  const safeBase =
    originalBase
      .normalize('NFKD')
      .replace(/[^\w.-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'image'
  let fileName = `${safeBase}${ext}`
  let attempt = 1
  while (fs.existsSync(path.join(assetsDir, fileName))) {
    attempt += 1
    fileName = `${safeBase}-${attempt}${ext}`
  }
  const destination = path.join(assetsDir, fileName)
  await fsp.copyFile(resolvedSource, destination)
  return {
    relativePath: posixRelative(pageDir, destination),
    absolutePath: destination
  }
}
