import type { JSONContent } from '@tiptap/core'
import type { BlockHint, MdNode, ParsedPage } from '@core/markdown'
import { assemblePage, parsePage, serializeBlockNode, verifyPage } from '@core/markdown'
import { mdNodeToPm, pmNodeToMdast } from './convert'
import {
  classifyVisualHtml,
  parseHeroFields,
  parseMaterialsFields,
  serializeHeroFields,
  serializeMaterialsFields,
  type HeroFields,
  type MaterialsFields
} from './htmlBlocks'

export interface BlockSnapshot {
  key: string
  hint: BlockHint | null
}

export interface BuiltDocument {
  doc: JSONContent
  snapshot: Map<string, BlockSnapshot>
  parsed: ParsedPage
}

export interface BuildDocumentOptions {
  /** Превращает относительный путь картинки в URL для показа в редакторе. */
  resolveAsset?: (src: string) => string
}

interface DetailsParts {
  summary: string
}

const SUMMARY_RE = /<summary[^>]*>([\s\S]*?)<\/summary>/i
const DETAILS_OPEN_RE = /^\s*<details(?:\s[^>]*)?>/i
const DETAILS_CLOSE_RE = /^\s*<\/details\s*>/i

function stripHtml(value: string): string {
  return value
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim()
}

function extractSummary(raw: string): string {
  const match = SUMMARY_RE.exec(raw)
  return match ? stripHtml(match[1] ?? '') : ''
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Пустой абзац: нет текста и нет вложенных непустых узлов. */
function isEmptyParagraph(node: JSONContent): boolean {
  if (node.type !== 'paragraph') return false
  const content = node.content ?? []
  if (content.length === 0) return true
  return content.every((child) => {
    if (child.type !== 'text') return false
    return !(child.text ?? '').trim()
  })
}

/** Обновляет <summary> в сыром открывающем блоке, сохраняя остальной HTML. */
function serializeDetailsOpen(node: JSONContent, eol: 'lf' | 'crlf'): string {
  const raw = String(node.attrs?.blockRaw ?? '')
  const summary = escapeHtml(String(node.attrs?.summary ?? ''))
  if (SUMMARY_RE.test(raw)) {
    return raw.replace(SUMMARY_RE, `<summary>${summary}</summary>`)
  }
  return raw.replace(/<details([^>]*)>/i, `<details$1>${eol}<summary>${summary}</summary>`)
}

function hydrateImages(
  node: JSONContent,
  resolveAsset?: (src: string) => string
): JSONContent {
  let result = node
  if (node.type === 'image') {
    const attrs = (node.attrs ?? {}) as Record<string, unknown>
    const markdownSrc =
      typeof attrs.markdownSrc === 'string'
        ? attrs.markdownSrc
        : typeof attrs.src === 'string'
          ? attrs.src
          : ''
    let display = typeof attrs.src === 'string' ? attrs.src : markdownSrc
    if (
      markdownSrc &&
      resolveAsset &&
      !/^(https?:|data:|blob:|book-asset:|\/api\/asset)/i.test(markdownSrc)
    ) {
      try {
        display = resolveAsset(markdownSrc)
      } catch {
        display = markdownSrc
      }
    }
    result = { ...node, attrs: { ...attrs, markdownSrc, src: display } }
  }
  if (result.content?.length) {
    const content = result.content.map((child) => hydrateImages(child, resolveAsset))
    if (content.some((child, index) => child !== result.content![index])) {
      result = { ...result, content }
    }
  }
  return result
}

/** URL картинки для показа в редакторе; при сбое оставляем исходный путь. */
function displayAsset(src: string, resolveAsset?: (src: string) => string): string {
  if (!resolveAsset || !src) return src
  try {
    return resolveAsset(src)
  } catch {
    return src
  }
}

/** Собирает документ ProseMirror из Markdown страницы. */
export function buildDocument(
  text: string,
  options: BuildDocumentOptions = {}
): BuiltDocument {
  const parsed = parsePage(text)
  const content: JSONContent[] = []
  const snapshot = new Map<string, BlockSnapshot>()

  for (const block of parsed.blocks) {
    const hint = (block.hint ?? {}) as BlockHint
    const meta = {
      blockId: block.id,
      blockRaw: block.raw,
      blockHint: hint,
      blockSupport: block.support
    }
    // Раскрывающийся блок: открывающий/закрывающий HTML-теги показываем
    // как редактируемые «маркеры», содержимое между ними — обычные блоки.
    const trimmedRaw = block.raw.trimStart()
    if (DETAILS_OPEN_RE.test(trimmedRaw)) {
      const node: JSONContent = {
        type: 'detailsOpen',
        attrs: { ...meta, summary: extractSummary(block.raw) }
      }
      content.push(node)
      snapshot.set(block.id, { key: blockContentKey(node), hint })
      continue
    }
    if (DETAILS_CLOSE_RE.test(trimmedRaw)) {
      const node: JSONContent = { type: 'detailsClose', attrs: { ...meta } }
      content.push(node)
      snapshot.set(block.id, { key: blockContentKey(node), hint })
      continue
    }
    // Знакомые HTML-блоки витрины (hero, сетка карточек) показываем визуально.
    // Незнакомый HTML остаётся rawBlock ниже.
    if (block.support === 'raw') {
      const visualKind = classifyVisualHtml(block.raw)
      if (visualKind === 'hero') {
        const data = parseHeroFields(block.raw)
        if (data) {
          const node: JSONContent = {
            type: 'heroBlock',
            attrs: {
              ...meta,
              data,
              imageDisplay: displayAsset(data.imageSrc, options.resolveAsset)
            }
          }
          content.push(node)
          snapshot.set(block.id, { key: blockContentKey(node), hint })
          continue
        }
      }
      if (visualKind === 'materials') {
        const data = parseMaterialsFields(block.raw)
        if (data) {
          const node: JSONContent = { type: 'materialsBlock', attrs: { ...meta, data } }
          content.push(node)
          snapshot.set(block.id, { key: blockContentKey(node), hint })
          continue
        }
      }
    }
    if (block.support === 'supported') {
      try {
        const pm = mdNodeToPm(block.node as unknown as MdNode)
        if (pm) {
          const node: JSONContent = hydrateImages(
            { ...pm, attrs: { ...(pm.attrs ?? {}), ...meta } },
            options.resolveAsset
          )
          content.push(node)
          snapshot.set(block.id, { key: blockContentKey(node), hint })
          continue
        }
      } catch {
        // упадём в raw-блок ниже — данные важнее визуальности
      }
    }
    content.push({
      type: 'rawBlock',
      attrs: {
        blockId: block.id,
        raw: block.raw,
        kind: block.kind ?? 'raw',
        label: block.label ?? 'Специальный блок'
      }
    })
    snapshot.set(block.id, { key: `raw:${block.raw}`, hint })
  }

  if (!content.length) {
    content.push({ type: 'paragraph', attrs: { blockId: null } })
  }
  return { doc: { type: 'doc', content }, snapshot, parsed }
}

/**
 * Собирает Markdown из текущего документа редактора.
 * Нетронутые блоки берутся из исходника байт-в-байт, изменённые
 * сериализуются, результат проверяется обратным разбором.
 */
export function buildMarkdownFromDoc(
  built: BuiltDocument,
  doc: JSONContent,
  eol: 'lf' | 'crlf'
): string {
  const ordered: Array<{ id: string; markdown?: string }> = []
  for (const node of doc.content ?? []) {
    // Пустой абзац — это визуальный «Enter», а не блок Markdown.
    // В Markdown пустых блоков нет: пропускаем его, иначе проверка
    // сохранения увидит лишний/недостающий блок.
    if (isEmptyParagraph(node)) continue
    const id = (node.attrs?.blockId as string) ?? ''
    if (node.type === 'rawBlock') {
      ordered.push({ id, markdown: (node.attrs?.raw as string) ?? '' })
      continue
    }
    if (node.type === 'detailsOpen') {
      const snap = built.snapshot.get(id)
      if (snap && snap.key === blockContentKey(node)) {
        ordered.push({ id })
      } else {
        ordered.push({ id, markdown: serializeDetailsOpen(node, eol) })
      }
      continue
    }
    if (node.type === 'detailsClose') {
      ordered.push({ id, markdown: String(node.attrs?.blockRaw ?? '') })
      continue
    }
    if (node.type === 'heroBlock' || node.type === 'materialsBlock') {
      const snap = built.snapshot.get(id)
      if (snap && snap.key === blockContentKey(node)) {
        ordered.push({ id })
        continue
      }
      const raw = String(node.attrs?.blockRaw ?? '')
      const data = node.attrs?.data as HeroFields | MaterialsFields | undefined
      const markdown = !data
        ? raw
        : node.type === 'heroBlock'
          ? serializeHeroFields(raw, data as HeroFields)
          : serializeMaterialsFields(raw, data as MaterialsFields)
      ordered.push({ id, markdown })
      continue
    }
    const snap = built.snapshot.get(id)
    const key = blockContentKey(node)
    if (snap && snap.key === key) {
      ordered.push({ id })
      continue
    }
    const md = pmNodeToMdast(node, snap?.hint ?? null)
    if (!md) {
      throw new Error(
        'Не удалось сохранить блок: его нельзя корректно преобразовать в Markdown. ' +
          'Откройте режим исходника и проверьте этот блок.'
      )
    }
    ordered.push({ id, markdown: serializeBlockNode(md, snap?.hint ?? {}, eol) })
  }
  const text = assemblePage(built.parsed, ordered)
  const check = verifyPage(built.parsed, text, ordered)
  if (!check.ok) {
    throw new Error(
      `Проверка сохранения не пройдена: ${check.reason ?? 'неизвестная причина'}. ` +
        'Файл не изменён.'
    )
  }
  return text
}

/**
 * Аварийная нормализация всей страницы: используется только если обычное
 * сохранение с побайтовым сохранением блоков не прошло проверку. Пользователь
 * не должен терять набранный текст из-за редкой ошибки разбора.
 */
export function buildCanonicalMarkdown(doc: JSONContent, eol: 'lf' | 'crlf'): string {
  const parts: string[] = []
  const newline = eol === 'crlf' ? '\r\n' : '\n'
  for (const node of doc.content ?? []) {
    if (isEmptyParagraph(node)) continue
    let markdown: string | undefined
    if (node.type === 'rawBlock') {
      markdown = String(node.attrs?.raw ?? '')
    } else if (node.type === 'detailsOpen') {
      markdown = serializeDetailsOpen(node, eol)
    } else if (node.type === 'detailsClose') {
      markdown = String(node.attrs?.blockRaw ?? '')
    } else if (node.type === 'heroBlock' || node.type === 'materialsBlock') {
      const raw = String(node.attrs?.blockRaw ?? '')
      const data = node.attrs?.data as HeroFields | MaterialsFields | undefined
      markdown = !data
        ? raw
        : node.type === 'heroBlock'
          ? serializeHeroFields(raw, data as HeroFields)
          : serializeMaterialsFields(raw, data as MaterialsFields)
    } else {
      const hint = (node.attrs?.blockHint ?? null) as BlockHint | null
      const md = pmNodeToMdast(node, hint)
      if (!md) {
        throw new Error('Блок нельзя преобразовать в Markdown.')
      }
      markdown = serializeBlockNode(md, hint ?? {}, eol)
    }
    if (markdown) parts.push(markdown)
  }
  if (!parts.length) return ''
  return parts.join(newline + newline) + newline
}

function blockContentKey(node: JSONContent): string {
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
