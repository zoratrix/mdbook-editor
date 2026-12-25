// Структурированное представление HTML-блоков витрины (hero и сетка карточек).
//
// Блоки остаются обычным HTML в Markdown-файле. Здесь — только чистые
// функции: разобрать исходный HTML в поля для визуального редактора и
// точечно поменять текст/ссылку, не теряя классы, обёртки, aria-hidden,
// target/rel и номера карточек. Всё, что не похоже на знакомый блок,
// остаётся rawBlock (см. buildDocument).
//
// Модуль не зависит от DOM: его можно проверять в обычном node-окружении.

export interface HeroFields {
  eyebrow: string
  heading: string
  /** Текст внутри <span class="marker">…</span> (оранжевая подсветка). */
  headingMarker: string
  lead: string
  primaryLabel: string
  primaryHref: string
  ghostLabel: string
  ghostHref: string
  imageSrc: string
  imageAlt: string
}

export interface MaterialsCard {
  number: string
  title: string
  label: string
  href: string
}

export interface MaterialsFields {
  cards: MaterialsCard[]
}

export type VisualHtmlKind = 'hero' | 'materials'

// ─── Мелкие HTML-помощники ───────────────────────────────────────────────────

function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => safeCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => safeCodePoint(Number(dec)))
    .replace(/&nbsp;/gi, '\u00a0')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
}

function safeCodePoint(value: number): string {
  if (!Number.isFinite(value) || value <= 0 || value > 0x10ffff) return ''
  try {
    return String.fromCodePoint(value)
  } catch {
    return ''
  }
}

function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeAttribute(value: string): string {
  return escapeText(value).replace(/"/g, '&quot;')
}

/** HTML-фрагмент → плоский текст (теги убираются, пробелы схлопываются). */
export function htmlToText(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ''))
    .replace(/\s+/g, ' ')
    .trim()
}

function getAttribute(tag: string, name: string): string | undefined {
  const re = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    'i'
  )
  const match = tag.match(re)
  if (!match) return undefined
  return decodeEntities(match[1] ?? match[2] ?? match[3] ?? '')
}

function setAttribute(tag: string, name: string, value: string): string {
  const re = new RegExp(`(\\s${name}\\s*=\\s*)(?:"[^"]*"|'[^']*'|[^\\s>]+)`, 'i')
  if (re.test(tag)) {
    return tag.replace(re, (_all, prefix: string) => `${prefix}"${escapeAttribute(value)}"`)
  }
  return tag.replace(/\s*\/?>$/, (ending) => {
    const close = ending.endsWith('/>') ? '/>' : '>'
    return ` ${name}="${escapeAttribute(value)}"${close}`
  })
}

function classesOf(openTag: string): string[] {
  return (getAttribute(openTag, 'class') ?? '').split(/\s+/).filter(Boolean)
}

function hasClass(openTag: string, className: string): boolean {
  return classesOf(openTag).includes(className)
}

interface ClassElement {
  start: number
  openEnd: number
  end: number
  open: string
  inner: string
  close: string
}

/** Первый элемент `<tag class="… className …">…</tag>` (без вложенных одноимённых тегов). */
function findClassElement(html: string, tag: string, className: string): ClassElement | null {
  const openRe = new RegExp(`<${tag}\\b[^>]*>`, 'gi')
  let match: RegExpExecArray | null
  while ((match = openRe.exec(html)) !== null) {
    if (!hasClass(match[0], className)) continue
    const closeTag = `</${tag.toLowerCase()}>`
    const closeAt = html.toLowerCase().indexOf(closeTag, openRe.lastIndex)
    if (closeAt < 0) return null
    return {
      start: match.index,
      openEnd: openRe.lastIndex,
      end: closeAt + closeTag.length,
      open: match[0],
      inner: html.slice(openRe.lastIndex, closeAt),
      close: html.slice(closeAt, closeAt + closeTag.length)
    }
  }
  return null
}

function replaceClassElementInner(
  html: string,
  tag: string,
  className: string,
  newInner: string
): string {
  const element = findClassElement(html, tag, className)
  if (!element) return html
  return html.slice(0, element.openEnd) + newInner + html.slice(element.end - element.close.length)
}

