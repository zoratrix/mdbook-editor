// Текстовые утилиты: BOM, EOL, сравнение семантики без позиций,
// plain text блока для поиска.

import type { Eol, MdNode } from './types'

export const BOM_CHAR = '\uFEFF'

const BLOCKISH_TYPES = new Set([
  'root',
  'list',
  'listItem',
  'blockquote',
  'table',
  'tableRow',
  'tableCell',
])

export function splitBom(text: string): { bom: boolean; body: string } {
  return text.startsWith(BOM_CHAR)
    ? { bom: true, body: text.slice(BOM_CHAR.length) }
    : { bom: false, body: text }
}

/** Преобладающий перевод строки; при равенстве — LF. */
export function detectEol(body: string): Eol {
  let crlf = 0
  let lf = 0
  for (let index = 0; index < body.length; index++) {
    if (body.charCodeAt(index) !== 10) continue
    if (index > 0 && body.charCodeAt(index - 1) === 13) crlf++
    else lf++
  }
  return crlf > lf ? 'crlf' : 'lf'
}

/** Привести переводы строк к нужному виду (идемпотентно). */
export function normalizeEol(text: string, eol: Eol): string {
  const lf = text.replace(/\r\n/g, '\n')
  return eol === 'lf' ? lf : lf.replace(/\n/g, '\r\n')
}

/** Глубокая копия значения без полей `position` (для сравнения семантики). */
export function stripPositions(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripPositions)
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(value)) {
      if (key === 'position') continue
      result[key] = stripPositions(val)
    }
    return result
  }
  return value
}

/** Одинаковая ли семантика у двух узлов (без учёта позиций). */
export function sameSemantics(left: MdNode, right: MdNode): boolean {
  return JSON.stringify(stripPositions(left)) === JSON.stringify(stripPositions(right))
}

/** Простой текст блока для поиска по странице. */
export function getBlockText(node: MdNode): string {
  if (node.type === 'image') return node.alt ?? ''
  if (typeof node.value === 'string') return node.value
  const children = node.children ?? []
  if (children.length === 0) return ''
  const separator = BLOCKISH_TYPES.has(node.type) ? '\n' : ''
  return children
    .map(getBlockText)
    .filter((part) => part.length > 0)
    .join(separator)
}

/** Абзац, состоящий только из одной картинки (специальный вид для редактора). */
export function isImageOnlyBlock(node: MdNode): boolean {
  return node.type === 'paragraph' && node.children?.length === 1 && node.children[0]?.type === 'image'
}
