// Визуальные TipTap-узлы для HTML-блоков витрины: hero и сетка карточек.
//
// В документе такие блоки остаются атомарными узлами с исходным HTML в
// attrs.blockRaw и структурированными полями в attrs.data. Пока поля не
// менялись, при сохранении берётся blockRaw байт-в-байт; при правке —
// точечный патч исходного HTML (htmlBlocks.ts).
import { useMemo, useState, type JSX } from 'react'
import { createPortal } from 'react-dom'
import { Node, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { Modal } from '../components/Modal'
import {
  parseHeroFields,
  parseMaterialsFields,
  remapHeadingMarker,
  serializeHeroFields,
  serializeMaterialsFields,
  withImageDisplay,
  type HeroFields,
  type MaterialsCard,
  type MaterialsFields
} from './htmlBlocks'

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function heroFieldsOf(attrs: Record<string, unknown>): HeroFields {
  const data = attrs.data as Partial<HeroFields> | undefined
  const fallback = parseHeroFields(text(attrs.blockRaw))
  const source: Partial<HeroFields> = data ?? fallback ?? {}
  return {
    eyebrow: text(source.eyebrow),
    heading: text(source.heading),
    headingMarker: text(source.headingMarker),
    lead: text(source.lead),
    primaryLabel: text(source.primaryLabel),
    primaryHref: text(source.primaryHref),
    ghostLabel: text(source.ghostLabel),
    ghostHref: text(source.ghostHref),
    imageSrc: text(source.imageSrc),
    imageAlt: text(source.imageAlt)
  }
}

function materialsFieldsOf(attrs: Record<string, unknown>): MaterialsFields {
  const data = attrs.data as Partial<MaterialsFields> | undefined
  const fallback = parseMaterialsFields(text(attrs.blockRaw))
  const cards = (data?.cards ?? fallback?.cards ?? []).map((card) => ({
    number: text(card.number),
    title: text(card.title),
    label: text(card.label),
    href: text(card.href)
  }))
  return { cards }
}

// ─── Модальное окно полей hero ───────────────────────────────────────────────

interface HeroDialogProps {
  blockId: string
  fields: HeroFields
  onCancel: () => void
  onSave: (fields: HeroFields) => void
}

function HeroEditDialog({ blockId, fields, onCancel, onSave }: HeroDialogProps): JSX.Element {
  const [draft, setDraft] = useState<HeroFields>(() => ({ ...fields }))
  const formId = `hero-block-form-${blockId}`
  const patch = (part: Partial<HeroFields>): void => setDraft((current) => ({ ...current, ...part }))

  return (
    <Modal
      title="Поля hero-блока"
      subtitle="Правки меняют только текст и ссылки — классы и обёртки остаются"
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onCancel}>
            Отмена
          </button>
          <button type="submit" form={formId} className="btn btn--primary">
            Сохранить
          </button>
        </>
      }
    >
      <form
        id={formId}
        className="form"
        onSubmit={(event) => {
          event.preventDefault()
          onSave(draft)
        }}
      >
        <label className="form__field">
          <span className="form__label">Надзаголовок (eyebrow)</span>
          <input
            className="form__input"
            value={draft.eyebrow}
            onChange={(event) => patch({ eyebrow: event.target.value })}
          />
        </label>
        <label className="form__field">
          <span className="form__label">Заголов H1</span>
          <input
            className="form__input"
            value={draft.heading}
            onChange={(event) => {
              const heading = event.target.value
              patch({
                heading,
                headingMarker: remapHeadingMarker(draft.heading, draft.headingMarker, heading)
              })
            }}
          />
          <span className="form__hint">
            Подсвеченное слово: {draft.headingMarker || 'нет'}. Если оно осталось в заголовке (или
            правится внутри него), подсветка сохранится; можно изменить его в поле ниже.
          </span>
        </label>
        <label className="form__field">
          <span className="form__label">Слово с подсветкой (span.marker)</span>
          <input
            className="form__input"
            value={draft.headingMarker}
            onChange={(event) => patch({ headingMarker: event.target.value })}
          />
        </label>
        <label className="form__field">
          <span className="form__label">Подзаголовок (lead)</span>
          <input
            className="form__input"
            value={draft.lead}
            onChange={(event) => patch({ lead: event.target.value })}
          />
        </label>
        <div className="book-block-fields__row">
          <label className="form__field">
            <span className="form__label">Кнопка «primary» — текст</span>
            <input
              className="form__input"
              value={draft.primaryLabel}
              onChange={(event) => patch({ primaryLabel: event.target.value })}
            />
          </label>
          <label className="form__field">
            <span className="form__label">Кнопка «primary» — ссылка</span>
            <input
              className="form__input"
              value={draft.primaryHref}
              onChange={(event) => patch({ primaryHref: event.target.value })}
              spellCheck={false}
            />
          </label>
        </div>
        <div className="book-block-fields__row">
          <label className="form__field">
            <span className="form__label">Кнопка «ghost» — текст</span>
            <input
              className="form__input"
              value={draft.ghostLabel}
              onChange={(event) => patch({ ghostLabel: event.target.value })}
            />
          </label>
          <label className="form__field">
            <span className="form__label">Кнопка «ghost» — ссылка</span>
            <input
              className="form__input"
              value={draft.ghostHref}
              onChange={(event) => patch({ ghostHref: event.target.value })}
              spellCheck={false}
            />
          </label>
        </div>
        <label className="form__field">
          <span className="form__label">Альтернативный текст картинки (alt)</span>
          <input
            className="form__input"
            value={draft.imageAlt}
            onChange={(event) => patch({ imageAlt: event.target.value })}
          />
          <span className="form__hint">
            Картинка: {draft.imageSrc || '—'}. Путь к файлу меняется в режиме исходника.
          </span>
        </label>
      </form>
    </Modal>
  )
}

