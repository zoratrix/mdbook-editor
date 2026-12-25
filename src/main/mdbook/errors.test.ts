import { describe, expect, it } from 'vitest'
import {
  describeExitCode,
  formatBuildErrors,
  hasErrorSeverity,
  isBuildFailure,
  parseBuildLog
} from './errors'

const TAB = '	'

const successLog = String.raw`2026-12-02 18:56:40 [INFO] (mdbook::book): Book building has started
2026-12-02 18:56:40 [INFO] (mdbook::book): Running the html backend`

const brokenInclude = String.raw`2026-12-02 18:56:48 [INFO] (mdbook::book): Book building has started
2026-12-02 18:56:48 [ERROR] (mdbook::preprocess::links): Error updating "{{#include nope.rs}}", Could not read file for link {{#include nope.rs}} (C:\Users\user\book\src\nope.rs)
2026-12-02 18:56:48 [WARN] (mdbook::preprocess::links): Caused By: Не удается найти указанный файл. (os error 2)
2026-12-02 18:56:48 [INFO] (mdbook::book): Running the html backend`

const brokenSummary = String.raw`2026-12-02 18:56:48 [WARN] (mdbook::book::summary): Expected a start of a link, actually got Some(Text(Borrowed("[")))
2026-12-02 18:56:48 [ERROR] (mdbook::utils): Error: Summary parsing failed for file="C:\\Users\\user\\book\\src\\SUMMARY.md"
2026-12-02 18:56:48 [ERROR] (mdbook::utils): 	Caused By: There was an error parsing the numbered chapters
2026-12-02 18:56:48 [ERROR] (mdbook::utils): 	Caused By: There was an error parsing the numbered chapters
2026-12-02 18:56:48 [ERROR] (mdbook::utils): 	Caused By: failed to parse SUMMARY.md line 4, column 3: The link items for nested chapters must only contain a hyperlink`

const badToml = String.raw`2026-12-02 18:56:48 [ERROR] (mdbook::utils): Error: Invalid configuration file
2026-12-02 18:56:48 [ERROR] (mdbook::utils): 	Caused By: expected a right bracket, found a newline at line 1 column 6`

const badUtf8 = String.raw`2026-12-02 18:56:48 [ERROR] (mdbook::utils): Error: Unable to read "A" (C:\Users\user\book\src\a.md)
2026-12-02 18:56:48 [ERROR] (mdbook::utils): 	Caused By: stream did not contain valid UTF-8`

const missingChapter = String.raw`2026-12-02 18:56:49 [ERROR] (mdbook::utils): Error: Chapter file not found, missing.md
2026-12-02 18:56:49 [ERROR] (mdbook::utils): 	Caused By: Не удается найти указанный файл. (os error 2)`

const missingPreprocessor = String.raw`2026-12-02 18:56:48 [INFO] (mdbook::book): Book building has started
2026-12-02 18:56:48 [WARN] (mdbook::preprocess::cmd): The command wasn't found, is the "admonish" preprocessor installed?
2026-12-02 18:56:48 [WARN] (mdbook::preprocess::cmd): 	Command: mdbook-admonish
2026-12-02 18:56:48 [INFO] (mdbook::book): Running the html backend`

const modernInclude = String.raw` INFO Book building has started
ERROR Error updating "{{#include nope.rs}}", Could not read file for link {{#include nope.rs}} (C:\book\src\nope.rs)
 WARN Caused By: failed to read ` + '`C:\\book\\src\\nope.rs`' + String.raw`
 INFO Running the html backend`

describe('parseBuildLog', () => {
  it('не находит ошибок в успешном логе', () => {
    expect(parseBuildLog(successLog)).toEqual([])
    expect(parseBuildLog('')).toEqual([])
  })

  it('разбирает битый include (0.4.40): ERROR + WARN Caused By, файл из скобок', () => {
    const errors = parseBuildLog(brokenInclude)
    expect(errors).toHaveLength(1)
    expect(errors[0].severity).toBe('error')
    expect(errors[0].file).toMatch(/nope\.rs$/)
    expect(errors[0].causedBy).toContain('os error 2')
    expect(errors[0].humanMessage).toContain('Не удалось подключить файл')
    expect(errors[0].message).not.toContain('Error:')
  })

  it('разбирает ошибку SUMMARY.md со строкой и колонкой', () => {
    const errors = parseBuildLog(brokenSummary)
    expect(errors).toHaveLength(2) // предупреждение парсера + ошибка
    const error = errors.find((entry) => entry.severity === 'error')
    expect(error).toBeDefined()
    expect(error?.file).toMatch(/SUMMARY\.md$/)
    expect(error?.line).toBe(4)
    expect(error?.column).toBe(3)
    expect(error?.humanMessage).toContain('SUMMARY.md')
    expect(error?.humanMessage).toContain(':4:3')
  })

  it('разбирает битый book.toml с координатами', () => {
    const errors = parseBuildLog(badToml)
    expect(errors).toHaveLength(1)
    expect(errors[0].line).toBe(1)
    expect(errors[0].column).toBe(6)
    expect(errors[0].humanMessage).toContain('book.toml')
    expect(errors[0].humanMessage).toContain('right bracket')
  })

  it('разбирает файл не в UTF-8', () => {
    const errors = parseBuildLog(badUtf8)
    expect(errors).toHaveLength(1)
    expect(errors[0].file).toMatch(/a\.md$/)
    expect(errors[0].humanMessage).toContain('UTF-8')
  })

  it('разбирает отсутствующий файл главы', () => {
    const errors = parseBuildLog(missingChapter)
    expect(errors).toHaveLength(1)
    expect(errors[0].file).toBe('missing.md')
    expect(errors[0].humanMessage).toContain('Не найден файл главы')
  })

  it('оставляет предупреждение об отсутствующем препроцессоре предупреждением', () => {
    const errors = parseBuildLog(missingPreprocessor)
    expect(errors.length).toBeGreaterThan(0)
    expect(errors.every((entry) => entry.severity === 'warning')).toBe(true)
    const aboutPreprocessor = errors.find((entry) => entry.humanMessage.includes('препроцессор'))
    expect(aboutPreprocessor).toBeDefined()
    expect(aboutPreprocessor?.humanMessage).toContain('admonish')
  })

  it('поддерживает формат логов 0.5 (ERROR без скобок)', () => {
    const errors = parseBuildLog(modernInclude)
    expect(errors).toHaveLength(1)
    expect(errors[0].severity).toBe('error')
    expect(errors[0].file).toMatch(/nope\.rs$/)
    expect(errors[0].humanMessage).toContain('подключить файл')
  })

  it('разбирает ошибку аргументов clap', () => {
    const errors = parseBuildLog("error: unexpected argument '--error-format' found\n\nUsage: mdbook.exe build [OPTIONS] [dir]")
    expect(errors).toHaveLength(1)
    expect(errors[0].message).toContain('unexpected argument')
  })

  it('не путает несколько независимых ошибок', () => {
    const two = `${brokenInclude}\n${brokenSummary}`
    const errors = parseBuildLog(two)
    expect(errors.filter((entry) => entry.severity === 'error')).toHaveLength(2)
  })
})

