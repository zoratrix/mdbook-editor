// Разбор страницы: remark (commonmark + GFM) → блоки верхнего уровня
// с точными raw-срезами, разделителями и классификацией.

import { parseMarkdown } from './processor'
import { detectEol, splitBom } from './text'
import type {
  BlockHint,
  BlockSupport,
  BulletChar,
  Eol,
  FenceChar,
  MdBlock,
  MdNode,
  ParsedPage,
  ParsePageOptions,
  TableAlign,
  ThematicChar,
} from './types'

const SUPPORTED_BLOCKS = new Set([
  'paragraph',
  'heading',
  'list',
  'blockquote',
  'code',
  'thematicBreak',
  'table',
])

const CONTAINER_TYPES = new Set([
  'root',
  'paragraph',
  'heading',
  'list',
  'listItem',
  'blockquote',
  'code',
  'table',
  'tableRow',
  'tableCell',
  'thematicBreak',
])

const ALLOWED_INLINE = new Set([
  'text',
  'emphasis',
  'strong',
  'delete',
  'inlineCode',
  'link',
  'image',
  'break',
])

// Директивы mdBook: {{#include}}, {{#playground}}, {{#rustdoc_include}}, …
const DIRECTIVE_RE = /\{\{#[\w-]+/
const DIRECTIVE_CONTAINERS = new Set(['paragraph', 'heading', 'list', 'blockquote', 'table'])

interface BlockClassification {
  support: BlockSupport
  supportReason?: string
}

function collectUnknownInline(node: MdNode, out: Set<string>): void {
  for (const child of node.children ?? []) {
    if (!CONTAINER_TYPES.has(child.type) && !ALLOWED_INLINE.has(child.type)) out.add(child.type)
    if (child.children) collectUnknownInline(child, out)
  }
}

/** Display math без remark-math: remark разбирает его как paragraph с $$…$$. */
function isDisplayMath(raw: string): boolean {
  const trimmed = raw.trim()
  return trimmed.length > 4 && trimmed.startsWith('$$') && trimmed.endsWith('$$')
}

function classifyBlock(node: MdNode, raw: string): BlockClassification {
  if (!SUPPORTED_BLOCKS.has(node.type)) {
    return { support: 'raw', supportReason: `неподдерживаемый тип: ${node.type}` }
  }
  if (DIRECTIVE_CONTAINERS.has(node.type) && DIRECTIVE_RE.test(raw)) {
    return { support: 'raw', supportReason: 'директива mdBook' }
  }
  if (node.type === 'paragraph' && isDisplayMath(raw)) {
    return { support: 'raw', supportReason: 'display math' }
  }
  const unknown = new Set<string>()
  collectUnknownInline(node, unknown)
  if (unknown.size > 0) {
    return {
      support: 'partial',
      supportReason: `неподдерживаемый inline: ${Array.from(unknown).join(', ')}`,
    }
  }
  return { support: 'supported' }
}

/** UI-подпись для raw-блока. */
function rawLabel(node: MdNode, raw: string, reason: string | undefined): string {
  if (node.type === 'frontmatter') return 'Front matter'
  if (reason?.includes('директив')) return 'Директива mdBook'
  if (reason?.includes('display math')) return 'Формула'
  if (node.type === 'html') return /^\s*<!--/.test(raw) ? 'HTML-комментарий' : 'HTML'
  if (node.type === 'math') return 'Формула'
  if (node.type === 'definition') return 'Определение ссылки'
  if (node.type === 'footnoteDefinition') return 'Сноска'
  return 'Специальный блок'
}

function extractHints(node: MdNode, raw: string): BlockHint {
  const hint: BlockHint = {}
  switch (node.type) {
    case 'heading': {
      hint.setext = !/^ {0,3}#{1,6}(?:[ \t]|$)/.test(raw)
      break
    }
    case 'code': {
      const fence = raw.match(/^(`{3,}|~{3,})([^\r\n]*)/)
      if (fence) {
        hint.fenceChar = fence[1][0] as FenceChar
        hint.fenceLength = fence[1].length
        hint.info = fence[2].trim()
      } else {
        hint.indentedCode = true
      }
      break
    }
    case 'list': {
      if (node.ordered) {
        const ordered = raw.match(/^[ \t]*\d{1,9}([.)])/)
        hint.orderedDelimiter = ordered ? (ordered[1] as '.' | ')') : '.'
      } else {
        const bullet = raw.match(/^[ \t]*([-*+])[ \t]/)
        hint.bullet = bullet ? (bullet[1] as BulletChar) : '-'
      }
      break
    }
    case 'thematicBreak': {
      const thematic = raw.match(/^ {0,3}([-*_])(?:[ \t]*\1){2,}/)
      if (thematic) {
        hint.thematic = thematic[1] as ThematicChar
        hint.thematicLength = (raw.match(/[-*_]/g) ?? []).length
      }
      break
    }
    case 'table': {
      hint.tableAlign = node.align ? ([...node.align] as TableAlign[]) : undefined
      break
    }
    default:
      break
  }
  return hint
}

function nodeOffsets(node: MdNode): { start: number; end: number } {
  const start = node.position?.start?.offset
  const end = node.position?.end?.offset
  if (typeof start !== 'number' || typeof end !== 'number') {
    throw new Error(`блок без позиций: ${node.type}`)
  }
  if (end < start) throw new Error(`некорректные позиции блока: ${node.type}`)
  return { start, end }
}

function makeBlock(node: MdNode, body: string, index: number): MdBlock {
  const { start, end } = nodeOffsets(node)
  const raw = body.slice(start, end)
  const classification = classifyBlock(node, raw)
  const kind = classification.support === 'raw' ? 'raw' : node.type
  return {
    id: `b${index}`,
    kind,
    label:
      classification.support === 'raw'
        ? rawLabel(node, raw, classification.supportReason)
        : undefined,
    node,
    raw,
    start,
    end,
    gapBefore: '',
    support: classification.support,
    supportReason: classification.supportReason,
    hint: extractHints(node, raw),
  }
}

interface FrontmatterInfo {
  /** Смещение сразу после закрывающей строки (без её перевода строки). */
  end: number
  raw: string
}

/**
 * Ведущий YAML (`---`) или TOML (`+++`) front matter.
 * Возвращает null, если первая строка не открывает front matter или нет
 * закрывающей строки (тогда это обычный Markdown, например thematic break).
 */
function detectFrontmatter(body: string): FrontmatterInfo | null {
  const firstLineEnd = body.indexOf('\n')
  if (firstLineEnd < 0) return null
  const firstLine = body.slice(0, firstLineEnd).replace(/\r$/, '')
  const marker = firstLine === '---' ? '---' : firstLine === '+++' ? '+++' : null
  if (!marker) return null

  let lineStart = firstLineEnd + 1
  while (lineStart <= body.length) {
    const newlineIndex = body.indexOf('\n', lineStart)
    const lineEnd = newlineIndex < 0 ? body.length : newlineIndex
    const contentEnd = lineEnd > lineStart && body[lineEnd - 1] === '\r' ? lineEnd - 1 : lineEnd
    const line = body.slice(lineStart, contentEnd)
    const closes = marker === '---' ? line === '---' || line === '...' : line === '+++'
    if (closes) {
      return { end: contentEnd, raw: body.slice(0, contentEnd) }
    }
    if (newlineIndex < 0) return null
    lineStart = lineEnd + 1
  }
  return null
}

/** Сдвиг позиций узлов после разбора «остатка» файла за front matter. */
function shiftPositions(node: MdNode, offsetDelta: number, lineDelta: number): void {
  const position = node.position
  if (position) {
    position.start.offset += offsetDelta
    position.end.offset += offsetDelta
    position.start.line += lineDelta
    position.end.line += lineDelta
  }
  for (const child of node.children ?? []) shiftPositions(child, offsetDelta, lineDelta)
}

function countNewlines(text: string): number {
  let count = 0
  for (let index = 0; index < text.length; index++) {
    if (text.charCodeAt(index) === 10) count++
  }
  return count
}

function parseBody(text: string, bom: boolean, body: string, eol: Eol): ParsedPage {
  const blocks: MdBlock[] = []
  const frontmatter = detectFrontmatter(body)

  if (frontmatter) {
    const lineDelta = countNewlines(frontmatter.raw) + 1
    const root = parseMarkdown(body.slice(frontmatter.end)) as unknown as MdNode
    for (const child of root.children ?? []) {
      shiftPositions(child, frontmatter.end, lineDelta)
      blocks.push(makeBlock(child, body, blocks.length))
    }
    blocks.unshift({
      id: 'b0',
      kind: 'raw',
      label: 'Front matter',
      node: { type: 'frontmatter', value: frontmatter.raw },
      raw: frontmatter.raw,
      start: 0,
      end: frontmatter.end,
      gapBefore: '',
      support: 'raw',
      supportReason: 'front matter (YAML/TOML)',
      hint: {},
    })
  } else {
    const root = parseMarkdown(body) as unknown as MdNode
    for (const child of root.children ?? []) {
      blocks.push(makeBlock(child, body, blocks.length))
    }
  }

  // Разделители и хвост вычисляем по исходнику, чтобы гарантировать
  // покрытие файла без пересечений (и для случая front matter).
  let previousEnd = 0
  blocks.forEach((block, index) => {
    block.id = `b${index}`
    if (block.start < previousEnd) throw new Error(`пересечение блоков на ${block.start}`)
    block.gapBefore = body.slice(previousEnd, block.start)
    previousEnd = block.end
  })
  const tail = body.slice(previousEnd)

  return { text, bom, eol, blocks, tail }
}

function safeFallback(text: string, bom: boolean, eol: Eol, body: string, reason: string): ParsedPage {
  return {
    text,
    bom,
    eol,
    blocks: [
      {
        id: 'b0',
        kind: 'raw',
        label: 'Неразобранный Markdown',
        node: { type: 'raw', value: body },
        raw: body,
        start: 0,
        end: body.length,
        gapBefore: '',
        support: 'raw',
        supportReason: `безопасный режим: ${reason}`,
        hint: {},
      },
    ],
    tail: '',
  }
}

/**
 * Разобрать страницу. По умолчанию никогда не бросает исключение: при сбое
 * разбора возвращает страницу с одним raw-блоком, чтобы редактор мог
 * безопасно сохранить файл без потерь.
 */
export function parsePage(text: string, options: ParsePageOptions = {}): ParsedPage {
  const { bom, body } = splitBom(text)
  const eol = detectEol(body)
  try {
    return parseBody(text, bom, body, eol)
  } catch (error) {
    if (options.safe === false) throw error
    const reason = error instanceof Error ? error.message : String(error)
    return safeFallback(text, bom, eol, body, reason)
  }
}