// ─── Модальное окно карточек ────────────────────────────────────────────────

interface MaterialsDialogProps {
  blockId: string
  fields: MaterialsFields
  onCancel: () => void
  onSave: (fields: MaterialsFields) => void
}

function MaterialsEditDialog({
  blockId,
  fields,
  onCancel,
  onSave
}: MaterialsDialogProps): JSX.Element {
  const [draft, setDraft] = useState<MaterialsFields>(() => ({
    cards: fields.cards.map((card) => ({ ...card }))
  }))
  const formId = `materials-block-form-${blockId}`
  const patchCard = (index: number, part: Partial<MaterialsCard>): void => {
    setDraft((current) => ({
      cards: current.cards.map((card, i) => (i === index ? { ...card, ...part } : card))
    }))
  }

  return (
    <Modal
      title="Карточки материалов"
      subtitle="Меняются только текст, номер и ссылка; target/rel/классы сохраняются"
      onClose={onCancel}
      wide
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onCancel}>
            Отмена
          </button>
          <button type="submit" form={formId} className="btn btn--primary">
            Сохранить
          </button>
        </>
      }
    >
      <form
        id={formId}
        className="form"
        onSubmit={(event) => {
          event.preventDefault()
          onSave(draft)
        }}
      >
        {draft.cards.map((card, index) => (
          <fieldset key={index} className="book-block-card-field">
            <legend className="book-block-card-field__legend">Карточка {index + 1}</legend>
            <div className="book-block-fields__row book-block-fields__row--card">
              <label className="form__field">
                <span className="form__label">Номер</span>
                <input
                  className="form__input"
                  value={card.number}
                  onChange={(event) => patchCard(index, { number: event.target.value })}
                />
              </label>
              <label className="form__field">
                <span className="form__label">Заголовок карточки</span>
                <input
                  className="form__input"
                  value={card.title}
                  onChange={(event) => patchCard(index, { title: event.target.value })}
                />
              </label>
            </div>
            <div className="book-block-fields__row book-block-fields__row--card">
              <label className="form__field">
                <span className="form__label">Текст ссылки</span>
                <input
                  className="form__input"
                  value={card.label}
                  onChange={(event) => patchCard(index, { label: event.target.value })}
                />
              </label>
              <label className="form__field">
                <span className="form__label">Ссылка (href)</span>
                <input
                  className="form__input"
                  value={card.href}
                  onChange={(event) => patchCard(index, { href: event.target.value })}
                  spellCheck={false}
                />
              </label>
            </div>
          </fieldset>
        ))}
      </form>
    </Modal>
  )
}

