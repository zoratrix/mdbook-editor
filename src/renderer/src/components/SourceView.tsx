// Режим исходного Markdown: CodeMirror 6 с номерами строк, подсветкой,
// историей отмены и переносом длинных строк. Полностью офлайн.
import { useEffect, useRef } from 'react'
import { EditorState } from '@codemirror/state'
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import {
  bracketMatching,
  defaultHighlightStyle,
  indentOnInput,
  syntaxHighlighting
} from '@codemirror/language'

export interface SourceViewProps {
  value: string
  onChange: (text: string) => void
  readOnly?: boolean
  className?: string
  autoFocus?: boolean
}

/**
 * CodeMirror-редактор Markdown. Держит один EditorView и синхронизирует
 * внешнее значение (value) с документом, не сбрасывая позицию курсора
 * при обычном наборе текста.
 */
export function SourceView({
  value,
  onChange,
  readOnly = false,
  className,
  autoFocus = false
}: SourceViewProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | null>(null)
  const onChangeRef = useRef(onChange)
  const valueRef = useRef(value)

  onChangeRef.current = onChange
  valueRef.current = value

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const view = new EditorView({
      state: EditorState.create({
        doc: valueRef.current,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          drawSelection(),
          history(),
          indentOnInput(),
          bracketMatching(),
          markdown(),
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          EditorView.lineWrapping,
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          placeholder('Markdown страницы…'),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return
            const text = update.state.doc.toString()
            valueRef.current = text
            onChangeRef.current(text)
          }),
          EditorView.contentAttributes.of({ spellcheck: 'false', 'aria-label': 'Исходный Markdown страницы' }),
          EditorView.theme({
            '&': { height: '100%' },
            '.cm-scroller': { overflow: 'auto' }
          })
        ]
      }),
      parent: host
    })

    viewRef.current = view
    if (autoFocus) requestAnimationFrame(() => view.focus())

    return () => {
      viewRef.current = null
      view.destroy()
    }
    // readOnly/autoFocus меняются редко: при их смене пересоздавать редактор можно.
  }, [readOnly, autoFocus])

  // Внешнее обновление значения (например, «Загрузить с диска»).
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const current = view.state.doc.toString()
    if (current === value) return
    // Заменяем только изменившийся фрагмент, а не весь документ: так курсор
    // не прыгает в начало при внешнем обновлении текста (например, после
    // автосохранения или перечитывания файла).
    let start = 0
    const minLength = Math.min(current.length, value.length)
    while (start < minLength && current.charCodeAt(start) === value.charCodeAt(start)) {
      start += 1
    }
    let endCurrent = current.length
    let endValue = value.length
    while (
      endCurrent > start &&
      endValue > start &&
      current.charCodeAt(endCurrent - 1) === value.charCodeAt(endValue - 1)
    ) {
      endCurrent -= 1
      endValue -= 1
    }
    view.dispatch({
      changes: { from: start, to: endCurrent, insert: value.slice(start, endValue) }
    })
  }, [value])

  return (
    <div
      ref={hostRef}
      className={className ? `source-view ${className}` : 'source-view'}
      aria-label="Редактор исходного Markdown"
    />
  )
}
