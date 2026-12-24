import { describe, expect, it } from 'vitest'
import { parseSummaryPagePaths } from './summary-pages'

// Фрагмент настоящего SUMMARY.md книги test-books/esr-mdbook.
const realSummary = `# Summary

# Раздел 1. Задания чемпионата "Профессионалы"

- [Модуль А: ввод в эксплуатацию (задание)](./z_modA.md)
- [Модуль Б: диагностика и обслуживание (задание)](./z_modB.md)
- [Модуль В: ремонт (задание)](./z_modV.md)

# Раздел 2. Решение модулей

- [Модуль А: ввод в эксплуатацию (решение)](./r_modA.md)
- [Модуль Б: диагностика и обслуживание (решение)](./r_modB.md)
`

describe('parseSummaryPagePaths', () => {
  it('находит все главы настоящего SUMMARY.md и нормализует ./', () => {
    expect(parseSummaryPagePaths(realSummary)).toEqual([
      'z_modA.md',
      'z_modB.md',
      'z_modV.md',
      'r_modA.md',
      'r_modB.md'
    ])
  })

  it('поддерживает префиксные/суффиксные главы, вложенность и пробелы в <>', () => {
    const summary = `
[Введение](README.md)

# Часть I

- [Первая](ch1.md)
  - [Вложенная](<sub/страница с пробелом.md>)
- [Черновик]()
- [Внешняя](https://example.com)
- [Абсолютная](/docs/a.md)
- [Почта](mailto:x@y.z)

[Приложение](suffix.md)
`
    expect(parseSummaryPagePaths(summary)).toEqual([
      'README.md',
      'ch1.md',
      'sub/страница с пробелом.md',
      'suffix.md'
    ])
  })

  it('игнорирует комментарии, разделители и заголовки частей', () => {
    const summary = `# Summary

<!-- - [Скрытая](hidden.md) -->
[//]: # (тоже комментарий)

- [A](a.md)

---

- [B](b.md)
`
    expect(parseSummaryPagePaths(summary)).toEqual(['a.md', 'b.md'])
  })

  it('понимает CRLF и BOM', () => {
    const summary = `\uFEFF# Summary\r\n\r\n- [A](a.md)\r\n`
    expect(parseSummaryPagePaths(summary)).toEqual(['a.md'])
  })

  it('нормализует обратные слэши и убирает дубликаты', () => {
    expect(parseSummaryPagePaths('- [A](sub\\a.md)\n- [B](./sub/a.md)\n')).toEqual(['sub/a.md'])
  })

  it('пустой SUMMARY.md даёт пустой список', () => {
    expect(parseSummaryPagePaths('# Summary\n')).toEqual([])
  })
})
