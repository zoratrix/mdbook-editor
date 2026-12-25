// Разбор логов mdBook и единые сообщения об ошибках для UI.
//
// Поддерживаются оба формата:
//  - 0.4.x: `2026-12-02 18:56:48 [ERROR] (mdbook::utils): Error: ...`
//    продолжения приходят отдельными строками того же уровня с `Caused By:`;
//  - 0.5.x: ` ERROR ...` / `\tCaused by: ...`.
//
// Функции чистые (кроме ничего), пригодны для unit-тестов.

import type { BuildError } from '../../shared/types'

export type BuildLogSeverity = 'error' | 'warning'

export interface ParsedBuildError extends BuildError {
  severity: BuildLogSeverity
  /** Готовый текст для пользователя (на русском). */
  humanMessage: string
  /** Склеенные строки `Caused by:` (или `Caused By:`). */
  causedBy?: string
  /** Цель mdBook, например `mdbook::utils` (в логах 0.4). */
  target?: string
}

export const MDBOOK_EXIT = {
  ok: 0,
  serveCrash: 1,
  usage: 2,
  failure: 101
} as const

interface RawLogRecord {
  level: 'ERROR' | 'WARN' | 'INFO' | 'DEBUG' | 'TRACE'
  target?: string
  firstLine: string
  message: string
  continuation: string[]
}

const LEVEL_LINE =
  /^(?:\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?\s+)?\[(ERROR|WARN|INFO|DEBUG|TRACE)\](?:\s*\(([^)]*)\))?:?\s?(.*)$/
const PLAIN_LEVEL_LINE = /^\s*(ERROR|WARN|INFO|DEBUG|TRACE)\s+(.+)$/
const CLAP_LINE = /^\s*(?:error|Error):\s+(.+)$/

/** Разбирает stderr сборки mdBook в список ошибок и предупреждений. */
export function parseBuildLog(stderr: string): ParsedBuildError[] {
  const records: RawLogRecord[] = []
  let current: RawLogRecord | null = null

  for (const rawLine of splitLines(stderr)) {
    const level = matchLevelLine(rawLine)
    if (level) {
      const isCausedBy = /^\s*Caused\s+by:\s*/i.test(level.message)
      if (isCausedBy && current) {
        current.continuation.push(stripTabs(level.message))
        continue
      }
      if (level.level !== 'ERROR' && level.level !== 'WARN') {
        current = null
        continue
      }
      current = {
        level: level.level,
        target: level.target,
        firstLine: rawLine,
        message: cleanMessage(level.message),
        continuation: []
      }
      records.push(current)
      continue
    }

    const clap = rawLine.match(CLAP_LINE)
    if (clap) {
      current = {
        level: 'ERROR',
        firstLine: rawLine,
        message: clap[1].trim(),
        continuation: []
      }
      records.push(current)
      continue
    }

    if (current) current.continuation.push(rawLine)
  }

  return records
    .filter((record) => record.message.length > 0 || record.continuation.some((line) => line.trim()))
    .map(toParsedError)
}

function toParsedError(record: RawLogRecord): ParsedBuildError {
  const continuation = record.continuation.filter((line) => line.trim().length > 0)
  const causedByLines = continuation
    .map((line) => line.match(/^\s*Caused\s+by:\s*(.*)$/i)?.[1]?.trim())
    .filter((line): line is string => Boolean(line))
  const otherLines = continuation.filter((line) => !/^\s*Caused\s+by:/i.test(line))

  const causedBy = causedByLines.length > 0 ? [...new Set(causedByLines)].join('; ') : undefined
  const text = [record.message, ...continuation].join('\n')
  const file = extractFile(text)
  const line = extractLine(text)
  const column = extractColumn(text)
  const severity: BuildLogSeverity = record.level === 'WARN' ? 'warning' : 'error'

  const humanMessage = humanize({
    severity,
    message: record.message,
    file,
    line,
    column,
    causedBy,
    otherLines,
    target: record.target
  })

  return {
    severity,
    humanMessage,
    message: record.message,
    file,
    line,
    column,
    raw: [record.firstLine, ...record.continuation].join('\n'),
    causedBy,
    target: record.target
  }
}

interface HumanizeInput {
  severity: BuildLogSeverity
  message: string
  file?: string
  line?: number
  column?: number
  causedBy?: string
  otherLines: string[]
  target?: string
}

