// Типы ядра Markdown: блоки страницы, подсказки стиля, результат разбора.

export type Eol = 'lf' | 'crlf'
export type BlockSupport = 'supported' | 'partial' | 'raw'
export type BulletChar = '-' | '*' | '+'
export type FenceChar = '`' | '~'
export type ThematicChar = '-' | '*' | '_'
export type TableAlign = 'left' | 'center' | 'right' | null

/** Позиция узла в исходном тексте (offset — в кодовых единицах UTF-16). */
export interface MdPositionPoint {
  line: number
  column: number
  offset: number
}

export interface MdPosition {
  start: MdPositionPoint
  end: MdPositionPoint
}

/**
 * Узел mdast. Поля намеренно минимальны: ядру нужны тип, дети, значения и
 * несколько известных свойств. Индексная сигнатура оставляет место для
 * расширений GFM и будущих плагинов, не превращая API в `any`.
 */
export interface MdNode {
  type: string
  position?: MdPosition
  children?: MdNode[]
  value?: string
  depth?: number
  ordered?: boolean
  start?: number | null
  spread?: boolean
  checked?: boolean | null
  align?: TableAlign[]
  lang?: string | null
  meta?: string | null
  url?: string
  title?: string | null
  alt?: string | null
  label?: string | null
  identifier?: string
  [key: string]: unknown
}

/** Стилевые подсказки, снятые с исходного raw-среза блока. */
export interface BlockHint {
  /** true — заголовок setext (подчёркивание), иначе atx (`#`). */
  setext?: boolean
  fenceChar?: FenceChar
  fenceLength?: number
  /** true — indented code (4 пробела), а не fence. */
  indentedCode?: boolean
  /** Info-строка code fence, например `rust,ignore`. */
  info?: string
  bullet?: BulletChar
  orderedDelimiter?: '.' | ')'
  thematic?: ThematicChar
  thematicLength?: number
  tableAlign?: TableAlign[]
}

/** Пустая подсказка (для новых блоков, созданных редактором). */
export function createEmptyHint(): BlockHint {
  return {}
}

export interface MdBlock {
  /** Стабильный идентификатор блока внутри страницы: `b0`, `b1`, … */
  id: string
  /**
   * Тип блока для UI: тип mdast для поддерживаемых (`paragraph`, `heading`,
   * `list`, `blockquote`, `code`, `thematicBreak`, `table`) и `raw` для
   * специальных/неизвестных блоков.
   */
  kind: string
  /** UI-подпись для raw-блоков: «HTML», «Директива mdBook», «Front matter»… */
  label?: string
  node: MdNode
  /** Точный срез исходника, без переводов строк между блоками. */
  raw: string
  /** Смещение начала raw в теле файла (без BOM). */
  start: number
  /** Смещение конца raw в теле файла (без BOM). */
  end: number
  /** Точный текст между предыдущим блоком и этим (пустые строки, отступы). */
  gapBefore: string
  support: BlockSupport
  supportReason?: string
  hint: BlockHint
}

export interface ParsedPage {
  /** Исходный текст целиком (включая BOM, если он был). */
  text: string
  /** true, если файл начинался с UTF-8 BOM. */
  bom: boolean
  eol: Eol
  blocks: MdBlock[]
  /** Точный хвост после последнего блока (финальные переводы строк и т.п.). */
  tail: string
}

/** Элемент порядка страницы для assemblePage / verifyPage. */
export interface PageEntry {
  /** id существующего блока или новый id (тогда обязателен markdown). */
  id: string
  /** Готовый Markdown блока без завершающего перевода строки. */
  markdown?: string
}

export interface ParsePageOptions {
  /**
   * Безопасный режим (по умолчанию включён): при любой ошибке разбора
   * вернуть страницу с одним raw-блоком, а не бросать исключение.
   * `safe: false` — пробросить ошибку (для тестов/диагностики).
   */
  safe?: boolean
}
