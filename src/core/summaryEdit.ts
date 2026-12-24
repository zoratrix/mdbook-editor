// Локальное редактирование SUMMARY.md с сохранением исходного форматирования.
//
// Принцип тот же, что в markdown-ядре: разбираем текст, меняем только те строки,
// которые действительно затронуты операцией, остальные строки (включая пустые,
// комментарии, отступы, `<...>` и окончания строк) остаются как есть.
//
// Модуль не работает с файловой системой — только чистые преобразования текста.

import type { TreeNode } from '../shared/types'
import { normalizeRelPath, toPosix } from './paths'
import { parseSummary } from './summary'

export interface SummaryEditResult {
  text: string
  warnings: string[]
}

export interface ChapterEntryOptions {
  title: string
  /** Путь относительно src/. Для черновика не нужен. */
  path?: string
  kind?: 'chapter' | 'draft'
  /** Родительская глава (в конец её ветки). */
  parentRelPath?: string | null
  /** Вставить после конкретной главы. */
  afterRelPath?: string
}

export interface ChapterChange {
  title?: string
  path?: string
}

export interface MoveChapterTarget {
  parentRelPath?: string | null
  index?: number
  direction?: 'up' | 'down'
}

export interface InsertOptions {
  afterRelPath?: string
  parentRelPath?: string | null
}

interface DocLine {
  text: string
  ending: string
}

interface NodeRef {
  node: TreeNode
  depth: number
  /** 0-based индексы строк в документе. */
  start: number
  end: number
  parent: NodeRef | null
  path?: string
}

interface SummaryModel {
  doc: DocLine[]
  bom: boolean
  eol: string
  /** Отступ одного уровня вложенности (2 или 4 пробела), определён по тексту. */
  unit: number
  tree: TreeNode[]
  refs: NodeRef[]
  byLine: Map<number, NodeRef>
  byPath: Map<string, NodeRef>
}

const PAGE_LINE_RE = /^(\s*)(?:([-*])|(\d+\.))\s+\[([^\]]*)\]\(([^)]*)\)\s*$/
const PREFIX_LINE_RE = /^(\s*)\[([^\]]*)\]\(([^)]+)\)\s*$/
const TARGET_IN_LINE_RE = /(\]\(\s*)(<[^>]*>|[^)]*)(\s*\))/
const FORBIDDEN_PATH_CHARS = /[<>:"|?*\u0000-\u001f]/

// ─── Разбор документа ────────────────────────────────────────────────────────

function splitDoc(text: string): DocLine[] {
  const lines: DocLine[] = []
  const re = /\r\n|\n/g
  let last = 0
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    lines.push({ text: text.slice(last, match.index), ending: match[0] })
    last = re.lastIndex
  }
  lines.push({ text: text.slice(last), ending: '' })
  return lines
}

function joinDoc(lines: DocLine[]): string {
  let result = ''
  for (const line of lines) result += line.text + line.ending
  return result
}

function buildModel(text: string): SummaryModel {
  const bom = text.startsWith('\uFEFF')
  const body = bom ? text.slice(1) : text
  const doc = splitDoc(body)
  const parsed = parseSummary(body)
  const refs: NodeRef[] = []
  const byLine = new Map<number, NodeRef>()
  const byPath = new Map<string, NodeRef>()

  const build = (nodes: TreeNode[], parent: NodeRef | null): NodeRef[] => {
    const list: NodeRef[] = []
    for (const node of nodes) {
      const start = node.line
      if (start === undefined || start < 0 || start >= doc.length) continue
      const ref: NodeRef = {
        node,
        depth: node.level,
        start,
        end: start,
        parent,
        path: node.path ? toPosix(node.path) : undefined
      }
      refs.push(ref)
      byLine.set(start, ref)
      list.push(ref)
      const children = build(node.children, ref)
      ref.end = Math.max(start, ...children.map((child) => child.end))
      list.push(...children)
    }
    return list
  }
  build(parsed.tree, null)

  for (const ref of refs) {
    if (ref.path && !byPath.has(ref.path)) byPath.set(ref.path, ref)
  }

  return {
    doc,
    bom,
    eol: parsed.eol === 'crlf' ? '\r\n' : '\n',
    unit: detectIndentUnit(doc, refs),
    tree: parsed.tree,
    refs,
    byLine,
    byPath
  }
}

