// Утилиты renderer: работа с деревом книги, текстом, путями и буфером обмена.
import type { BookData, TreeNode } from '@shared/types'
import type { ParentOption } from './types'

/** Первая страница книги в порядке SUMMARY (для открытия после старта). */
export function findFirstPage(nodes: TreeNode[]): TreeNode | null {
  for (const node of nodes) {
    if (node.path) return node
    const nested = findFirstPage(node.children)
    if (nested) return nested
  }
  return null
}

/** Узел дерева по относительному пути страницы. */
export function findNodeByPath(nodes: TreeNode[], relPath: string): TreeNode | null {
  for (const node of nodes) {
    if (node.path === relPath) return node
    const nested = findNodeByPath(node.children, relPath)
    if (nested) return nested
  }
  return null
}

/** Идентификаторы всех родительских узлов страницы (чтобы раскрыть ветку). */
export function collectParentIds(
  nodes: TreeNode[],
  relPath: string | null | undefined,
  acc: Set<string> = new Set()
): Set<string> {
  if (!relPath) return acc
  collectParents(nodes, relPath, acc)
  return acc
}

function collectParents(nodes: TreeNode[], relPath: string, acc: Set<string>): boolean {
  for (const node of nodes) {
    if (node.path === relPath) return true
    if (node.children.length > 0 && collectParents(node.children, relPath, acc)) {
      acc.add(node.id)
      return true
    }
  }
  return false
}


/** Есть ли в поддереве узел с таким путём (используется в collectParentIds). */
export function containsPath(nodes: TreeNode[], relPath: string): boolean {
  return findNodeByPath(nodes, relPath) !== null
}

/**
 * Преобразует путь из ошибки mdBook (`src/foo.md`, `foo.md`, абсолютный путь)
 * в относительный путь страницы книги. Возвращает null, если не получается.
 */
export function toPageRelPath(file: string | undefined, book: BookData | null): string | null {
  if (!file || !book) return null
  const normalized = file.replace(/\\/g, '/').trim()
  if (!normalized) return null
  const srcDir = book.config.srcDir.replace(/\\/g, '/').replace(/\/+$/, '')

  let candidate: string | null = null
  if (normalized.startsWith(`${srcDir}/`)) {
    candidate = normalized.slice(srcDir.length + 1)
  } else {
    const marker = normalized.lastIndexOf('/src/')
    if (marker >= 0) candidate = normalized.slice(marker + '/src/'.length)
  }
  if (!candidate) return null

  const node = findNodeByPath(book.tree, candidate)
  return node?.path ?? null
}

/** Имя файла без каталогов. */
export function baseName(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts[parts.length - 1] || path
}

/** Количество слов в тексте (кириллица и латиница одинаково). */
export function countWords(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  return trimmed.split(/\s+/).length
}

/** Число с разделителем разрядов: 12 345. */
export function formatCount(value: number): string {
  return value.toLocaleString('ru-RU')
}

/** Человекочитаемое сообщение из неизвестного исключения. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'string' && error) return error
  return 'Неизвестная ошибка'
}

/** Копирование в буфер обмена с запасным вариантом для Electron offline. */
export async function copyToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch {
    // В некоторых окружениях Clipboard API недоступен (file://) — используем execCommand.
  }
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.top = '-1000px'
  area.style.opacity = '0'
  document.body.appendChild(area)
  try {
    area.select()
    document.execCommand('copy')
  } finally {
    area.remove()
  }
}

// ─── Управление структурой книги ──────────────────────────────────────────────

/** Абсолютный путь = каталог книги + относительный путь (разделитель как в srcDir). */
export function joinAbsolutePath(baseDir: string, relPath: string): string {
  const separator = baseDir.includes('\\') ? '\\' : '/'
  const base = baseDir.replace(/[\\/]+$/, '')
  const relative = relPath.replace(/^[\\/]+/, '').replace(/\//g, separator)
  return `${base}${separator}${relative}`
}

/** Каталог относительного пути ('' для файла в корне src). */
export function dirNameRel(relPath: string): string {
  const index = relPath.lastIndexOf('/')
  return index >= 0 ? relPath.slice(0, index) : ''
}

/** Соединяет каталог и имя файла в относительный путь. */
export function joinRelPath(dir: string, fileName: string): string {
  const clean = fileName.trim().replace(/\\/g, '/').replace(/^\.\//, '')
  return dir ? `${dir}/${clean}` : clean
}

/** Все страницы SUMMARY в порядке отображения (без черновиков). */
export function collectPagePaths(nodes: TreeNode[], result: string[] = []): string[] {
  for (const node of nodes) {
    if (node.path && node.kind !== 'draft') result.push(node.path)
    if (node.children.length > 0) collectPagePaths(node.children, result)
  }
  return result
}

/** Позиция страницы среди соседей: индекс и общее количество. */
export function findSiblingInfo(
  nodes: TreeNode[],
  relPath: string
): { index: number; count: number } | null {
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index]!
    if (node.path === relPath) return { index, count: nodes.length }
    if (node.children.length > 0) {
      const nested = findSiblingInfo(node.children, relPath)
      if (nested) return nested
    }
  }
  return null
}

