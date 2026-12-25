// Выбор версии mdBook для конкретной книги.
//
// В приложении лежат два официальных бинарника: 0.5.4 (новая тема, разметка
// mdBook 0.5) и 0.4.40 (книги, которые собирались прежней версией редактора).
// В режиме «auto» версия определяется по книге: новая разметка theme/index.hbs
// или поля конфигурации, появившиеся только в 0.5. Иначе остаётся 0.4.40 —
// так книги без темы собираются ровно как раньше.

import fs from 'node:fs'
import path from 'node:path'
import type { MdbookVersionPreference } from '../../shared/types'

export const MDBOOK_VERSION_050 = '0.5.4'
export const MDBOOK_VERSION_044 = '0.4.40'
export const MDBOOK_VERSIONS = [MDBOOK_VERSION_050, MDBOOK_VERSION_044] as const

export type ConcreteMdbookVersion = (typeof MDBOOK_VERSIONS)[number]

/** Явно выбранная версия или undefined для режима «auto». */
export function concreteMdbookVersion(
  preference: MdbookVersionPreference | string | undefined | null
): ConcreteMdbookVersion | undefined {
  return preference === MDBOOK_VERSION_050 || preference === MDBOOK_VERSION_044
    ? preference
    : undefined
}

export interface BookVersionSignals {
  /** Содержимое theme/index.hbs, если файл есть. */
  themeIndex?: string
  /** Содержимое book.toml. */
  bookToml?: string
}

/** Признаки новой разметки mdBook 0.5 в теме (id с префиксом mdbook-). */
const MDBOOK_05_THEME_RE =
  /\bmdbook-(?:content|sidebar|menu-bar|searchresults|searchbar|body-wrapper)\b/
/** Поля конфигурации, которых не было в 0.4.x (появлялись в 0.5.0). */
const MDBOOK_05_CONFIG_RE = /^\s*(?:sidebar-header-nav|definition-lists|admonitions)\s*=/m
/** Поля, удалённые в mdBook 0.5: книга точно рассчитана на 0.4.x. */
const MDBOOK_04_CONFIG_RE = /^\s*(?:curly-quotes|copy-fonts|google-analytics|multilingual)\s*=/m

/**
 * Определяет версию по содержимому книги (без обращения к диску — удобно для
 * тестов). По умолчанию 0.4.40: поведение для книг без темы не меняется.
 */
export function inferMdbookVersion(signals: BookVersionSignals): ConcreteMdbookVersion {
  const toml = signals.bookToml ?? ''
  if (MDBOOK_04_CONFIG_RE.test(toml)) return MDBOOK_VERSION_044
  if (MDBOOK_05_THEME_RE.test(signals.themeIndex ?? '')) return MDBOOK_VERSION_050
  if (MDBOOK_05_CONFIG_RE.test(toml)) return MDBOOK_VERSION_050
  return MDBOOK_VERSION_044
}

function readText(file: string): string | undefined {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
}

/** Версия, которую стоит попробовать для книги в первую очередь. */
export function preferredMdbookVersion(
  bookRoot: string,
  preference?: MdbookVersionPreference | string | null
): ConcreteMdbookVersion {
  const explicit = concreteMdbookVersion(preference)
  if (explicit) return explicit
  return inferMdbookVersion({
    themeIndex: readText(path.join(bookRoot, 'theme', 'index.hbs')),
    bookToml: readText(path.join(bookRoot, 'book.toml'))
  })
}
