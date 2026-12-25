import { describe, expect, it } from 'vitest'
import {
  classifyVisualHtml,
  htmlToText,
  parseHeroFields,
  parseMaterialsFields,
  remapHeadingMarker,
  serializeHeroFields,
  serializeMaterialsFields,
  withImageDisplay
} from './htmlBlocks'

// Фрагменты витрины collab-book (src/index.md): hero и сетка материалов.
const HERO = "<div class=\"hero hero--long\">\n  <div class=\"hero-copy\">\n    <p class=\"eyebrow eyebrow--sun\">Учебник · 10 уроков</p>\n    <h1>Специалист по коллаборативной промышленной <span class=\"marker\">робототехнике</span> с ИИ</h1>\n    <p class=\"hero-lead\">Материалы для подготовки к чемпионату «Профессионалы» 2026–2027</p>\n    <div class=\"hero-actions\">\n      <a class=\"button button--primary\" href=\"./0-0.html\">Начать <span aria-hidden=\"true\">→</span></a>\n      <a class=\"button button--ghost\" href=\"#materials\">Доп. материалы</a>\n    </div>\n  </div>\n  <div class=\"hero-art\" aria-hidden=\"true\">\n    <img src=\"img/robot-hero.svg\" alt=\"\">\n  </div>\n</div>"
const MATERIALS = "<div class=\"lesson-grid lesson-grid--materials\" id=\"materials\">\n  <a class=\"lesson-card lesson-card--lilac\" href=\"https://disk.yandex.ru/d/6fbwK96FC4qxyQ\" target=\"_blank\" rel=\"noopener noreferrer\">\n    <div class=\"lesson-card-top\"><span class=\"lesson-number\">01</span></div>\n    <h3 class=\"lesson-card-title\">Конкурсная документация</h3>\n    <span class=\"lesson-card-link\">Открыть <span aria-hidden=\"true\">↗</span></span>\n  </a>\n  <a class=\"lesson-card lesson-card--peach\" href=\"https://wiki.appliedrobotics.ru/metod/API-competitions_(.py)/\" target=\"_blank\" rel=\"noopener noreferrer\">\n    <div class=\"lesson-card-top\"><span class=\"lesson-number\">02</span></div>\n    <h3 class=\"lesson-card-title\">API робота</h3>\n    <span class=\"lesson-card-link\">Открыть <span aria-hidden=\"true\">↗</span></span>\n  </a>\n  <a class=\"lesson-card lesson-card--mint\" href=\"https://motioncore.ru/\" target=\"_blank\" rel=\"noopener noreferrer\">\n    <div class=\"lesson-card-top\"><span class=\"lesson-number\">03</span></div>\n    <h3 class=\"lesson-card-title\">Симулятор</h3>\n    <span class=\"lesson-card-link\">Открыть <span aria-hidden=\"true\">↗</span></span>\n  </a>\n</div>"

describe('parseHeroFields', () => {
  it('разбирает поля hero из исходного HTML', () => {
    expect(parseHeroFields(HERO)).toEqual({
      eyebrow: 'Учебник · 10 уроков',
      heading: 'Специалист по коллаборативной промышленной робототехнике с ИИ',
      headingMarker: 'робототехнике',
      lead: 'Материалы для подготовки к чемпионату «Профессионалы» 2026–2027',
      primaryLabel: 'Начать',
      primaryHref: './0-0.html',
      ghostLabel: 'Доп. материалы',
      ghostHref: '#materials',
      imageSrc: 'img/robot-hero.svg',
      imageAlt: ''
    })
  })

  it('не узнаёт чужой HTML, ссылки без классов и неполный hero', () => {
    expect(parseHeroFields('<div class="note">привет</div>')).toBeNull()
    expect(parseHeroFields('<div class="hero"><h1>Без полей</h1></div>')).toBeNull()
    expect(classifyVisualHtml('<div class="hero hero--long"><p>нет</p></div>')).toBeNull()
    expect(classifyVisualHtml('<div class="callout">незнакомый блок</div>')).toBeNull()
  })
})

describe('serializeHeroFields', () => {
  it('без правок возвращает HTML байт-в-байт', () => {
    const fields = parseHeroFields(HERO)!
    expect(serializeHeroFields(HERO, fields)).toBe(HERO)
  })

  it('меняет только eyebrow, lead и alt — разметка и классы остаются', () => {
    const fields = { ...parseHeroFields(HERO)!, eyebrow: 'Новый надзаголовок', lead: 'Новый лид', imageAlt: 'Робот' }
    const next = serializeHeroFields(HERO, fields)
    expect(next).toBe(
      HERO.replace('Учебник · 10 уроков', 'Новый надзаголовок')
        .replace('Материалы для подготовки к чемпионату «Профессионалы» 2026–2027', 'Новый лид')
        .replace('<img src="img/robot-hero.svg" alt="">', '<img src="img/robot-hero.svg" alt="Робот">')
    )
    expect(next).toContain('class="button button--primary" href="./0-0.html"')
  })

  it('правит заголовок, сохраняя span.marker и его класс', () => {
    const fields = parseHeroFields(HERO)!
    const next = serializeHeroFields(HERO, {
      ...fields,
      heading: fields.heading.replace('Специалист', 'Инженер')
    })
    expect(next).toContain('<h1>Инженер по коллаборативной промышленной <span class="marker">робототехнике</span> с ИИ</h1>')
  })

  it('не теряет декоративную стрелку (aria-hidden) при правке текста кнопки', () => {
    const fields = parseHeroFields(HERO)!
    const next = serializeHeroFields(HERO, { ...fields, primaryLabel: 'Поехали' })
    expect(next).toContain('<a class="button button--primary" href="./0-0.html">Поехали <span aria-hidden="true">→</span></a>')
    expect(next).toContain('class="button button--ghost" href="#materials">Доп. материалы</a>')
  })

  it('меняет href кнопки, не трогая её класс и оформление', () => {
    const fields = parseHeroFields(HERO)!
    const next = serializeHeroFields(HERO, { ...fields, ghostHref: '#other' })
    expect(next).toContain('<a class="button button--ghost" href="#other">Доп. материалы</a>')
    expect(next.replace('href="#other"', 'href="#materials"')).toBe(HERO)
  })
})

