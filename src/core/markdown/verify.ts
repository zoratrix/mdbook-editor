// Проверка перед записью: разбираем результат заново и убеждаемся, что
// нетронутые блоки/разделители сохранились, BOM и хвост файла на месте,
// а изменённые блоки дают ожидаемую семантику.
//
// Два режима:
//  - verifyPage(parsed, output) — замена блоков без изменения их числа
//    (обычная правка в визуальном редакторе);
//  - verifyPage(parsed, output, ordered) — вставка/удаление/перестановка
//    (ordered — тот же список, что передан в assemblePage).

import { parsePage } from './parse'
import { planPage } from './serialize'
import { BOM_CHAR, sameSemantics } from './text'
import type { MdNode, PageEntry, ParsedPage } from './types'

export interface VerifyResult {
  ok: boolean
  reason?: string
}

function fail(reason: string): VerifyResult {
  return { ok: false, reason }
}

/** Один блок, разобранный отдельно, имеет ту же семантику, что и в файле. */
function checkStandaloneSemantics(markdown: string, actual: MdNode): string | undefined {
  const standalone = parsePage(markdown)
  if (standalone.blocks.length !== 1) {
    return `markdown разбирается в ${standalone.blocks.length} блок(ов), а не в 1`
  }
  if (!sameSemantics(standalone.blocks[0].node, actual)) {
    return 'семантика после повторного разбора отличается'
  }
  return undefined
}

/** Режим замены: число блоков не изменилось. */
function verifyReplacement(parsed: ParsedPage, output: string): VerifyResult {
  if (output === parsed.text) return { ok: true }

  const reparsed = parsePage(output)
  if (reparsed.blocks.length !== parsed.blocks.length) {
    return fail(
      `изменилось число блоков: было ${parsed.blocks.length}, стало ${reparsed.blocks.length}` +
        ' (для вставки/удаления передайте ordered)'
    )
  }

  for (let index = 0; index < parsed.blocks.length; index++) {
    const original = parsed.blocks[index]
    const actual = reparsed.blocks[index]
    if (!actual) return fail(`блок ${original.id} пропал после повторного разбора`)
    if (actual.gapBefore !== original.gapBefore) {
      return fail(`разделитель перед блоком ${original.id} (${actual.kind}) изменился`)
    }
    if (actual.raw === original.raw) continue
    const problem = checkStandaloneSemantics(actual.raw, actual.node)
    if (problem) return fail(`блок ${original.id} (${actual.kind}): ${problem}`)
  }

  if (reparsed.tail !== parsed.tail) {
    return fail('хвост файла изменился (финальный перевод строки или пустые строки в конце)')
  }
  return { ok: true }
}

/**
 * @param parsed  разбор исходной страницы (до правок)
 * @param output  результат assemblePage
 * @param ordered порядок/правки, переданные в assemblePage. Без него
 *                проверяется замена блоков без изменения их числа.
 */
export function verifyPage(
  parsed: ParsedPage,
  output: string,
  ordered?: PageEntry[]
): VerifyResult {
  if (output.startsWith(BOM_CHAR) !== parsed.bom) {
    return fail('BOM не совпадает с исходным файлом')
  }
  if (ordered === undefined) return verifyReplacement(parsed, output)

  let plan
  try {
    plan = planPage(parsed, ordered)
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error))
  }

  if (output === parsed.text) return { ok: true }

  const reparsed = parsePage(output)
  if (reparsed.blocks.length !== plan.items.length) {
    return fail(
      `изменилось число блоков: было ${plan.items.length}, стало ${reparsed.blocks.length}`
    )
  }

  for (let index = 0; index < plan.items.length; index++) {
    const item = plan.items[index]
    const actual = reparsed.blocks[index]
    if (!actual) return fail(`блок ${item.id} пропал после повторного разбора`)

    if (actual.gapBefore !== item.gap) {
      return fail(`разделитель перед блоком ${item.id} (${actual.kind}) изменился`)
    }
    if (actual.raw !== item.markdown) {
      return fail(`байты блока ${item.id} (${actual.kind}) не совпадают с ожидаемыми`)
    }

    if (item.changed || !item.block) {
      const problem = checkStandaloneSemantics(item.markdown, actual.node)
      if (problem) return fail(`блок ${item.id} (${actual.kind}): ${problem}`)
    }
  }

  if (reparsed.tail !== plan.tail) {
    return fail('хвост файла изменился (финальный перевод строки или пустые строки в конце)')
  }

  return { ok: true }
}
