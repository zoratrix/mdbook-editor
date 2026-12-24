import path from 'node:path'

/** Приводит путь к POSIX-виду (прямые слэши) — так его понимает mdBook и Git. */
export function toPosix(value: string): string {
  return value.replace(/\\/g, '/')
}

/**
 * Нормализует относительный путь внутри src/: убирает ведущий ./,
 * схлопывает //, запрещает выход за пределы каталога.
 */
export function normalizeRelPath(value: string): string {
  const posix = toPosix(value).replace(/^\/+/, '')
  const parts: string[] = []
  for (const part of posix.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (!parts.length) throw new Error('Путь не может выходить за пределы книги')
      parts.pop()
      continue
    }
    parts.push(part)
  }
  return parts.join('/')
}

/** Проверяет, что абсолютный путь находится внутри каталога-родителя. */
export function isInside(parent: string, child: string): boolean {
  const p = path.resolve(parent)
  const c = path.resolve(child)
  return c === p || c.startsWith(p + path.sep)
}

/** Абсолютный путь страницы из пути относительно src/. */
export function resolveInside(parentDir: string, relPath: string): string {
  const normalized = normalizeRelPath(relPath)
  const absolute = path.resolve(parentDir, normalized)
  if (!isInside(parentDir, absolute)) {
    throw new Error('Путь не может выходить за пределы книги')
  }
  return absolute
}

/** Путь исходного файла страницы → URL страницы в собранном mdBook. */
export function pageToHtmlPath(relPath: string): string {
  const normalized = normalizeRelPath(relPath).replace(/\.md$/i, '.html')
  if (/(^|\/)README\.html$/i.test(normalized)) {
    return normalized.replace(/README\.html$/i, 'index.html')
  }
  return normalized
}

/** Путь страницы относительно src/ из абсолютного пути. */
export function srcRelPath(srcDir: string, absolutePath: string): string {
  if (!isInside(srcDir, absolutePath)) {
    throw new Error('Файл находится вне каталога исходников книги')
  }
  return toPosix(path.relative(srcDir, absolutePath))
}
