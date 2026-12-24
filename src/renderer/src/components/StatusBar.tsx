// Нижняя строка состояния: путь страницы, объём текста, версия mdBook.
import { BookMarked, FileText } from 'lucide-react'
import type { BookData, MdBookInfo, PageData } from '@shared/types'
import type { EditorMode } from '../lib/types'
import { formatCount } from '../lib/utils'

export interface StatusBarProps {
  book: BookData | null
  page: PageData | null
  mode: EditorMode
  words: number
  chars: number
  mdbook: MdBookInfo | null
}

const MODE_LABELS: Record<EditorMode, string> = {
  visual: 'Визуальный редактор',
  source: 'Исходный Markdown',
  preview: 'Предпросмотр'
}

function MdbookStatus({ info }: { info: MdBookInfo | null }) {
  if (!info) return null
  if (!info.found) {
    return (
      <span className="statusbar__mdbook statusbar__mdbook--missing" title={info.error ?? undefined}>
        mdBook не найден
      </span>
    )
  }
  return (
    <span className="statusbar__mdbook" title={info.path ?? undefined}>
      <BookMarked size={13} />
      mdBook {info.version ?? ''}
      {info.bundled ? ' (встроенный)' : ''}
    </span>
  )
}

export function StatusBar({ book, page, mode, words, chars, mdbook }: StatusBarProps) {
  return (
    <footer className="statusbar">
      <div className="statusbar__left">
        <span className="statusbar__book" title={book?.config.root}>
          {book?.config.title ?? 'Книга не открыта'}
        </span>
        {page ? (
          <>
            <span className="statusbar__sep" aria-hidden="true">
              ·
            </span>
            <FileText size={13} />
            <span className="statusbar__path" title={page.relPath}>
              {page.relPath}
            </span>
          </>
        ) : null}
      </div>
      <div className="statusbar__center">
        {page ? (
          <>
            <span>{formatCount(words)} слов</span>
            <span className="statusbar__sep" aria-hidden="true">
              ·
            </span>
            <span>{formatCount(chars)} символов</span>
          </>
        ) : null}
      </div>
      <div className="statusbar__right">
        <span className="statusbar__mode">{MODE_LABELS[mode]}</span>
        <span className="statusbar__sep" aria-hidden="true">
          ·
        </span>
        {book ? <MdbookStatus info={mdbook} /> : <span className="statusbar__mdbook">mdBook</span>}
      </div>
    </footer>
  )
}
