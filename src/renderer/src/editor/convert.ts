import type { JSONContent } from '@tiptap/core'
import type { BlockHint, MdNode } from '@core/markdown'

/** Упрощённое представление mdast-узла (поля, которые нам нужны). */
interface AnyMdNode {
  type: string
  children?: AnyMdNode[]
  value?: string
  depth?: number
  ordered?: boolean | null
  start?: number | null
  spread?: boolean | null
  lang?: string | null
  url?: string
  title?: string | null
  alt?: string | null
  align?: Array<'left' | 'center' | 'right' | null>
  raw?: string
  meta?: string | null
  checked?: boolean | null
}

type Mark = NonNullable<JSONContent['marks']>[number]

const asMd = (node: MdNode): AnyMdNode => node as unknown as AnyMdNode

function cleanText(value: string): string {
  return value.replace(/\r\n/g, '\n').replace(/\n/g, ' ')
}

function wrapMark(node: JSONContent, mark: Mark): JSONContent {
  return { ...node, marks: [...(node.marks ?? []), mark] }
}

/** Инлайн-mdast → инлайн ProseMirror JSON. null, если встретилось неизвестное. */
function inlineToPm(children: AnyMdNode[], marks: Mark[] = []): JSONContent[] | null {
  const result: JSONContent[] = []
  for (const child of children) {
    const type = child.type
    if (type === 'text') {
      const text = cleanText(child.value ?? '')
      if (text) {
        const node: JSONContent = { type: 'text', text }
        if (marks.length) node.marks = marks
        result.push(node)
      }
      continue
    }
    if (type === 'emphasis' || type === 'strong' || type === 'delete') {
      const mark: Mark =
        type === 'emphasis'
          ? { type: 'italic' }
          : type === 'strong'
            ? { type: 'bold' }
            : { type: 'strike' }
      const nested = inlineToPm(child.children ?? [], [...marks, mark])
      if (!nested) return null
      result.push(...nested)
      continue
    }
    if (type === 'inlineCode') {
      const node: JSONContent = {
        type: 'text',
        text: child.value ?? '',
        marks: [...marks, { type: 'code' }]
      }
      result.push(node)
      continue
    }
    if (type === 'link') {
      const nested = inlineToPm(child.children ?? [], [
        ...marks,
        { type: 'link', attrs: { href: child.url ?? '', target: null, rel: null, class: null } }
      ])
      if (!nested) return null
      result.push(...nested)
      continue
    }
    if (type === 'break') {
      const node: JSONContent = { type: 'hardBreak' }
      if (marks.length) node.marks = marks
      result.push(node)
      continue
    }
    if (type === 'image') {
      const node: JSONContent = {
        type: 'image',
        attrs: { src: child.url ?? '', alt: child.alt ?? '', title: child.title ?? null }
      }
      if (marks.length) node.marks = marks
      result.push(node)
      continue
    }
    // html, inlineMath, footnoteReference, linkReference и т.п. —
    // блок должен остаться сырым, чтобы ничего не потерять.
    return null
  }
  return result
}