function detectIndentUnit(doc: DocLine[], refs: NodeRef[]): number {
  const diffs = new Map<number, number>()
  for (const ref of refs) {
    if (!ref.parent) continue
    if (!isPageLike(ref.node) || !isPageLike(ref.parent.node)) continue
    const childIndent = indentWidth(doc[ref.start]?.text ?? '')
    const parentIndent = indentWidth(doc[ref.parent.start]?.text ?? '')
    const diff = childIndent - parentIndent
    if (diff > 0) diffs.set(diff, (diffs.get(diff) ?? 0) + 1)
  }
  if (diffs.size === 0) return 2
  let best = 2
  let bestCount = -1
  for (const [value, count] of diffs) {
    if (count > bestCount) {
      best = value
      bestCount = count
    }
  }
  return best
}

function indentWidth(text: string): number {
  const match = text.match(/^[ \t]*/)
  return (match?.[0] ?? '').replace(/\t/g, '  ').length
}

function indentOf(text: string): string {
  return text.match(/^[ \t]*/)?.[0] ?? ''
}

function shiftIndent(text: string, deltaLevels: number, unit: number): string {
  if (!text.trim()) return text
  const current = indentOf(text)
  const width = Math.max(0, indentWidth(text) + deltaLevels * unit)
  return ' '.repeat(width) + text.slice(current.length)
}

function isPageLike(node: TreeNode): boolean {
  return node.kind === 'chapter' || node.kind === 'draft'
}

function isChapterPath(node: TreeNode): boolean {
  return node.kind === 'chapter' || node.kind === 'prefix' || node.kind === 'suffix'
}

// ─── Валидация ───────────────────────────────────────────────────────────────

/** Проверяет и нормализует путь страницы относительно src/. */
export function validatePageRelPath(value: string): string {
  const raw = String(value ?? '').trim()
  if (!raw) throw new Error('Путь страницы не может быть пустым.')
  if (/[\r\n]/.test(raw)) throw new Error('Путь страницы не должен содержать переводы строк.')
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    throw new Error('Внешние ссылки в SUMMARY.md недопустимы — укажите путь внутри книги.')
  }
  if (/^(?:\/|\\|[a-z]:)/i.test(raw)) {
    throw new Error('Путь страницы должен быть относительным (внутри src/).')
  }
  const slashPath = raw.replace(/\\/g, '/')
  if (slashPath.split('/').some((segment) => segment === '..')) {
    throw new Error('Путь страницы не может содержать «..» (выход за пределы src/).')
  }
  let normalized: string
  try {
    normalized = normalizeRelPath(slashPath)
  } catch {
    throw new Error('Путь страницы не может выходить за пределы src/.')
  }
  if (!normalized) throw new Error('Путь страницы не может быть пустым.')
  if (FORBIDDEN_PATH_CHARS.test(normalized)) {
    throw new Error('Путь содержит недопустимые для Windows символы: < > : " | ? *')
  }
  if (!/\.md$/i.test(normalized)) {
    throw new Error('Путь страницы должен оканчиваться на .md')
  }
  return normalized
}

/** Проверяет отображаемое название главы. */
export function validateChapterTitle(value: string): string {
  const title = String(value ?? '').trim()
  if (!title) throw new Error('Название главы не может быть пустым.')
  if (/[\r\n]/.test(title)) throw new Error('Название главы не должно содержать переводы строк.')
  if (title.includes('[') || title.includes(']')) {
    throw new Error('Название главы не может содержать квадратные скобки [ ].')
  }
  if (title.length > 200) throw new Error('Название главы слишком длинное (больше 200 символов).')
  return title
}

function pagePaths(model: SummaryModel): Map<string, NodeRef> {
  return model.byPath
}

function assertUniquePath(model: SummaryModel, path: string, ignored?: NodeRef): void {
  const existing = pagePaths(model).get(path)
  if (existing && existing !== ignored) {
    throw new Error(`Страница с таким путём уже есть в SUMMARY.md: ${path}`)
  }
}

// ─── Поиск/форматирование строк ──────────────────────────────────────────────

interface TargetStyle {
  prefix: string
  angle: boolean
}

