import { describe, expect, it } from 'vitest'
import { parsePage, serializeBlockNode, type MdNode } from '@core/markdown'
import { buildDocument, buildMarkdownFromDoc } from './document'
import { mdNodeToPm, pmNodeToMdast } from './convert'

const CHECKLIST = '# Задачи\n\n- [x] Сделано\n- [ ] Не сделано\n'
const MIXED = '- [x] Сделано\n- обычный пункт\n'

describe('чек-листы: mdast ↔ ProseMirror', () => {
  it('mdast list с checked превращается в taskList/taskItem', () => {
    const parsed = parsePage(CHECKLIST)
    const listBlock = parsed.blocks[1]
    expect(listBlock?.node.type).toBe('list')
    const pm = mdNodeToPm(listBlock!.node as MdNode)
    expect(pm?.type).toBe('taskList')
    expect(pm?.content?.map((item) => item.attrs?.checked)).toEqual([true, false])
  })

  it('taskList обратно в mdast и Markdown с [x]/[ ]', () => {
    const parsed = parsePage(CHECKLIST)
    const pm = mdNodeToPm(parsed.blocks[1]!.node as MdNode)
    const mdast = pmNodeToMdast(pm!, {})
    expect(mdast?.type).toBe('list')
    const markdown = serializeBlockNode(mdast as MdNode, {}, 'lf')
    expect(markdown).toContain('[x] Сделано')
    expect(markdown).toContain('[ ] Не сделано')
    // Повторный разбор — ровно один блок того же вида.
    const reparsed = parsePage(markdown)
    expect(reparsed.blocks).toHaveLength(1)
    expect(reparsed.blocks[0]!.node.type).toBe('list')
    expect((reparsed.blocks[0]!.node as { children?: Array<{ checked?: boolean }> }).children?.map((i) => i.checked)).toEqual([true, false])
  })

  it('нетронутая страница с чек-листом сохраняется байт-в-байт (identity)', () => {
    const built = buildDocument(CHECKLIST)
    expect(built.doc.content?.[1]?.type).toBe('taskList')
    const text = buildMarkdownFromDoc(built, built.doc, 'lf')
    expect(text).toBe(CHECKLIST)
  })

  it('переключение чекбокса даёт валидный Markdown (проверка в buildMarkdownFromDoc)', () => {
    const built = buildDocument(CHECKLIST)
    const doc = structuredClone(built.doc)
    const taskList = doc.content?.find((node) => node.type === 'taskList')
    expect(taskList).toBeTruthy()
    taskList!.content![0]!.attrs = { ...(taskList!.content![0]!.attrs ?? {}), checked: false }
    const text = buildMarkdownFromDoc(built, doc, 'lf')
    expect(text).toContain('- [ ] Сделано')
    expect(text).toContain('- [ ] Не сделано')
  })

  it('смешанный список остаётся raw-блоком без потери Markdown', () => {
    const built = buildDocument(MIXED)
    expect(built.doc.content?.[0]?.type).toBe('rawBlock')
    expect(buildMarkdownFromDoc(built, built.doc, 'lf')).toBe(MIXED)
  })
})