describe('parseMaterialsFields / serializeMaterialsFields', () => {
  it('разбирает три карточки с номерами, подписями и href', () => {
    const fields = parseMaterialsFields(MATERIALS)!
    expect(fields.cards).toHaveLength(3)
    expect(fields.cards[0]).toEqual({
      number: '01',
      title: 'Конкурсная документация',
      label: 'Открыть',
      href: 'https://disk.yandex.ru/d/6fbwK96FC4qxyQ'
    })
    expect(fields.cards[1]?.href).toBe('https://wiki.appliedrobotics.ru/metod/API-competitions_(.py)/')
    expect(fields.cards[2]?.title).toBe('Симулятор')
  })

  it('без правок возвращает HTML байт-в-байт', () => {
    expect(serializeMaterialsFields(MATERIALS, parseMaterialsFields(MATERIALS)!)).toBe(MATERIALS)
  })

  it('правит только выбранную карточку: target, rel, классы и номера остаются', () => {
    const fields = parseMaterialsFields(MATERIALS)!
    const cards = fields.cards.map((card, i) =>
      i === 1 ? { ...card, title: 'API робота v2', label: 'Перейти', href: 'https://example.com/api' } : card
    )
    const next = serializeMaterialsFields(MATERIALS, { cards })
    expect(next).toContain(
      '<a class="lesson-card lesson-card--peach" href="https://example.com/api" target="_blank" rel="noopener noreferrer">'
    )
    expect(next).toContain('<span class="lesson-number">02</span>')
    expect(next).toContain('<h3 class="lesson-card-title">API робота v2</h3>')
    expect(next).toContain('<span class="lesson-card-link">Перейти <span aria-hidden="true">↗</span></span>')
    // остальные карточки не изменились
    expect(next).toContain('<h3 class="lesson-card-title">Конкурсная документация</h3>')
    expect(next).toContain('<h3 class="lesson-card-title">Симулятор</h3>')
    // весь HTML вне изменённой карточки совпадает с исходным
    const before = MATERIALS.slice(0, MATERIALS.indexOf('lesson-card--peach'))
    expect(next.startsWith(before)).toBe(true)
  })

  it('правит номер карточки, не теряя обёртку lesson-card-top', () => {
    const fields = parseMaterialsFields(MATERIALS)!
    const cards = fields.cards.map((card, i) => (i === 0 ? { ...card, number: '1' } : card))
    const next = serializeMaterialsFields(MATERIALS, { cards })
    expect(next).toContain('<div class="lesson-card-top"><span class="lesson-number">1</span></div>')
  })

  it('число карточек менять нельзя — возвращается исходный HTML', () => {
    const fields = parseMaterialsFields(MATERIALS)!
    expect(serializeMaterialsFields(MATERIALS, { cards: fields.cards.slice(0, 2) })).toBe(MATERIALS)
  })
})

describe('вспомогательные функции', () => {
  it('classifyVisualHtml узнаёт hero и сетку карточек', () => {
    expect(classifyVisualHtml(HERO)).toBe('hero')
    expect(classifyVisualHtml(MATERIALS)).toBe('materials')
  })

  it('htmlToText убирает теги и декодирует сущности', () => {
    expect(htmlToText('<b>Привет</b>,&nbsp;мир &amp; друзья')).toBe('Привет, мир & друзья')
  })

  it('remapHeadingMarker сохраняет подсветку при правке слова и снимает при его удалении', () => {
    const h = 'Специалист по робототехнике с ИИ'
    expect(remapHeadingMarker(h, 'робототехнике', 'Инженер по робототехнике с ИИ')).toBe('робототехнике')
    expect(remapHeadingMarker(h, 'робототехнике', 'Специалист по робототехники с ИИ')).toBe('робототехники')
    // слово заменено целиком — подсветка переезжает на новое слово
    expect(remapHeadingMarker(h, 'робототехнике', 'Специалист по физике с ИИ')).toBe('физике')
    expect(remapHeadingMarker(h, 'робототехнике', 'Специалист с ИИ')).toBe('')
    expect(remapHeadingMarker(h, 'робототехнике', h)).toBe('робототехнике')
  })

  it('withImageDisplay подменяет только src картинки', () => {
    const next = withImageDisplay(HERO, 'book-asset://local/?page=index.md&src=img%2Frobot-hero.svg')
    expect(next).toContain('src="book-asset://local/?page=index.md&amp;src=img%2Frobot-hero.svg"')
    expect(next.replace('src="book-asset://local/?page=index.md&amp;src=img%2Frobot-hero.svg"', 'src="img/robot-hero.svg"')).toBe(HERO)
  })
})