function targetStyleOf(line: string): TargetStyle {
  const match = TARGET_IN_LINE_RE.exec(line)
  const raw = (match?.[2] ?? '').trim()
  const angle = raw.startsWith('<') && raw.endsWith('>')
  const inner = angle ? raw.slice(1, -1).trim() : raw
  return { prefix: inner.startsWith('./') ? './' : '', angle }
}

function formatLinkTarget(path: string, style: TargetStyle): string {
  const target = `${style.prefix}${path}`
  const needsAngle = style.angle || /[\s()<>]/.test(target)
  return needsAngle ? `<${target}>` : target
}

function replaceLinkTitle(line: string, title: string): string {
  const open = line.indexOf('[')
  const close = line.indexOf(']', open + 1)
  if (open < 0 || close < 0) throw new Error('Не удалось найти название главы в строке SUMMARY.md.')
  return `${line.slice(0, open + 1)}${title}${line.slice(close)}`
}

function replaceLinkTarget(line: string, path: string): string {
  const style = targetStyleOf(line)
  return line.replace(TARGET_IN_LINE_RE, (_all, before: string, _target: string, after: string) => {
    return `${before}${formatLinkTarget(path, style)}${after}`
  })
}

function findRef(model: SummaryModel, relPath: string): NodeRef {
  const normalized = validatePageRelPath(relPath)
  const ref = model.byPath.get(normalized)
  if (!ref) throw new Error(`Страница не найдена в SUMMARY.md: ${relPath}`)
  return ref
}

function lineIsPage(line: string): boolean {
  return PAGE_LINE_RE.test(line) || PREFIX_LINE_RE.test(line)
}

function firstTopLevelStyle(model: SummaryModel): TargetStyle {
  for (const ref of model.refs) {
    if (ref.parent || !isChapterPath(ref.node)) continue
    const line = model.doc[ref.start]?.text ?? ''
    if (lineIsPage(line)) return targetStyleOf(line)
  }
  return { prefix: '', angle: false }
}

function topLevelIndent(model: SummaryModel): string {
  for (const ref of model.refs) {
    if (ref.parent || ref.node.kind !== 'chapter') continue
    const line = model.doc[ref.start]?.text
    if (line) return indentOf(line)
  }
  return ''
}

/** Строка, после которой вставляется новая глава верхнего уровня (перед суффиксом или в конец). */
function topLevelInsertionIndex(model: SummaryModel): number {
  for (const ref of model.refs) {
    if (!ref.parent && ref.node.kind === 'suffix') return ref.start
  }
  const last = model.doc[model.doc.length - 1]
  if (model.doc.length > 1 && last && last.text === '' && last.ending === '') {
    return model.doc.length - 1
  }
  return model.doc.length
}

function insertDocLine(model: SummaryModel, index: number, text: string): void {
  const safeIndex = Math.max(0, Math.min(index, model.doc.length))
  const doc = model.doc
  if (safeIndex >= doc.length) {
    const last = doc[doc.length - 1]
    if (last && last.ending === '' && last.text !== '') last.ending = model.eol
    doc.push({ text, ending: model.eol })
    return
  }
  doc.splice(safeIndex, 0, { text, ending: model.eol })
}

function finish(model: SummaryModel, warnings: string[] = []): SummaryEditResult {
  return {
    text: `${model.bom ? '\uFEFF' : ''}${joinDoc(model.doc)}`,
    warnings
  }
}

function countPageLike(node: TreeNode): number {
  let count = isPageLike(node) ? 1 : 0
  for (const child of node.children) count += countPageLike(child)
  return count
}

function isDescendant(candidate: NodeRef, ancestor: NodeRef): boolean {
  let current: NodeRef | null = candidate
  while (current) {
    if (current === ancestor) return true
    current = current.parent
  }
  return false
}

// ─── Публичные операции ──────────────────────────────────────────────────────

