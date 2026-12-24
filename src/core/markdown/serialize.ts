// Сериализация: канонический Markdown одного блока и сборка страницы.

import { toMarkdown } from 'mdast-util-to-markdown'
import type { Nodes } from 'mdast'
import type { Options } from 'mdast-util-to-markdown'
import { toMarkdownExtensions } from './processor'
import { BOM_CHAR, normalizeEol } from './text'
import type { BlockHint, Eol, MdBlock, MdNode, PageEntry, ParsedPage } from './types'

function hintToOptions(node: MdNode, hint: BlockHint): Options {
  const options: Options = {}
  if (hint.bullet) options.bullet = hint.bullet
  if (hint.orderedDelimiter) options.bulletOrdered = hint.orderedDelimiter
  if (hint.fenceChar) {
    options.fence = hint.fenceChar
    options.fences = true
  } else if (hint.indentedCode) {
    // Indented code: сохраняем indented-стиль. Новый блок кода без подсказки
    // сериализуется как fence (поведение mdast-util-to-markdown по умолчанию).
    options.fences = false
  }
  if (hint.thematic) {
    options.rule = hint.thematic
    if (hint.thematicLength && hint.thematicLength >= 3) {
      options.ruleRepetition = hint.thematicLength
    }
  }
  if (hint.setext) options.setext = true
  return options
}

/**
 * Канонический Markdown одного блока (без завершающего перевода строки).
 * Стилевые подсказки применяются, чтобы не менять маркеры/fence без нужды.
 */
export function serializeBlockNode(node: MdNode, hint: BlockHint, eol: Eol): string {
  const markdown = toMarkdown(node as unknown as Nodes, {
    extensions: toMarkdownExtensions(),
    ...hintToOptions(node, hint),
  })
  return normalizeEol(markdown.replace(/\r?\n$/, ''), eol)
}

export interface PagePlanItem {
  id: string
  /** Итоговый Markdown блока (raw для неизменённых, иначе заданный). */
  markdown: string
  /** Разделитель перед блоком в собираемом файле. */
  gap: string
  /** Исходный блок; undefined — вставленный редактором. */
  block?: MdBlock
  changed: boolean
}

export interface PagePlan {
  bom: boolean
  items: PagePlanItem[]
  tail: string
}

/**
 * Вычислить план сборки: порядок блоков, их markdown и разделители.
 * Правила разделителей:
 *  - существующий блок после существующего — его исходный gapBefore;
 *  - первый в документе — исходный gapBefore (для вставленного — пусто);
 *  - всё, что идёт после вставленного блока, отделяется "\n\n".
 */
export function planPage(parsed: ParsedPage, ordered?: PageEntry[]): PagePlan {
  const entries: PageEntry[] = ordered ?? parsed.blocks.map((block) => ({ id: block.id }))
  const byId = new Map(parsed.blocks.map((block) => [block.id, block] as const))
  const items: PagePlanItem[] = []
  let emitted = false
  let previousWasNew = false

  for (const entry of entries) {
    const block = byId.get(entry.id)
    if (!block && entry.markdown === undefined) {
      throw new Error(`Неизвестный блок ${entry.id}: для нового блока обязателен markdown`)
    }
    let gap: string
    if (!emitted) {
      gap = block ? block.gapBefore : ''
    } else if (block && !previousWasNew && block.gapBefore.length > 0 && block.gapBefore.endsWith('\n')) {
      // Исходный разделитель подходит, только если это настоящий перевод
      // строки. У первого блока файла gapBefore пустой; если при
      // перестановке он оказался в середине, нужен обычный разделитель.
      gap = block.gapBefore
    } else {
      gap = '\n\n'
    }

    items.push({
      id: entry.id,
      markdown: entry.markdown ?? block!.raw,
      gap,
      block,
      changed: entry.markdown !== undefined,
    })
    emitted = true
    previousWasNew = !block
  }

  return { bom: parsed.bom, items, tail: parsed.tail }
}

/**
 * Собрать страницу из исходного разбора и нового порядка блоков.
 * Неизменённые блоки берутся raw байт-в-байт; BOM, разделители и хвост
 * (включая финальный перевод строки) сохраняются.
 */
export function assemblePage(parsed: ParsedPage, ordered?: PageEntry[]): string {
  const plan = planPage(parsed, ordered)
  let output = plan.bom ? BOM_CHAR : ''
  for (const item of plan.items) output += item.gap + item.markdown
  return output + plan.tail
}