/** Варианты «родителя» для диалога создания страницы (с отступами по уровню). */
export function flattenParentOptions(
  nodes: TreeNode[],
  depth = 0,
  result: ParentOption[] = []
): ParentOption[] {
  for (const node of nodes) {
    if (node.path && node.kind !== 'draft' && node.kind !== 'separator') {
      result.push({ relPath: node.path, label: node.title, depth })
    }
    if (node.children.length > 0) {
      const childDepth = node.kind === 'part' ? depth : depth + 1
      flattenParentOptions(node.children, childDepth, result)
    }
  }
  return result
}

/** Транслитерация названия в безопасное имя файла Markdown. */
export function slugifyFileName(title: string): string {
  const map: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
    и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
    с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
    ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g'
  }
  let latin = ''
  for (const char of title.toLowerCase()) latin += map[char] ?? char
  const slug = latin
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '')
  return slug ? `${slug}.md` : ''
}

/** Нормализует имя файла: убирает недопустимые символы, добавляет .md. */
export function normalizeFileName(input: string): string {
  let name = input
    .trim()
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
  if (!name) return ''
  if (!/\.md$/i.test(name)) name += '.md'
  return name
}

/** Проверка имени файла; возвращает текст ошибки или null. */
export function validateFileName(name: string): string | null {
  if (!name) return 'Введите имя файла'
  if (name.length > 120) return 'Слишком длинное имя файла'
  if (/[\\/:*?"<>|]/.test(name)) return 'Имя файла не может содержать \\ / : * ? " < > |'
  if (!/\.md$/i.test(name)) return 'Имя файла должно заканчиваться на .md'
  if (name.startsWith('.')) return 'Имя файла не может начинаться с точки'
  if (name.split('/').length > 1) return 'Имя файла указывается без каталогов'
  return null
}

/** Ищет только что созданную страницу в новом дереве. */
export function findCreatedNode(
  nodes: TreeNode[],
  fileName: string | undefined,
  title: string
): TreeNode | null {
  const all: TreeNode[] = []
  const walk = (items: TreeNode[]): void => {
    for (const node of items) {
      all.push(node)
      walk(node.children)
    }
  }
  walk(nodes)
  const pageNodes = all.filter((node) => Boolean(node.path) && node.kind !== 'draft')
  const byFile = fileName
    ? pageNodes.find(
        (node) => baseName(node.path ?? '').toLowerCase() === fileName.toLowerCase()
      )
    : undefined
  if (byFile) return byFile
  return pageNodes.find((node) => node.title.trim() === title.trim()) ?? null
}

// ─── Drag&drop страниц ────────────────────────────────────────────────────────

export type TreeDropPosition = 'before' | 'after' | 'inside' | 'part-after' | 'root-end'

export interface PageMoveRequest {
  relPath: string
  parentRelPath: string | null
  index: number
}

/** Положение узла среди соседей + путь родительской главы (null — корень). */
export function locateTreeSibling(
  nodes: TreeNode[],
  target: TreeNode,
  parentPath: string | null = null
): { index: number; parentPath: string | null } | null {
  const index = nodes.indexOf(target)
  if (index >= 0) return { index, parentPath }
  for (const node of nodes) {
    if (node.children.length === 0) continue
    const childParent = node.kind === 'chapter' ? (node.path ?? parentPath) : parentPath
    const found = locateTreeSibling(node.children, target, childParent)
    if (found) return found
  }
  return null
}

/** Является ли candidate потомком parent (по ссылкам на узлы дерева). */
export function isTreeNodeDescendant(parent: TreeNode, candidate: TreeNode): boolean {
  for (const child of parent.children) {
    if (child === candidate || isTreeNodeDescendant(child, candidate)) return true
  }
  return false
}

/**
 * Вычисляет параметры api.movePage по позиции drop в дереве:
 * before/after — на уровне цели, inside — последним ребёнком главы,
 * part-after — сразу после заголовка части на верхнем уровне,
 * root-end — в конец корневого уровня. null — перемещение недопустимо.
 */
export function computeDropMove(
  tree: TreeNode[],
  dragged: TreeNode,
  target: TreeNode | null,
  position: TreeDropPosition
): PageMoveRequest | null {
  const relPath = dragged.path
  if (!relPath) return null
  if (position === 'root-end') {
    return { relPath, parentRelPath: null, index: tree.length }
  }
  if (!target || target === dragged || isTreeNodeDescendant(dragged, target)) return null
  const location = locateTreeSibling(tree, target)
  if (!location) return null

  if (position === 'part-after') {
    if (target.kind !== 'part') return null
    return { relPath, parentRelPath: null, index: location.index + 1 }
  }
  if (position === 'inside') {
    if (!target.path || target.kind === 'part' || target.kind === 'separator') return null
    return { relPath, parentRelPath: target.path, index: target.children.length }
  }
  return {
    relPath,
    parentRelPath: location.parentPath,
    index: position === 'before' ? location.index : location.index + 1
  }
}