/** Вставляет главу или черновик в нужное место SUMMARY.md. */
export function insertChapterEntry(text: string, options: ChapterEntryOptions): SummaryEditResult {
  const model = buildModel(text)
  const title = validateChapterTitle(options.title)
  const kind = options.kind ?? (options.path ? 'chapter' : 'draft')
  if (options.kind === 'draft' && options.path) {
    throw new Error('У черновика не может быть пути к файлу.')
  }
  let path: string | undefined
  if (kind === 'chapter') {
    if (!options.path) throw new Error('Для главы нужно указать путь к файлу.')
    path = validatePageRelPath(options.path)
    assertUniquePath(model, path)
  }

  let afterRef: NodeRef | null = null
  let depth = 0
  if (options.afterRelPath) {
    afterRef = findRef(model, options.afterRelPath)
    depth = afterRef.depth
  } else if (options.parentRelPath) {
    afterRef = findRef(model, options.parentRelPath)
    depth = afterRef.depth + 1
  }

  let insertIndex: number
  let indent: string
  let style: TargetStyle
  if (afterRef) {
    insertIndex = afterRef.end + 1
    const anchorLine = model.doc[afterRef.start]?.text ?? ''
    indent = indentOf(anchorLine)
    style = targetStyleOf(anchorLine)
    if (options.parentRelPath && !options.afterRelPath) {
      indent += ' '.repeat(model.unit)
    }
  } else {
    insertIndex = topLevelInsertionIndex(model)
    indent = topLevelIndent(model)
    style = firstTopLevelStyle(model)
  }

  const lineText =
    kind === 'draft'
      ? `${indent}- [${title}]()`
      : `${indent}- [${title}](${formatLinkTarget(path!, style)})`
  insertDocLine(model, insertIndex, lineText)
  return finish(model)
}

/** Меняет название и/или путь главы; остальные строки не трогает. */
export function updateChapterEntry(
  text: string,
  relPath: string,
  change: ChapterChange
): SummaryEditResult {
  const model = buildModel(text)
  const ref = findRef(model, relPath)
  const line = model.doc[ref.start]?.text ?? ''
  let nextLine = line

  if (change.title !== undefined) {
    nextLine = replaceLinkTitle(nextLine, validateChapterTitle(change.title))
  }
  if (change.path !== undefined) {
    const nextPath = validatePageRelPath(change.path)
    assertUniquePath(model, nextPath, ref)
    nextLine = replaceLinkTarget(nextLine, nextPath)
  }
  if (nextLine === line) return finish(model)
  model.doc[ref.start]!.text = nextLine
  return finish(model)
}

/** Переименовывает главу (только название в SUMMARY.md). */
export function renameChapterEntry(
  text: string,
  relPath: string,
  newTitle: string
): SummaryEditResult {
  return updateChapterEntry(text, relPath, { title: newTitle })
}

/** Меняет путь файла главы в SUMMARY.md (только строку этой главы). */
export function updateChapterPath(
  text: string,
  relPath: string,
  newPath: string
): SummaryEditResult {
  return updateChapterEntry(text, relPath, { path: newPath })
}

/** Убирает запись из SUMMARY.md; подглавы поднимаются на уровень выше. */
export function removeChapterEntry(text: string, relPath: string): SummaryEditResult {
  const model = buildModel(text)
  const ref = findRef(model, relPath)
  const warnings: string[] = []
  const children = ref.node.children.filter((child) => child.line !== undefined)
  if (children.length > 0) {
    const promoted = countPageLike(ref.node) - (isPageLike(ref.node) ? 1 : 0)
    for (let index = ref.start + 1; index <= ref.end; index++) {
      const line = model.doc[index]
      if (line) line.text = shiftIndent(line.text, -1, model.unit)
    }
    warnings.push(
      `Подглавы (${promoted}) перенесены на уровень выше, чтобы не потерять страницы.`
    )
  }
  model.doc.splice(ref.start, 1)
  return finish(model, warnings)
}

/** Перемещает главу: сдвиг up/down среди соседей или в нового родителя. */
export function moveChapterEntry(
  text: string,
  relPath: string,
  target: MoveChapterTarget
): SummaryEditResult {
  if (target.direction) return moveByDirection(text, relPath, target.direction)
  return moveToParent(text, relPath, target)
}

