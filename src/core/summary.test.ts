import { describe, expect, it } from 'vitest'
import { parseSummary } from './summary'
import { insertChapterEntry, moveChapterEntry, updateChapterEntry } from './summaryEdit'

// Настоящий SUMMARY.md collab-book после перехода на витрину.
const SUMMARY = "# Summary\n\n[Главная](./index.md)\n\n# Раздел 1. Базовые понятия\n\n- [База про ООП Oython](./0-0.md)\n- [Простое окно программы с помощью PyQt](./0-1.md)\n- [Форма в Qt Designer](./0-2.md)\n- [Реакции интерфейса](./0-3.md)\n- [Таблицы в интерфейсе](./0-4.md)\n- [Управление роботом 1](./upravlenie-robotom-1.md)\n- [Безопасное управление](./bezopasnoe-upravlenie.md)\n- [Управление роботом 2](./upravlenie-robotom-2.md)\n- [Сохранение журнала в файл](./sohranenie-zhurnala-v-fayl.md)\n- [Статистика по объектам манипуляции](./statistika-po-obektam-manipulyatsii.md)\n"

describe('SUMMARY.md с prefix-страницей «Главная»', () => {
  it('«Главная» — первая страница, kind=prefix, без номера и вложенности', () => {
    const parsed = parseSummary(SUMMARY)
    const first = parsed.tree[0]
    expect(first).toMatchObject({
      kind: 'prefix',
      title: 'Главная',
      path: 'index.md',
      level: 0,
      children: []
    })
    expect(parsed.pages[0]).toEqual({ title: 'Главная', path: 'index.md' })
    expect(parsed.tree[1]?.kind).toBe('part')
    expect(parsed.tree[2]?.kind).toBe('chapter')
  })

  it('после prefix идут ровно десять пронумерованных глав в прежнем порядке', () => {
    const parsed = parseSummary(SUMMARY)
    const chapters = parsed.tree.filter((node) => node.kind === 'chapter')
    expect(chapters).toHaveLength(10)
    expect(chapters.map((node) => node.path)).toEqual([
      '0-0.md',
      '0-1.md',
      '0-2.md',
      '0-3.md',
      '0-4.md',
      'upravlenie-robotom-1.md',
      'bezopasnoe-upravlenie.md',
      'upravlenie-robotom-2.md',
      'sohranenie-zhurnala-v-fayl.md',
      'statistika-po-obektam-manipulyatsii.md'
    ])
    expect(parsed.pages.map((page) => page.path)[0]).toBe('index.md')
    expect(parsed.pages).toHaveLength(11)
  })

  it('переименование «Главной» не превращает её в обычный пункт списка', () => {
    const result = updateChapterEntry(SUMMARY, 'index.md', { title: 'Старт' })
    expect(result.text).toBe(SUMMARY.replace('[Главная](./index.md)', '[Старт](./index.md)'))
    expect(result.text).toContain('\n[Старт](./index.md)\n')
    expect(result.text).not.toContain('- [Старт]')
    const again = parseSummary(result.text)
    expect(again.tree[0]?.kind).toBe('prefix')
  })

  it('смена пути «Главной» сохраняет префиксный синтаксис и ./', () => {
    const result = updateChapterEntry(SUMMARY, 'index.md', { path: 'home.md' })
    expect(result.text).toContain('\n[Главная](./home.md)\n')
    expect(parseSummary(result.text).tree[0]?.kind).toBe('prefix')
  })

  it('вставка новой главы после «Главной» оставляет её первой и префиксной', () => {
    const result = insertChapterEntry(SUMMARY, {
      title: 'Новый урок',
      path: 'new-lesson.md',
      afterRelPath: 'index.md'
    })
    expect(result.text).toContain('\n[Главная](./index.md)\n- [Новый урок](./new-lesson.md)')
    const parsed = parseSummary(result.text)
    expect(parsed.pages[0]?.path).toBe('index.md')
    expect(parsed.tree[0]?.kind).toBe('prefix')
    expect(parsed.pages).toHaveLength(12)
  })

  it('prefix-страницу нельзя случайно сдвинуть как обычную главу', () => {
    expect(() => moveChapterEntry(SUMMARY, 'index.md', { direction: 'down' })).toThrow()
    expect(() => moveChapterEntry(SUMMARY, 'index.md', { direction: 'up' })).toThrow()
    expect(parseSummary(SUMMARY).tree[0]?.kind).toBe('prefix')
  })
})
