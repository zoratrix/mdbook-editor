import type { TreeNode, TreeNodeKind } from '../shared/types'
import { normalizeRelPath } from './paths'

export interface ParsedSummary {
  tree: TreeNode[]
  /** Страницы книги (без черновиков), путь относительно src/. */
  pages: Array<{ title: string; path: string }>
  /** Предупреждения парсера (например, потерянная вложенность). */
  warnings: string[]
  /** Все строки исходника (для будущего локального редактирования). */
  lines: string[]
  eol: 'lf' | 'crlf'
}

interface DraftNode {
  node: TreeNode
  depth: number
}

const PAGE_RE = /^(\s*)(?:([-*])|(\d+\.))\s+\[([^\]]*)\]\(([^)]*)\)\s*$/
const PREFIX_RE = /^(\s*)\[([^\]]*)\]\(([^)]+)\)\s*$/
const PART_RE = /^#\s+(.+?)\s*$/
const SEPARATOR_RE = /^(?:---+|\*\*\*+|- - -)\s*$/
const COMMENT_RE = /^\s*(?:<!--|\[\/\/\]:)/

/**
 * Разбор SUMMARY.md по правилам mdBook (см. docs/research/mdbook-compat.md).
 * Поддерживает части (#), нумерованные и ненумерованные главы, черновики,
 * разделители и комментарии. Неподдерживаемые строки сохраняются, но в дерево
 * не попадают (mdBook тоже обычно падает на них — это покажем отдельно).
 */
export function parseSummary(text: string): ParsedSummary {
  const source = text.startsWith('\uFEFF') ? text.slice(1) : text
  const eol: 'lf' | 'crlf' = source.includes('\r\n') ? 'crlf' : 'lf'
  const lines = source.split(/\r?\n/)
  const tree: TreeNode[] = []
  const pages: ParsedSummary['pages'] = []
  const warnings: string[] = []
  let counter = 0
  const nextId = (): string => `n${counter++}`
  let sawNumbered = false
  let sawContent = false
  /** Стек последних глав по уровням вложенности. */
  const stack: Array<DraftNode | undefined> = []
  /**
   * Ширины отступов по уровням. Уровень вложенности определяется не «в лоб»
   * делением на 2, а по фактическому отступу: mdBook принимает и 2, и 4
   * пробела на уровень, а одинаковый отступ — это соседняя глава.
   */
  const indentLevels: number[] = []

  const depthForIndent = (indentText: string, lineIndex: number): number => {
    const width = indentText.replace(/\t/g, '  ').length
    if (width === 0) {
      indentLevels.length = 0
      indentLevels.push(0)
      return 0
    }
    if (indentLevels.length === 0) indentLevels.push(0)
    const last = indentLevels[indentLevels.length - 1]!
    if (width > last) {
      if (width - last > 4) {
        warnings.push(
          `Строка ${lineIndex + 1}: скачок вложенности — mdBook может потерять главу; ` +
            'вложенность ограничена одним уровнем.'
        )
      }
      indentLevels.push(width)
      return indentLevels.length - 1
    }
    const index = indentLevels.findIndex((level) => level >= width)
    if (index <= 0) {
      indentLevels.length = 1
      indentLevels[0] = 0
      return 0
    }
    indentLevels.length = index
    indentLevels.push(width)
    return index
  }

  const attach = (node: TreeNode, depth: number): void => {
    if (depth <= 0) {
      tree.push(node)
      stack[0] = { node, depth: 0 }
      stack.length = 1
      return
    }
    // Ограничиваем глубину: mdBook молча теряет главы при скачке уровней.
    let targetDepth = depth
    while (targetDepth > 0 && !stack[targetDepth - 1]) targetDepth--
    if (targetDepth !== depth) {
      warnings.push(
        `Строка ${node.line !== undefined ? node.line + 1 : '?'}: скачок вложенности ` +
          `(уровень ${depth}) — mdBook может потерять главу; вложенность ограничена.`
      )
    }
    if (targetDepth === 0) {
      tree.push(node)
      stack[0] = { node, depth: 0 }
      stack.length = 1
      return
    }
    const parent = stack[targetDepth - 1]!
    parent.node.children.push(node)
    stack[targetDepth] = { node, depth: targetDepth }
    stack.length = targetDepth + 1
  }

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!
    const trimmed = line.trim()
    if (!trimmed) continue
    if (COMMENT_RE.test(line)) continue

    const part = PART_RE.exec(line)
    if (part) {
      const title = part[1]!.trim()
      const firstHeading = !sawContent && title.toLowerCase() === '# summary'
      if (/^summary$/i.test(title)) continue
      if (firstHeading) continue
      const node: TreeNode = {
        id: nextId(),
        kind: 'part' satisfies TreeNodeKind,
        title,
        level: 0,
        children: [],
        line: index
      }
      tree.push(node)
      stack.length = 0
      indentLevels.length = 0
      sawContent = true
      continue
    }

    if (SEPARATOR_RE.test(trimmed)) {
      tree.push({
        id: nextId(),
        kind: 'separator',
        title: '',
        level: 0,
        children: [],
        line: index
      })
      sawContent = true
      continue
    }

    const page = PAGE_RE.exec(line)
    if (page) {
      const [, indent = '', bullet, , rawTitle = '', rawTarget = ''] = page
      const depth = depthForIndent(indent, index)
      const title = rawTitle.trim()
      const target = stripAngleTarget(rawTarget)
      sawContent = true
      if (!target) {
        attach(
          {
            id: nextId(),
            kind: 'draft',
            title,
            level: depth,
            children: [],
            line: index
          },
          depth
        )
        continue
      }
      sawNumbered = sawNumbered || Boolean(bullet) || Boolean(page[3])
      let normalized = ''
      try {
        normalized = normalizeRelPath(target)
      } catch {
        warnings.push(
          `Строка ${index + 1}: недопустимый путь главы "${target}" (выход за пределы src/).`
        )
        continue
      }
      const node: TreeNode = {
        id: nextId(),
        kind: 'chapter',
        title,
        path: normalized,
        rawTarget: target,
        level: depth,
        children: [],
        line: index
      }
      pages.push({ title, path: normalized })
      attach(node, depth)
      continue
    }

    const prefix = PREFIX_RE.exec(line)
    if (prefix) {
      const rawTitle = prefix[2]!.trim()
      const rawTarget = prefix[3]!.trim()
      const target = stripAngleTarget(rawTarget)
      let normalized = ''
      try {
        normalized = normalizeRelPath(target)
      } catch {
        warnings.push(`Строка ${index + 1}: недопустимый путь главы "${target}".`)
        continue
      }
      const kind: TreeNodeKind = sawNumbered ? 'suffix' : 'prefix'
      const node: TreeNode = {
        id: nextId(),
        kind,
        title: rawTitle,
        path: normalized,
        rawTarget,
        level: 0,
        children: [],
        line: index
      }
      tree.push(node)
      pages.push({ title: rawTitle, path: normalized })
      sawContent = true
      stack.length = 0
      indentLevels.length = 0
    }
  }

  return { tree, pages, warnings, lines, eol }
}

/** Путь в SUMMARY может быть записан в угловых скобках: `[T](<путь с пробелом.md>)`. */
function stripAngleTarget(value: string): string {
  const trimmed = value.trim()
  if (trimmed.startsWith('<') && trimmed.endsWith('>')) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}