function moveByDirection(
  text: string,
  relPath: string,
  direction: 'up' | 'down'
): SummaryEditResult {
  const model = buildModel(text)
  const ref = findRef(model, relPath)
  const container = ref.parent ? ref.parent.node.children : model.tree
  const siblings = container
    .map((node) => (node.line !== undefined ? model.byLine.get(node.line) : undefined))
    .filter((item): item is NodeRef => Boolean(item))
  const index = siblings.indexOf(ref)
  const neighbor = siblings[index + (direction === 'up' ? -1 : 1)]
  if (!neighbor) {
    throw new Error(
      direction === 'up' ? 'Страница уже первая среди соседей.' : 'Страница уже последняя среди соседей.'
    )
  }
  if (!isPageLike(ref.node) || !isPageLike(neighbor.node)) {
    throw new Error(
      direction === 'up'
        ? 'Страница уже первая в этом разделе — выше только заголовок или разделитель.'
        : 'Страница уже последняя в этом разделе — ниже только заголовок или разделитель.'
    )
  }

  const currentBlock = model.doc.slice(ref.start, ref.end + 1)
  if (ref.start < neighbor.start) {
    // down: удаляем текущую, вставляем после соседа (он сдвинулся влево)
    model.doc.splice(ref.start, currentBlock.length)
    const neighborEnd = neighbor.end - currentBlock.length
    model.doc.splice(neighborEnd + 1, 0, ...currentBlock)
  } else {
    // up: удаляем текущую, вставляем перед соседом
    model.doc.splice(ref.start, currentBlock.length)
    model.doc.splice(neighbor.start, 0, ...currentBlock)
  }
  return finish(model)
}

function moveToParent(text: string, relPath: string, target: MoveChapterTarget): SummaryEditResult {
  const model = buildModel(text)
  const ref = findRef(model, relPath)
  const parent = target.parentRelPath ? findRef(model, target.parentRelPath) : null
  if (parent && (parent === ref || isDescendant(parent, ref))) {
    throw new Error('Нельзя вложить главу в саму себя или в свою подглаву.')
  }

  const targetDepth = parent ? parent.depth + 1 : 0
  const block = model.doc.slice(ref.start, ref.end + 1).map((line) => ({
    ...line,
    text: shiftIndent(line.text, targetDepth - ref.depth, model.unit)
  }))

  let insertIndex: number
  if (parent) {
    const children = parent.node.children
      .map((node) => (node.line !== undefined ? model.byLine.get(node.line) : undefined))
      .filter((item): item is NodeRef => Boolean(item))
    const index = target.index
    if (index !== undefined && index >= 0 && index < children.length) {
      insertIndex = children[index]!.start
    } else {
      insertIndex = parent.end + 1
    }
  } else {
    const topLevel = model.tree
      .map((node) => (node.line !== undefined ? model.byLine.get(node.line) : undefined))
      .filter((item): item is NodeRef => Boolean(item))
    const index = target.index
    if (index !== undefined && index >= 0 && index < topLevel.length) {
      insertIndex = topLevel[index]!.start
    } else {
      insertIndex = topLevelInsertionIndex(model)
    }
  }

  if (insertIndex > ref.start) insertIndex -= block.length
  if (insertIndex >= ref.start && insertIndex <= ref.end) {
    throw new Error('Не удалось определить место вставки для перемещения.')
  }

  model.doc.splice(ref.start, block.length)
  model.doc.splice(insertIndex, 0, ...block)

  const result = finish(model)
  const reparsed = parseSummary(result.text.replace(/^\uFEFF/, ''))
  const before = parseSummary(text.replace(/^\uFEFF/, ''))
  if (reparsed.pages.length !== before.pages.length) {
    throw new Error('Не удалось корректно переместить страницу: структура SUMMARY.md нарушилась.')
  }
  return result
}

/** Вставляет заголовок части (# ...). */
export function insertPartTitle(
  text: string,
  title: string,
  options: InsertOptions = {}
): SummaryEditResult {
  const model = buildModel(text)
  const clean = validateChapterTitle(title)
  const line = `# ${clean}`
  let index = topLevelInsertionIndex(model)
  if (options.afterRelPath) index = findRef(model, options.afterRelPath).end + 1
  else if (options.parentRelPath) index = findRef(model, options.parentRelPath).end + 1
  insertDocLine(model, index, line)
  return finish(model)
}

/** Вставляет разделитель `---`. */
export function insertSeparator(text: string, options: InsertOptions = {}): SummaryEditResult {
  const model = buildModel(text)
  let index = topLevelInsertionIndex(model)
  if (options.afterRelPath) index = findRef(model, options.afterRelPath).end + 1
  else if (options.parentRelPath) index = findRef(model, options.parentRelPath).end + 1
  insertDocLine(model, index, '---')
  return finish(model)
}
