// Публичный API ядра Markdown для редактора.
//
// Типовой сценарий:
//   const parsed = parsePage(source)                 // никогда не бросает
//   const changed = new Map([[block.id, newMarkdown]])
//   const output = assemblePage(parsed, [...])       // с учётом вставок/удалений
//   const check = verifyPage(parsed, output, [...])
//   if (!check.ok) { /* не писать файл, показать check.reason */ }

export { parsePage } from './parse'
export { assemblePage, serializeBlockNode } from './serialize'
export { verifyPage } from './verify'
export { getBlockText, isImageOnlyBlock } from './text'
export { createEmptyHint } from './types'
export { BOM_CHAR, detectEol, normalizeEol, splitBom } from './text'

export type {
  BlockHint,
  BlockSupport,
  BulletChar,
  Eol,
  FenceChar,
  MdBlock,
  MdNode,
  MdPosition,
  MdPositionPoint,
  PageEntry,
  ParsedPage,
  ParsePageOptions,
  TableAlign,
  ThematicChar,
} from './types'
export type { VerifyResult } from './verify'