/** Блочный mdast-узел → ProseMirror JSON. null — блок нельзя редактировать визуально. */
export function mdNodeToPm(node: MdNode): JSONContent | null {
  const n = asMd(node)
  switch (n.type) {
    case 'paragraph': {
      const content = inlineToPm(n.children ?? [])
      if (!content) return null
      return { type: 'paragraph', content }
    }
    case 'heading': {
      const content = inlineToPm(n.children ?? [])
      if (!content) return null
      return { type: 'heading', attrs: { level: n.depth ?? 1 }, content }
    }
    case 'blockquote': {
      const content = blocksToPm(n.children ?? [])
      if (!content) return null
      return { type: 'blockquote', content }
    }
    case 'list': {
      const rawItems = n.children ?? []
      // GFM-чек-лист: mdast listItem.checked === true/false у всех пунктов.
      const checkedFlags = rawItems.map((item) => item.checked)
      const hasTasks = checkedFlags.some((checked) => checked === true || checked === false)
      if (hasTasks) {
        // Смешанный список (часть пунктов с чекбоксом, часть без) нельзя
        // показать TaskList без потери Markdown — оставляем блок сырым.
        if (checkedFlags.some((checked) => checked !== true && checked !== false)) return null
        const taskItems: JSONContent[] = []
        for (const item of rawItems) {
          const content = blocksToPm(item.children ?? [])
          if (!content) return null
          taskItems.push({
            type: 'taskItem',
            attrs: { checked: item.checked === true },
            content: content.length ? content : [{ type: 'paragraph' }]
          })
        }
        if (!taskItems.length) return null
        return { type: 'taskList', content: taskItems }
      }
      const items: JSONContent[] = []
      for (const item of rawItems) {
        const content = blocksToPm(item.children ?? [])
        if (!content) return null
        items.push({ type: 'listItem', content })
      }
      if (!items.length) return null
      if (n.ordered) {
        return {
          type: 'orderedList',
          attrs: { start: n.start ?? 1, type: null },
          content: items
        }
      }
      return { type: 'bulletList', content: items }
    }
    case 'code': {
      const text = n.value ?? ''
      return {
        type: 'codeBlock',
        attrs: { language: n.lang ?? null },
        content: text ? [{ type: 'text', text }] : []
      }
    }
    case 'thematicBreak':
      return { type: 'horizontalRule' }
    case 'table': {
      const rows: JSONContent[] = []
      const align = n.align ?? []
      const mdRows = n.children ?? []
      mdRows.forEach((row, rowIndex) => {
        const cells: JSONContent[] = []
        for (const cell of row.children ?? []) {
          const inline = inlineToPm(cell.children ?? [])
          if (!inline) throw new Error('TABLE_INLINE_UNSUPPORTED')
          cells.push({
            type: rowIndex === 0 ? 'tableHeader' : 'tableCell',
            attrs: rowIndex === 0 ? { colspan: 1, rowspan: 1, colwidth: null, align: align[0] ?? null } : { colspan: 1, rowspan: 1, colwidth: null },
            content: [{ type: 'paragraph', content: inline }]
          })
        }
        rows.push({ type: 'tableRow', content: cells })
      })
      return { type: 'table', content: rows }
    }
    default:
      return null
  }
}

function blocksToPm(children: AnyMdNode[]): JSONContent[] | null {
  const result: JSONContent[] = []
  for (const child of children) {
    const pm = mdNodeToPm(child as unknown as MdNode)
    if (!pm) {
      // Неизвестный блок внутри списка/цитаты — безопаснее сделать весь
      // родительский блок сырым, чем потерять данные.
      return null
    }
    result.push(pm)
  }
  return result
}

function textOf(node: JSONContent): string {
  if (!node.content) return ''
  return node.content.map((child) => child.text ?? textOf(child)).join('')
}

function inlineToMd(children: JSONContent[]): AnyMdNode[] {
  const result: AnyMdNode[] = []
  for (const child of children) {
    if (child.type === 'text') {
      let node: AnyMdNode = { type: 'text', value: child.text ?? '' }
      for (const mark of child.marks ?? []) {
        if (mark.type === 'code') {
          node = { type: 'inlineCode', value: child.text ?? '' }
        } else if (mark.type === 'bold') {
          node = { type: 'strong', children: [node] }
        } else if (mark.type === 'italic') {
          node = { type: 'emphasis', children: [node] }
        } else if (mark.type === 'strike') {
          node = { type: 'delete', children: [node] }
        } else if (mark.type === 'link') {
          node = {
            type: 'link',
            url: (mark.attrs?.href as string) ?? '',
            title: (mark.attrs?.title as string) ?? null,
            children: [node]
          }
        }
      }
      result.push(node)
      continue
    }
    if (child.type === 'hardBreak') {
      result.push({ type: 'break' })
      continue
    }
    if (child.type === 'image') {
      result.push({
        type: 'image',
        url:
          (child.attrs?.markdownSrc as string) ??
          (child.attrs?.src as string) ??
          '',
        alt: (child.attrs?.alt as string) ?? '',
        title: (child.attrs?.title as string) ?? null
      })
      continue
    }
  }
  return result
}

