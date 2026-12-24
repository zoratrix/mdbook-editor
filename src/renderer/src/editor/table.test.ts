import { describe, expect, it } from 'vitest'
import type { JSONContent } from '@tiptap/core'
import { parsePage, type MdNode } from '@core/markdown'
import { buildDocument, buildMarkdownFromDoc } from './document'

const TABLE = '| A | B |\n|---|---|\n| 1 | 2 |\n'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function cell(text: string, header = false): JSONContent {
  return {
    type: header ? 'tableHeader' : 'tableCell',
    attrs: header
      ? { colspan: 1, rowspan: 1, colwidth: null, align: null }
      : { colspan: 1, rowspan: 1, colwidth: null },
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
  }
}

function findTable(doc: JSONContent): JSONContent {
  const table = doc.content?.find((node) => node.type === 'table')
  if (!table) throw new Error('Таблица не найдена')
  return table
}

function parsedTable(markdown: string): MdNode {
  const block = parsePage(markdown).blocks.find((item) => item.node.type === 'table')
  if (!block) throw new Error('Таблица не распарсилась')
  return block.node
}

describe('таблицы: конвертация и save после структурных правок', () => {
  it('нетронутая таблица сохраняется байт-в-байт', () => {
    const built = buildDocument(TABLE)
    expect(findTable(built.doc).content).toHaveLength(2)
    expect(buildMarkdownFromDoc(built, built.doc, 'lf')).toBe(TABLE)
  })

  it('добавленная строка попадает в Markdown (3 строки)', () => {
    const built = buildDocument(TABLE)
    const doc = clone(built.doc)
    const table = findTable(doc)
    table.content = [...(table.content ?? []), { type: 'tableRow', content: [cell('3'), cell('4')] }]
    const markdown = buildMarkdownFromDoc(built, doc, 'lf')
    expect(markdown).toContain('| 1 | 2 |')
    expect(markdown).toContain('| 3 | 4 |')
    expect(parsedTable(markdown).children).toHaveLength(3)
  })

  it('добавленный столбец попадает в Markdown (3 столбца)', () => {
    const built = buildDocument(TABLE)
    const doc = clone(built.doc)
    const table = findTable(doc)
    table.content = (table.content ?? []).map((row, rowIndex) => ({
      ...row,
      content: [
        ...(row.content ?? []),
        cell(rowIndex === 0 ? 'C' : rowIndex === 1 ? '5' : '', rowIndex === 0)
      ]
    }))
    const markdown = buildMarkdownFromDoc(built, doc, 'lf')
    const rows = parsedTable(markdown).children ?? []
    expect(rows).toHaveLength(2)
    for (const row of rows) expect(row.children).toHaveLength(3)
    expect(markdown).toContain('C')
  })

  it('удалённая строка не попадает в Markdown', () => {
    const built = buildDocument(TABLE)
    const doc = clone(built.doc)
    const table = findTable(doc)
    table.content = (table.content ?? []).slice(0, 1)
    const markdown = buildMarkdownFromDoc(built, doc, 'lf')
    const rows = parsedTable(markdown).children ?? []
    expect(rows).toHaveLength(1)
    expect(markdown).not.toContain('| 1 | 2 |')
  })
})
