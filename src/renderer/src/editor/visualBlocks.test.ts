import { describe, expect, it } from 'vitest'
import { parsePage } from '@core/markdown'
import { buildDocument, buildMarkdownFromDoc } from './document'

const PAGE = "<div class=\"hero hero--long\">\n  <div class=\"hero-copy\">\n    <p class=\"eyebrow eyebrow--sun\">Учебник · 10 уроков</p>\n    <h1>Специалист по коллаборативной промышленной <span class=\"marker\">робототехнике</span> с ИИ</h1>\n    <p class=\"hero-lead\">Материалы для подготовки к чемпионату «Профессионалы» 2026–2027</p>\n    <div class=\"hero-actions\">\n      <a class=\"button button--primary\" href=\"./0-0.html\">Начать <span aria-hidden=\"true\">→</span></a>\n      <a class=\"button button--ghost\" href=\"#materials\">Доп. материалы</a>\n    </div>\n  </div>\n  <div class=\"hero-art\" aria-hidden=\"true\">\n    <img src=\"img/robot-hero.svg\" alt=\"\">\n  </div>\n</div>\n\n## Дополнительные материалы\n\n<div class=\"lesson-grid lesson-grid--materials\" id=\"materials\">\n  <a class=\"lesson-card lesson-card--lilac\" href=\"https://disk.yandex.ru/d/6fbwK96FC4qxyQ\" target=\"_blank\" rel=\"noopener noreferrer\">\n    <div class=\"lesson-card-top\"><span class=\"lesson-number\">01</span></div>\n    <h3 class=\"lesson-card-title\">Конкурсная документация</h3>\n    <span class=\"lesson-card-link\">Открыть <span aria-hidden=\"true\">↗</span></span>\n  </a>\n  <a class=\"lesson-card lesson-card--peach\" href=\"https://wiki.appliedrobotics.ru/metod/API-competitions_(.py)/\" target=\"_blank\" rel=\"noopener noreferrer\">\n    <div class=\"lesson-card-top\"><span class=\"lesson-number\">02</span></div>\n    <h3 class=\"lesson-card-title\">API робота</h3>\n    <span class=\"lesson-card-link\">Открыть <span aria-hidden=\"true\">↗</span></span>\n  </a>\n  <a class=\"lesson-card lesson-card--mint\" href=\"https://motioncore.ru/\" target=\"_blank\" rel=\"noopener noreferrer\">\n    <div class=\"lesson-card-top\"><span class=\"lesson-number\">03</span></div>\n    <h3 class=\"lesson-card-title\">Симулятор</h3>\n    <span class=\"lesson-card-link\">Открыть <span aria-hidden=\"true\">↗</span></span>\n  </a>\n</div>\n"

describe('визуальные HTML-блоки в документе редактора', () => {
  it('hero и материалы становятся отдельными узлами, unchanged сохраняется байт-в-байт', () => {
    const built = buildDocument(PAGE)
    expect(built.doc.content?.map((node) => node.type)).toEqual([
      'heroBlock',
      'heading',
      'materialsBlock'
    ])
    expect(built.doc.content?.[0]?.attrs?.data?.eyebrow).toBe('Учебник · 10 уроков')
    expect(built.doc.content?.[2]?.attrs?.data?.cards).toHaveLength(3)
    expect(buildMarkdownFromDoc(built, built.doc, 'lf')).toBe(PAGE)
  })

  it('правка eyebrow меняет только текст и проходит проверку сохранения', () => {
    const built = buildDocument(PAGE)
    const doc = structuredClone(built.doc)
    const hero = doc.content![0]!
    hero.attrs = { ...hero.attrs, data: { ...hero.attrs!.data, eyebrow: 'Новый eyebrow' } }
    const text = buildMarkdownFromDoc(built, doc, 'lf')
    expect(text).toBe(PAGE.replace('Учебник · 10 уроков', 'Новый eyebrow'))
  })

  it('правка заголовка сохраняет span.marker; правка lead и карточки точечная', () => {
    const built = buildDocument(PAGE)
    const doc = structuredClone(built.doc)
    const hero = doc.content![0]!
    hero.attrs = {
      ...hero.attrs,
      data: { ...hero.attrs!.data, heading: hero.attrs!.data.heading.replace('Специалист', 'Инженер'), lead: 'Лид' }
    }
    const cards = doc.content![2]!.attrs!.data.cards.map((card: { title: string; href: string }, index: number) =>
      index === 0 ? { ...card, title: 'Документы', href: 'https://example.com/docs' } : card
    )
    doc.content![2]!.attrs = { ...doc.content![2]!.attrs, data: { cards } }
    const text = buildMarkdownFromDoc(built, doc, 'lf')
    expect(text).toContain('<h1>Инженер по коллаборативной промышленной <span class="marker">робототехнике</span> с ИИ</h1>')
    expect(text).toContain('<p class="hero-lead">Лид</p>')
    expect(text).toContain('<a class="lesson-card lesson-card--lilac" href="https://example.com/docs" target="_blank" rel="noopener noreferrer">')
    expect(text).toContain('<h3 class="lesson-card-title">Документы</h3>')
    expect(text).toContain('aria-hidden="true">↗</span>')
    // всё, что не редактировали, осталось как было
    expect(text).toContain('<h3 class="lesson-card-title">API робота</h3>')
    expect(text).toContain('href="https://motioncore.ru/"')
  })

  it('resolveAsset подставляет URL картинки только для показа, не для сохранения', () => {
    const built = buildDocument(PAGE, { resolveAsset: (src) => `asset:${src}` })
    expect(built.doc.content?.[0]?.attrs?.imageDisplay).toBe('asset:img/robot-hero.svg')
    expect(buildMarkdownFromDoc(built, built.doc, 'lf')).toBe(PAGE)
  })

  it('незнакомый HTML остаётся rawBlock', () => {
    const text = '<div class="note">\n  привет\n</div>\n'
    const built = buildDocument(text)
    expect(built.doc.content?.[0]?.type).toBe('rawBlock')
    expect(buildMarkdownFromDoc(built, built.doc, 'lf')).toBe(text)
  })

  it('после правки блок снова разбирается как hero (idempotent)', () => {
    const built = buildDocument(PAGE)
    const doc = structuredClone(built.doc)
    const hero = doc.content![0]!
    hero.attrs = { ...hero.attrs, data: { ...hero.attrs!.data, heading: 'Новый заголовок с подсветкой', headingMarker: 'подсветкой' } }
    const text = buildMarkdownFromDoc(built, doc, 'lf')
    const again = buildDocument(text)
    expect(again.doc.content?.[0]?.type).toBe('heroBlock')
    expect(again.doc.content?.[0]?.attrs?.data?.heading).toBe('Новый заголовок с подсветкой')
    expect(again.doc.content?.[0]?.attrs?.data?.headingMarker).toBe('подсветкой')
    expect(buildMarkdownFromDoc(again, again.doc, 'lf')).toBe(text)
  })
})