function pmBlockToMd(child: JSONContent, hint: BlockHint | null): AnyMdNode | null {
  switch (child.type) {
    case 'paragraph':
      return { type: 'paragraph', children: inlineToMd(child.content ?? []) }
    case 'heading':
      return {
        type: 'heading',
        depth: (child.attrs?.level as number) ?? 1,
        children: inlineToMd(child.content ?? [])
      }
    case 'blockquote': {
      const children = (child.content ?? [])
        .map((c) => pmBlockToMd(c, null))
        .filter((c): c is AnyMdNode => Boolean(c))
      return { type: 'blockquote', children }
    }
    case 'bulletList':
    case 'orderedList': {
      const items: AnyMdNode[] = []
      for (const item of child.content ?? []) {
        if (item.type !== 'listItem') continue
        const itemChildren = (item.content ?? [])
          .map((c) => pmBlockToMd(c, null))
          .filter((c): c is AnyMdNode => Boolean(c))
        items.push({ type: 'listItem', spread: false, children: itemChildren })
      }
      if (child.type === 'orderedList') {
        const start = (child.attrs?.start as number) ?? 1
        return { type: 'list', ordered: true, start: start === 1 ? null : start, spread: false, children: items }
      }
      return { type: 'list', ordered: false, start: null, spread: false, children: items }
    }
    case 'taskList': {
      const items: AnyMdNode[] = []
      for (const item of child.content ?? []) {
        if (item.type !== 'taskItem') continue
        const itemChildren = (item.content ?? [])
          .map((c) => pmBlockToMd(c, null))
          .filter((c): c is AnyMdNode => Boolean(c))
        items.push({
          type: 'listItem',
          spread: false,
          checked: Boolean(item.attrs?.checked),
          children: itemChildren
        })
      }
      return { type: 'list', ordered: false, start: null, spread: false, children: items }
    }
    case 'codeBlock': {
      return {
        type: 'code',
        lang: (child.attrs?.language as string) ?? null,
        value: textOf(child),
        meta: null
      }
    }
    case 'horizontalRule':
      return { type: 'thematicBreak' }
    case 'table': {
      const rows: AnyMdNode[] = []
      for (const row of child.content ?? []) {
        const cells: AnyMdNode[] = []
        for (const cell of row.content ?? []) {
          const paragraph = cell.content?.find((c) => c.type === 'paragraph')
          cells.push({
            type: 'tableCell',
            children: inlineToMd(paragraph?.content ?? [])
          })
        }
        rows.push({ type: 'tableRow', children: cells })
      }
      return {
        type: 'table',
        align: (hint?.tableAlign as Array<'left' | 'center' | 'right' | null>) ?? [],
        children: rows
      }
    }
    default:
      return null
  }
}

/** ProseMirror JSON узла верхнего уровня → mdast-узел. */
export function pmNodeToMdast(node: JSONContent, hint: BlockHint | null): MdNode | null {
  const result = pmBlockToMd(node, hint)
  return (result as unknown as MdNode) ?? null
}

/** Текст узла без разметки (для оглавления/статистики). */
export function pmPlainText(node: JSONContent): string {
  if (node.text) return node.text
  if (node.type === 'hardBreak') return '\n'
  return (node.content ?? []).map(pmPlainText).join(
    ['paragraph', 'heading', 'listItem', 'tableRow'].includes(node.type ?? '') ? ' ' : ''
  )
}

export function blockContentKey(node: JSONContent): string {
  // attrs блока (blockId/blockRaw/blockHint/blockSupport) не влияют на содержимое.
  const clone = JSON.parse(JSON.stringify(node)) as JSONContent
  if (clone.attrs) {
    delete clone.attrs.blockId
    delete clone.attrs.blockRaw
    delete clone.attrs.blockHint
    delete clone.attrs.blockSupport
    if (!Object.keys(clone.attrs).length) delete clone.attrs
  }
  return JSON.stringify(clone)
}