describe('isBuildFailure / formatBuildErrors / describeExitCode', () => {
  it('код 0 с ERROR в логе считается неуспехом', () => {
    const errors = parseBuildLog(brokenInclude)
    expect(errors[0].severity).toBe('error')
    expect(isBuildFailure(0, errors)).toBe(true)
    expect(isBuildFailure(0, parseBuildLog(missingPreprocessor))).toBe(false)
  })

  it('код != 0 всегда неуспех', () => {
    expect(isBuildFailure(101, [])).toBe(true)
    expect(isBuildFailure(2, [])).toBe(true)
    expect(isBuildFailure(0, [])).toBe(false)
    expect(hasErrorSeverity(parseBuildLog(missingPreprocessor))).toBe(false)
  })

  it('formatBuildErrors склеивает человеческие сообщения', () => {
    const text = formatBuildErrors(parseBuildLog(`${brokenInclude}\n${badToml}`))
    expect(text).toContain('Не удалось подключить файл')
    expect(text).toContain('book.toml')
  })

  it('объясняет коды возврата', () => {
    expect(describeExitCode(0)).toBe('успех')
    expect(describeExitCode(101)).toContain('ошибка сборки')
    expect(describeExitCode(2)).toContain('аргументы')
    expect(describeExitCode(1)).toContain('сбой')
  })
})


// ─── Настоящие логи mdBook 0.5.4 ─────────────────────────────────────────────

const v054MissingChapter = [
  'ERROR failed to read chapter `missing.md`',
  '\tCaused by: Не удается найти указанный файл. (os error 2)'
].join('\n')

const v054BadToml = [
  'ERROR Invalid configuration file',
  '\tCaused by: TOML parse error at line 1, column 7',
  '  |',
  '1 | [book',
  '  |       ^',
  'unclosed table, expected `]`'
].join('\n')

const v054UnknownField = [
  ' INFO Book building has started',
  'ERROR Failed to deserialize `output.html`',
  '\tCaused by: unknown field `curly-quotes`, expected one of `theme`, `default-theme`',
  ' INFO HTML book written to `C:\\book\\book`'
].join('\n')

const v054MissingSummary = [
  'ERROR failed to read `C:\\book\\src\\SUMMARY.md`',
  '\tCaused by: Не удается найти указанный файл. (os error 2)'
].join('\n')

describe('parseBuildLog: формат mdBook 0.5.4', () => {
  it('failed to read chapter', () => {
    const errors = parseBuildLog(v054MissingChapter)
    expect(errors).toHaveLength(1)
    expect(errors[0].severity).toBe('error')
    expect(errors[0].file).toBe('missing.md')
    expect(errors[0].humanMessage).toContain('Не удалось прочитать главу')
    expect(errors[0].causedBy).toContain('os error 2')
  })

  it('Invalid configuration file с координатами TOML', () => {
    const errors = parseBuildLog(v054BadToml)
    expect(errors).toHaveLength(1)
    expect(errors[0].line).toBe(1)
    expect(errors[0].column).toBe(7)
    expect(errors[0].humanMessage).toContain('book.toml')
  })

  it('Failed to deserialize выводится как ошибка настроек, даже если код возврата 0', () => {
    const errors = parseBuildLog(v054UnknownField)
    expect(errors).toHaveLength(1)
    expect(errors[0].severity).toBe('error')
    expect(errors[0].humanMessage).toContain('book.toml')
    expect(errors[0].humanMessage).toContain('output.html')
    expect(errors[0].humanMessage).toContain('curly-quotes')
    expect(isBuildFailure(0, errors)).toBe(true)
  })

  it('failed to read ...SUMMARY.md', () => {
    const errors = parseBuildLog(v054MissingSummary)
    expect(errors).toHaveLength(1)
    expect(errors[0].file).toMatch(/SUMMARY\.md$/)
    expect(errors[0].humanMessage).toContain('Не найден SUMMARY.md')
  })
})