function humanize(input: HumanizeInput): string {
  const { message, file, line, column, causedBy, severity } = input
  const detail = causedBy ?? collapseDetail(input.otherLines) ?? message
  const location = formatLocation(file, line, column)
  const lower = `${message} ${causedBy ?? ''} ${input.otherLines.join(' ')}`.toLowerCase()

  if (lower.includes('summary parsing failed')) {
    return `Ошибка в SUMMARY.md${location}: ${detail}`
  }
  if (lower.includes('invalid configuration file') || lower.includes('could not load configuration')) {
    return `Ошибка в book.toml${location}: ${detail}`
  }
  if (lower.includes('failed to deserialize')) {
    const section = message.match(/`([^`]+)`/)?.[1] ?? 'book.toml'
    return `Ошибка в настройках ${section} (book.toml)${location}: ${detail}`
  }
  if (lower.includes('failed to read') && lower.includes('summary.md')) {
    return `Не найден SUMMARY.md${file ? `: ${file}` : ''}. ${detail}`
  }
  if (lower.includes('couldn\u2019t open summary.md') || lower.includes("couldn't open summary.md")) {
    return `Не найден SUMMARY.md${file ? `: ${file}` : ''}. ${detail}`
  }
  if (lower.includes('could not read file for link') || lower.includes('error updating "{{#')) {
    return `Не удалось подключить файл${file ? ` ${file}` : ''}: ${detail}`
  }
  if (lower.includes("wasn't found") && lower.includes('preprocessor')) {
    const name = message.match(/"([^"]+)"/)?.[1] ?? message.match(/`([^`]+)`/)?.[1] ?? 'неизвестный'
    return `Не установлен препроцессор «${name}». ${detail}`
  }
  if (lower.includes('chapter file not found')) {
    return `Не найден файл главы${file ? ` ${file}` : ''}: ${detail}`
  }
  if (lower.includes('failed to read chapter')) {
    return `Не удалось прочитать главу${file ? ` ${file}` : ''}: ${detail}`
  }
  if (lower.includes('valid utf-8')) {
    return `Файл не в кодировке UTF-8${file ? `: ${file}` : ''}`
  }
  if (lower.includes('unable to create missing chapters')) {
    return `mdBook не смог создать отсутствующие главы. Проверьте пути и внешние ссылки в SUMMARY.md. ${detail}`
  }
  if (lower.includes('failed to execute `rustdoc`') || lower.includes('failed to execute rustdoc')) {
    return 'Не найден rustdoc: похоже, Rust не установлен. Компиляция примеров недоступна.'
  }
  if (lower.includes('duplicate file in summary.md')) {
    return `Ошибка в SUMMARY.md: один файл указан дважды. ${detail}`
  }
  if (lower.includes('rendering failed')) {
    return `Ошибка рендеринга mdBook: ${detail}`
  }
  if (severity === 'warning') {
    return `Предупреждение mdBook${location}: ${detail}`
  }
  return `Ошибка mdBook${location}: ${detail}`
}

function collapseDetail(lines: string[]): string | undefined {
  const meaningful = lines
    .map((line) => stripTabs(line).trim())
    .filter((line) => line.length > 0)
    .filter((line) => !/^\|?$/.test(line))
    .filter((line) => !/^\d+\s*\|/.test(line))
    .filter((line) => !/^\^+$/.test(line))
  return meaningful.length > 0 ? meaningful[meaningful.length - 1] : undefined
}

function formatLocation(file?: string, line?: number, column?: number): string {
  if (file) {
    const suffix = line ? `:${line}` : ''
    const columnSuffix = column ? `:${column}` : ''
    return ` (${file}${suffix}${columnSuffix})`
  }
  if (line) {
    return ` (строка ${line}${column ? `, колонка ${column}` : ''})`
  }
  return ''
}