/** Меняет ВИДИМЫЙ текст фрагмента, не трогая теги и вложенные [aria-hidden]. */
function replaceVisibleText(html: string, text: string): string {
  const tokens = html.split(/(<[^>]*>)/)
  let hiddenDepth = 0
  let replaced = false
  return tokens
    .map((token) => {
      if (token.startsWith('<')) {
        if (/^<span\b/i.test(token) && /\baria-hidden\s*=\s*["']?true/i.test(token)) hiddenDepth += 1
        else if (/^<\/span\b/i.test(token) && hiddenDepth > 0) hiddenDepth -= 1
        return token
      }
      if (hiddenDepth > 0) return token
      if (!token.trim()) return token
      if (replaced) return ''
      replaced = true
      const lead = token.match(/^\s*/)?.[0] ?? ''
      const trail = token.match(/\s*$/)?.[0] ?? ''
      return `${lead}${escapeText(text)}${trail}`
    })
    .join('')
}

/** Видимый текст без содержимого [aria-hidden] (для подписи кнопки/карточки). */
function visibleText(html: string): string {
  return htmlToText(
    html.replace(/<span\b[^>]*aria-hidden\s*=\s*["']true["'][^>]*>[\s\S]*?<\/span>/gi, ' ')
  )
}

function rootOpenTag(raw: string): string | null {
  const match = raw.match(/^\s*<div\b[^>]*>/i)
  return match ? match[0] : null
}

// ─── Hero ───────────────────────────────────────────────────────────────────

export function parseHeroFields(raw: string): HeroFields | null {
  const root = rootOpenTag(raw)
  if (!root || !hasClass(root, 'hero')) return null

  const eyebrowEl = findClassElement(raw, 'p', 'eyebrow')
  const heading = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(raw)
  const leadEl = findClassElement(raw, 'p', 'hero-lead')
  const primary = findClassElement(raw, 'a', 'button--primary')
  const ghost = findClassElement(raw, 'a', 'button--ghost')
  const image = /<img\b[^>]*>/i.exec(raw)
  if (!eyebrowEl || !heading || !leadEl || !primary || !ghost || !image) return null

  const inner = heading[1] ?? ''
  const marker = /<span\b[^>]*class\s*=\s*["'][^"']*\bmarker\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i.exec(
    inner
  )
  const hrefPrimary = getAttribute(primary.open, 'href')
  const hrefGhost = getAttribute(ghost.open, 'href')
  const imageSrc = getAttribute(image[0], 'src')
  if (hrefPrimary === undefined || hrefGhost === undefined || !imageSrc) return null

  return {
    eyebrow: htmlToText(eyebrowEl.inner),
    heading: htmlToText(inner),
    headingMarker: marker ? htmlToText(marker[1] ?? '') : '',
    lead: htmlToText(leadEl.inner),
    primaryLabel: visibleText(primary.inner),
    primaryHref: hrefPrimary,
    ghostLabel: visibleText(ghost.inner),
    ghostHref: hrefGhost,
    imageSrc,
    imageAlt: getAttribute(image[0], 'alt') ?? ''
  }
}

function headingInner(fields: HeroFields, markerOpenTag: string): string {
  const marker = fields.headingMarker.trim()
  const at = marker ? fields.heading.indexOf(marker) : -1
  if (at < 0) return escapeText(fields.heading)
  return (
    escapeText(fields.heading.slice(0, at)) +
    markerOpenTag +
    escapeText(marker) +
    '</span>' +
    escapeText(fields.heading.slice(at + marker.length))
  )
}

/** Точечно применяет поля hero к исходному HTML (остальной HTML не меняется). */
export function serializeHeroFields(raw: string, fields: HeroFields): string {
  const original = parseHeroFields(raw)
  if (!original) return raw
  let out = raw

  if (fields.eyebrow !== original.eyebrow) {
    out = replaceClassElementInner(out, 'p', 'eyebrow', escapeText(fields.eyebrow))
  }

  if (fields.heading !== original.heading || fields.headingMarker !== original.headingMarker) {
    const match = /(<h1\b[^>]*>)([\s\S]*?)(<\/h1>)/i.exec(out)
    if (match) {
      const oldInner = match[2] ?? ''
      const oldMarker = /<span\b[^>]*class\s*=\s*["'][^"']*\bmarker\b[^"']*["'][^>]*>/i.exec(
        oldInner
      )
      const markerOpenTag = oldMarker ? oldMarker[0] : '<span class="marker">'
      const nextInner = headingInner(fields, markerOpenTag)
      out = out.slice(0, match.index) + match[1] + nextInner + match[3] + out.slice(match.index + match[0].length)
    }
  }

  if (fields.lead !== original.lead) {
    out = replaceClassElementInner(out, 'p', 'hero-lead', escapeText(fields.lead))
  }

  if (fields.primaryLabel !== original.primaryLabel || fields.primaryHref !== original.primaryHref) {
    const anchor = findClassElement(out, 'a', 'button--primary')
    if (anchor) {
      let open = anchor.open
      let inner = anchor.inner
      if (fields.primaryHref !== original.primaryHref) open = setAttribute(open, 'href', fields.primaryHref)
      if (fields.primaryLabel !== original.primaryLabel) inner = replaceVisibleText(inner, fields.primaryLabel)
      out = out.slice(0, anchor.start) + open + inner + anchor.close + out.slice(anchor.end)
    }
  }

  if (fields.ghostLabel !== original.ghostLabel || fields.ghostHref !== original.ghostHref) {
    const anchor = findClassElement(out, 'a', 'button--ghost')
    if (anchor) {
      let open = anchor.open
      let inner = anchor.inner
      if (fields.ghostHref !== original.ghostHref) open = setAttribute(open, 'href', fields.ghostHref)
      if (fields.ghostLabel !== original.ghostLabel) inner = replaceVisibleText(inner, fields.ghostLabel)
      out = out.slice(0, anchor.start) + open + inner + anchor.close + out.slice(anchor.end)
    }
  }

  if (fields.imageSrc !== original.imageSrc || fields.imageAlt !== original.imageAlt) {
    const match = /<img\b[^>]*>/i.exec(out)
    if (match) {
      let tag = match[0]
      if (fields.imageSrc !== original.imageSrc) tag = setAttribute(tag, 'src', fields.imageSrc)
      if (fields.imageAlt !== original.imageAlt) tag = setAttribute(tag, 'alt', fields.imageAlt)
      out = out.slice(0, match.index) + tag + out.slice(match.index + match[0].length)
    }
  }

  return out
}

// ─── Сетка карточек (materials) ──────────────────────────────────────────────

const CARD_RE =
  /<a\b[^>]*class\s*=\s*["'][^"']*\blesson-card\b[^"']*["'][^>]*>[\s\S]*?<\/a>/gi

function parseCard(anchor: string): MaterialsCard | null {
  const open = /^<a\b[^>]*>/i.exec(anchor)
  if (!open) return null
  const href = getAttribute(open[0], 'href')
  if (href === undefined) return null
  const inner = anchor.slice(open[0].length, anchor.lastIndexOf('</a>'))
  const numberEl = findClassElement(inner, 'span', 'lesson-number')
  const titleEl = findClassElement(inner, 'h3', 'lesson-card-title')
  const linkOpen = findClassElement(inner, 'span', 'lesson-card-link')
  if (!numberEl || !titleEl || !linkOpen) return null
  return {
    number: htmlToText(numberEl.inner),
    title: htmlToText(titleEl.inner),
    label: visibleText(inner.slice(linkOpen.openEnd)),
    href
  }
}

export function parseMaterialsFields(raw: string): MaterialsFields | null {
  const root = rootOpenTag(raw)
  if (!root || !hasClass(root, 'lesson-grid')) return null
  const anchors = Array.from(raw.matchAll(CARD_RE), (match) => match[0])
  if (anchors.length === 0) return null
  const cards: MaterialsCard[] = []
  for (const anchor of anchors) {
    const card = parseCard(anchor)
    if (!card) return null
    cards.push(card)
  }
  return { cards }
}

function serializeCard(anchor: string, original: MaterialsCard, card: MaterialsCard): string {
  if (
    original.number === card.number &&
    original.title === card.title &&
    original.label === card.label &&
    original.href === card.href
  ) {
    return anchor
  }
  const open = /^<a\b[^>]*>/i.exec(anchor)
  if (!open) return anchor
  let openTag = open[0]
  let inner = anchor.slice(open[0].length, anchor.lastIndexOf('</a>'))

  if (original.href !== card.href) openTag = setAttribute(openTag, 'href', card.href)
  if (original.number !== card.number) {
    inner = replaceClassElementInner(inner, 'span', 'lesson-number', escapeText(card.number))
  }
  if (original.title !== card.title) {
    inner = replaceClassElementInner(inner, 'h3', 'lesson-card-title', escapeText(card.title))
  }
  if (original.label !== card.label) {
    const link = findClassElement(inner, 'span', 'lesson-card-link')
    if (link) {
      const afterOpen = replaceVisibleText(inner.slice(link.openEnd), card.label)
      inner = inner.slice(0, link.openEnd) + afterOpen
    }
  }
  return openTag + inner + '</a>'
}

/** Точечно применяет поля карточек к исходному HTML. Число карточек не меняется. */
export function serializeMaterialsFields(raw: string, fields: MaterialsFields): string {
  const original = parseMaterialsFields(raw)
  if (!original) return raw
  if (original.cards.length !== fields.cards.length) return raw
  let index = 0
  return raw.replace(CARD_RE, (anchor) => {
    const i = index++
    const card = fields.cards[i]
    const before = original.cards[i]
    if (!card || !before) return anchor
    return serializeCard(anchor, before, card)
  })
}

// ─── Классификация ──────────────────────────────────────────────────────────

/** Какой визуальный блок представляет этот HTML (или null → rawBlock). */
export function classifyVisualHtml(raw: string): VisualHtmlKind | null {
  const root = rootOpenTag(raw)
  if (!root) return null
  if (classesOf(root).includes('hero') && parseHeroFields(raw)) return 'hero'
  if (classesOf(root).includes('lesson-grid') && parseMaterialsFields(raw)) return 'materials'
  return null
}

/**
 * Пересчитывает подсвеченное слово при правке заголовка: если правка
 * затронула только его — подсветка остаётся на новом слове; если слово
 * по-прежнему есть в тексте — находится заново; иначе подсветка снимается.
 */
export function remapHeadingMarker(oldHeading: string, oldMarker: string, newHeading: string): string {
  if (!oldMarker) return ''
  if (newHeading === oldHeading) return oldMarker
  const direct = newHeading.indexOf(oldMarker)
  if (direct >= 0) return oldMarker
  const start = oldHeading.indexOf(oldMarker)
  if (start < 0) return ''
  const oldEnd = start + oldMarker.length
  let prefix = 0
  while (prefix < oldHeading.length && prefix < newHeading.length && oldHeading[prefix] === newHeading[prefix]) {
    prefix += 1
  }
  let suffix = 0
  while (
    suffix < oldHeading.length - prefix &&
    suffix < newHeading.length - prefix &&
    oldHeading[oldHeading.length - 1 - suffix] === newHeading[newHeading.length - 1 - suffix]
  ) {
    suffix += 1
  }
  if (prefix >= start && suffix >= oldHeading.length - oldEnd) {
    const end = newHeading.length - suffix
    let candidate = newHeading.slice(start, end)
    // Правка задела само слово: если границы попали внутрь слова, берём слово целиком.
    if (!/\s/.test(candidate)) {
      const midWord =
        (start > 0 && !/\s/.test(newHeading[start - 1] ?? '')) ||
        (end < newHeading.length && !/\s/.test(newHeading[end] ?? ''))
      if (midWord) {
        let wordStart = start
        let wordEnd = end
        while (wordStart > 0 && !/\s/.test(newHeading[wordStart - 1] ?? '')) wordStart -= 1
        while (wordEnd < newHeading.length && !/\s/.test(newHeading[wordEnd] ?? '')) wordEnd += 1
        candidate = newHeading.slice(wordStart, wordEnd)
      }
    }
    if (candidate.trim()) return candidate.trim()
  }
  return ''
}

/** Заменить src картинки на URL для показа (для предпросмотра в редакторе). */
export function withImageDisplay(html: string, displaySrc: string): string {
  return html.replace(/<img\b[^>]*>/i, (tag) => setAttribute(tag, 'src', displaySrc))
}
