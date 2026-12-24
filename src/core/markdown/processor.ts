// Один общий remark-процессор на модуль: разбор commonmark + GFM.
// remark-math в зависимостях проекта нет, поэтому display math распознаётся
// эвристикой в parse.ts и сохраняется как raw-блок.

import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import type { Options } from 'mdast-util-to-markdown'

const processor = unified().use(remarkParse).use(remarkGfm)
// freeze нужен, чтобы remark-gfm выставил data('toMarkdownExtensions') до
// первого вызова сериализатора.
processor.freeze()

export function parseMarkdown(body: string) {
  return processor.parse(body)
}

/** Расширения mdast-util-to-markdown от remark-gfm (таблицы, сноски и т.п.). */
export function toMarkdownExtensions(): Options['extensions'] {
  const data = processor.data() as unknown as Record<string, unknown>
  return (data.toMarkdownExtensions ?? []) as Options['extensions']
}