function extractFile(text: string): string | undefined {
  const fromField = text.match(/file="((?:[^"\\]|\\.)*)"/)
  if (fromField) return unescapeQuoted(fromField[1])

  const summaryDir = text.match(/couldn't open SUMMARY\.md in "([^"]+)" directory/i)
  if (summaryDir) return joinWindowsPath(summaryDir[1], 'SUMMARY.md')

  const unableToRead = text.match(/unable to read "[^"]*"\s+\(([^)]+)\)/i)
  if (unableToRead) return stripQuotes(unableToRead[1])

  const readChapter = text.match(/failed to read chapter\s+[`"']?([^`"'\n]+)[`"']?/i)
  if (readChapter) return readChapter[1].trim()

  const linkedPath = text.match(/could not read file for link[^(]*\(([^)]+)\)/i)
  if (linkedPath) return stripQuotes(linkedPath[1])

  const quotedPath = text.match(/"((?:[A-Za-z]:)[^"]+)"/)
  if (quotedPath) return quotedPath[1]

  const backtickedPath = text.match(/`([^`\n]*[\\/][^`\n]*)`/)
  if (backtickedPath) return stripQuotes(backtickedPath[1])

  const fileLike = text.match(/(?:^|\s)([^\s`"']+\.(?:md|toml|rs|txt|html|json))(?:\s|$|[:,)])/i)
  if (fileLike) return fileLike[1]

  return undefined
}

function extractLine(text: string): number | undefined {
  const comma = text.match(/\bline\s+(\d+)\s*,\s*column\s+(\d+)/i)
  if (comma) return Number(comma[1])
  const plain = text.match(/\bline\s+(\d+)\s+column\s+(\d+)/i)
  if (plain) return Number(plain[1])
  const only = text.match(/\bline\s+(\d+)\b/i)
  return only ? Number(only[1]) : undefined
}

function extractColumn(text: string): number | undefined {
  const match = text.match(/\bline\s+\d+\s*,?\s*column\s+(\d+)/i)
  return match ? Number(match[1]) : undefined
}

interface LevelMatch {
  level: RawLogRecord['level']
  target?: string
  message: string
}

function matchLevelLine(line: string): LevelMatch | undefined {
  const bracketed = line.match(LEVEL_LINE)
  if (bracketed) {
    return {
      level: bracketed[1] as LevelMatch['level'],
      target: bracketed[2]?.trim() || undefined,
      message: bracketed[3] ?? ''
    }
  }
  const plain = line.match(PLAIN_LEVEL_LINE)
  if (plain) {
    return {
      level: plain[1] as LevelMatch['level'],
      message: plain[2] ?? ''
    }
  }
  return undefined
}

function cleanMessage(message: string): string {
  return stripTabs(message)
    .replace(/^Error:\s*/i, '')
    .replace(/^Warning:\s*/i, '')
    .trim()
}

function stripTabs(value: string): string {
  return value.replace(/^\t+/, '').trim()
}

function stripQuotes(value: string): string {
  return value.trim().replace(/^["'`]|["'`]$/g, '')
}

function unescapeQuoted(value: string): string {
  return stripQuotes(value).replace(/\\"/g, '"').replace(/\\\\/g, '\\')
}

function joinWindowsPath(dir: string, file: string): string {
  return dir.endsWith('\\') || dir.endsWith('/') ? `${dir}${file}` : `${dir}\\${file}`
}

function splitLines(value: string): string[] {
  return value.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
}

/** true, если сборку нужно считать неуспешной. */
export function isBuildFailure(code: number, errors: readonly ParsedBuildError[]): boolean {
  return code !== 0 || errors.some((error) => error.severity === 'error')
}

/** Есть ли среди разобранных записей настоящие ошибки. */
export function hasErrorSeverity(errors: readonly ParsedBuildError[]): boolean {
  return errors.some((error) => error.severity === 'error')
}

/** Короткое описание ошибок для панели предпросмотра. */
export function formatBuildErrors(errors: readonly ParsedBuildError[], max = 3): string {
  const significant = errors.filter((error) => error.severity === 'error')
  const list = (significant.length > 0 ? significant : errors).slice(0, max)
  return list.map((error) => error.humanMessage).join('; ')
}

/** Человеческое объяснение кода возврата mdBook. */
export function describeExitCode(code: number): string {
  switch (code) {
    case MDBOOK_EXIT.ok:
      return 'успех'
    case MDBOOK_EXIT.serveCrash:
      return 'сбой запуска mdBook (например, занят порт)'
    case MDBOOK_EXIT.usage:
      return 'неверные аргументы командной строки'
    case MDBOOK_EXIT.failure:
      return 'ошибка сборки книги'
    default:
      return `неизвестный код ${code}`
  }
}
