// Нижняя строка состояния: путь страницы, объём текста, версия mdBook.
import { BookMarked, FileText } from 'lucide-react'
import type { BookData, MdBookInfo, MdbookVersionPreference, PageData } from '@shared/types'
import type { EditorMode } from '../lib/types'
import { formatCount } from '../lib/utils'

export interface StatusBarProps {
  book: BookData | null
  page: PageData | null
  mode: EditorMode
  words: number
  chars: number
  mdbook: MdBookInfo | null
  /** Предпочтение пользователя: auto или конкретная версия mdBook. */
  mdbookPreference?: MdbookVersionPreference
  onMdbookVersionChange?: (preference: MdbookVersionPreference) => void
}

const MODE_LABELS: Record<EditorMode, string> = {
  visual: 'Визуальный редактор',
  source: 'Исходный Markdown',
  preview: 'Предпросмотр'
}

function MdbookStatus({
  info,
  preference,
  onVersionChange
}: {
  info: MdBookInfo | null
  preference: MdbookVersionPreference
  onVersionChange?: (preference: MdbookVersionPreference) => void
}) {
  const picker = onVersionChange ? (
    <select
      className="statusbar__mdbook-version"
      value={preference}
      onChange={(event) => onVersionChange(event.target.value as MdbookVersionPreference)}
      title="Версия mdBook: «авто» выбирает её по книге (0.4.40 для книг без темы, 0.5.4 для новой темы)"
      aria-label="Версия mdBook"
    >
      <option value="auto">авто</option>
      <option value="0.5.4">0.5.4</option>
      <option value="0.4.40">0.4.40</option>
    </select>
  ) : null

  if (!info) {
    return (
      <>
        <span className="statusbar__mdbook">mdBook</span>
        {picker}
      </>
    )
  }
  if (!info.found) {
    return (
      <>
        <span className="statusbar__mdbook statusbar__mdbook--missing" title={info.error ?? undefined}>
          mdBook не найден
        </span>
        {picker}
      </>
    )
  }
  return (
    <>
      <span className="statusbar__mdbook" title={info.path ?? undefined}>
        <BookMarked size={13} />
        mdBook {info.version ?? ''}
        {info.bundled ? ' (встроенный)' : ''}
      </span>
      {picker}
    </>
  )
}

export function StatusBar({
  book,
  page,
  mode,
  words,
  chars,
  mdbook,
  mdbookPreference = 'auto',
  onMdbookVersionChange
}: StatusBarProps) {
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
        {book ? (
          <MdbookStatus
            info={mdbook}
            preference={mdbookPreference}
            onVersionChange={onMdbookVersionChange}
          />
        ) : (
          <span className="statusbar__mdbook">mdBook</span>
        )}
      </div>
    </footer>
  )
}
