import { Extension, mergeAttributes, Node } from '@tiptap/core'
import { ReactNodeViewRenderer, NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import Image from '@tiptap/extension-image'
import { useEffect, useState, type JSX } from 'react'
import type { BlockHint } from '@core/markdown'

export interface BlockMetaAttrs {
  blockId: string | null
  blockRaw: string | null
  blockHint: BlockHint | null
  blockSupport: 'supported' | 'partial' | 'raw'
}

const BLOCK_TYPES = [
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'taskList',
  'blockquote',
  'codeBlock',
  'table',
  'horizontalRule'
] as const

/** Метаданные исходного блока для каждого узла верхнего уровня. */
export const BlockMeta = Extension.create({
  name: 'blockMeta',
  addGlobalAttributes() {
    return [
      {
        types: [...BLOCK_TYPES],
        attributes: {
          blockId: {
            default: null,
            parseHTML: (element) => element.getAttribute('data-block-id'),
            renderHTML: (attributes) =>
              attributes.blockId ? { 'data-block-id': attributes.blockId } : {}
          },
          blockRaw: {
            default: null,
            renderHTML: () => ({})
          },
          blockHint: {
            default: null,
            renderHTML: () => ({})
          },
          blockSupport: {
            default: 'supported',
            renderHTML: () => ({})
          }
        }
      }
    ]
  }
})

function newBlockId(): string {
  return `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

/** Назначает новые id блокам, созданным пользователем (Enter, вставка). */
export const AutoBlockIds = Extension.create({
  name: 'autoBlockIds',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('autoBlockIds'),
        appendTransaction: (transactions, _oldState, newState) => {
          if (!transactions.some((tr) => tr.docChanged)) return null
          const tr = newState.tr
          let changed = false
          newState.doc.forEach((node, pos) => {
            const name = node.type.name
            const isTop =
              name === 'rawBlock' ||
              name === 'heroBlock' ||
              name === 'materialsBlock' ||
              (BLOCK_TYPES as readonly string[]).includes(name)
            if (!isTop) return
            if (!node.attrs.blockId) {
              tr.setNodeMarkup(pos, undefined, {
                ...node.attrs,
                blockId: newBlockId(),
                blockSupport:
                  name === 'rawBlock' || name === 'heroBlock' || name === 'materialsBlock'
                    ? 'raw'
                    : 'supported'
              })
              changed = true
            }
          })
          return changed ? tr : null
        }
      })
    ]
  }
})

function RawBlockView(props: NodeViewProps): JSX.Element {
  const { node } = props
  const raw = (node.attrs.raw as string) ?? ''
  const label = (node.attrs.label as string) ?? 'Специальный блок'
  const firstLines = raw.split('\n').slice(0, 12).join('\n')
  return (
    <NodeViewWrapper className="raw-block" data-raw-block="true">
      <div className="raw-block-head">
        <span className="raw-block-badge">{label}</span>
        <span className="raw-block-hint">редактируется в режиме исходника</span>
      </div>
      <pre className="raw-block-content">{firstLines}</pre>
    </NodeViewWrapper>
  )
}

export const RawBlock = Node.create({  name: 'rawBlock',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return {
      blockId: { default: null, renderHTML: () => ({}) },
      raw: { default: '', renderHTML: () => ({}) },
      kind: { default: 'raw', renderHTML: () => ({}) },
      label: { default: 'Специальный блок', renderHTML: () => ({}) }
    }
  },
  parseHTML() {
    return [{ tag: 'div[data-raw-block]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-raw-block': 'true' })]
  },
  addNodeView() {
    return ReactNodeViewRenderer(RawBlockView)
  }
})

/**
 * Картинка книги: отображается через внутренний протокол приложения,
 * но исходный относительный путь хранится отдельно (markdownSrc) и
 * используется при сохранении Markdown.
 */
export const BookImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      markdownSrc: {
        default: null,
        renderHTML: () => ({})
      }
    }
  }
})

function DetailsOpenView(props: NodeViewProps): JSX.Element {
  const { node, updateAttributes } = props
  const [summary, setSummary] = useState<string>((node.attrs.summary as string) ?? '')
  useEffect(() => {
    setSummary((node.attrs.summary as string) ?? '')
  }, [node.attrs.summary])
  return (
    <NodeViewWrapper className="details-open" data-details-open="true">
      <span className="details-open__icon" aria-hidden="true">
        ▸
      </span>
      <input
        className="details-open__summary"
        value={summary}
        placeholder="Заголовок раскрывающегося блока"
        onChange={(event) => {
          setSummary(event.target.value)
          updateAttributes({ summary: event.target.value })
        }}
      />
      <span className="details-open__hint">раскрывающийся блок: содержимое ниже</span>
    </NodeViewWrapper>
  )
}

function DetailsCloseView(): JSX.Element {
  return (
    <NodeViewWrapper className="details-close" data-details-close="true">
      <span>конец раскрывающегося блока</span>
    </NodeViewWrapper>
  )
}

/** Открывающий тег <details> с редактируемым заголовком. */
export const DetailsOpen = Node.create({
  name: 'detailsOpen',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      blockId: { default: null, renderHTML: () => ({}) },
      blockRaw: { default: null, renderHTML: () => ({}) },
      blockHint: { default: null, renderHTML: () => ({}) },
      summary: { default: '', renderHTML: () => ({}) }
    }
  },
  parseHTML() {
    return [{ tag: 'div[data-details-open]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-details-open': 'true' })]
  },
  addNodeView() {
    return ReactNodeViewRenderer(DetailsOpenView)
  }
})

/** Закрывающий тег </details>. */
export const DetailsClose = Node.create({
  name: 'detailsClose',
  group: 'block',
  atom: true,
  selectable: false,
  addAttributes() {
    return {
      blockId: { default: null, renderHTML: () => ({}) },
      blockRaw: { default: null, renderHTML: () => ({}) },
      blockHint: { default: null, renderHTML: () => ({}) }
    }
  },
  parseHTML() {
    return [{ tag: 'div[data-details-close]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-details-close': 'true' })]
  },
  addNodeView() {
    return ReactNodeViewRenderer(DetailsCloseView)
  }
})

export { BLOCK_TYPES }