// ─── NodeView hero ───────────────────────────────────────────────────────────

function HeroBlockView({ node, updateAttributes }: NodeViewProps): JSX.Element {
  const [editing, setEditing] = useState(false)
  const attrs = node.attrs as Record<string, unknown>
  const raw = text(attrs.blockRaw)
  const data = heroFieldsOf(attrs)
  const display = text(attrs.imageDisplay)
  const previewHtml = useMemo(() => {
    const html = serializeHeroFields(raw, data)
    return display ? withImageDisplay(html, display) : html
  }, [raw, data, display])

  return (
    <NodeViewWrapper className="book-block book-block--hero" data-book-block="hero">
      <div className="book-block__bar">
        <span className="book-block__badge">Hero · витрина</span>
        <span className="book-block__hint">HTML-блок, редактируется по полям</span>
        <button
          type="button"
          className="book-block__edit"
          onClick={() => setEditing(true)}
        >
          Изменить…
        </button>
      </div>
      <div
        className="book-block__preview"
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('a')) event.preventDefault()
        }}
        dangerouslySetInnerHTML={{ __html: previewHtml }}
      />
      {editing
        ? createPortal(
            <HeroEditDialog
              blockId={text(attrs.blockId) || 'hero'}
              fields={data}
              onCancel={() => setEditing(false)}
              onSave={(next) => {
                updateAttributes({ data: next })
                setEditing(false)
              }}
            />,
            document.body
          )
        : null}
    </NodeViewWrapper>
  )
}

// ─── NodeView карточек ──────────────────────────────────────────────────────

function MaterialsBlockView({ node, updateAttributes }: NodeViewProps): JSX.Element {
  const [editing, setEditing] = useState(false)
  const attrs = node.attrs as Record<string, unknown>
  const raw = text(attrs.blockRaw)
  const data = materialsFieldsOf(attrs)
  const previewHtml = useMemo(() => serializeMaterialsFields(raw, data), [raw, data])

  return (
    <NodeViewWrapper className="book-block book-block--materials" data-book-block="materials">
      <div className="book-block__bar">
        <span className="book-block__badge">Карточки · витрина</span>
        <span className="book-block__hint">HTML-блок, редактируется по полям</span>
        <button
          type="button"
          className="book-block__edit"
          onClick={() => setEditing(true)}
        >
          Изменить…
        </button>
      </div>
      <div
        className="book-block__preview"
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('a')) event.preventDefault()
        }}
        dangerouslySetInnerHTML={{ __html: previewHtml }}
      />
      {editing
        ? createPortal(
            <MaterialsEditDialog
              blockId={text(attrs.blockId) || 'materials'}
              fields={data}
              onCancel={() => setEditing(false)}
              onSave={(next) => {
                updateAttributes({ data: next })
                setEditing(false)
              }}
            />,
            document.body
          )
        : null}
    </NodeViewWrapper>
  )
}

// ─── TipTap-узлы ────────────────────────────────────────────────────────────

const metaAttributes = {
  blockId: { default: null, renderHTML: () => ({}) },
  blockRaw: { default: '', renderHTML: () => ({}) },
  blockHint: { default: null, renderHTML: () => ({}) },
  blockSupport: { default: 'raw', renderHTML: () => ({}) }
}

export const HeroBlock = Node.create({
  name: 'heroBlock',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return {
      ...metaAttributes,
      data: { default: null, renderHTML: () => ({}) },
      imageDisplay: { default: '', renderHTML: () => ({}) }
    }
  },
  parseHTML() {
    return [{ tag: 'div[data-book-block="hero"]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', { ...HTMLAttributes, 'data-book-block': 'hero' }]
  },
  addNodeView() {
    return ReactNodeViewRenderer(HeroBlockView)
  }
})

export const MaterialsBlock = Node.create({
  name: 'materialsBlock',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return {
      ...metaAttributes,
      data: { default: null, renderHTML: () => ({}) }
    }
  },
  parseHTML() {
    return [{ tag: 'div[data-book-block="materials"]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', { ...HTMLAttributes, 'data-book-block': 'materials' }]
  },
  addNodeView() {
    return ReactNodeViewRenderer(MaterialsBlockView)
  }
})
