// Режим предпросмотра: iframe с сайтом, собранным настоящим mdBook.
import { ExternalLink, Eye, RefreshCw, Square } from 'lucide-react'
import type { PreviewState } from '@shared/types'
import { Spinner } from './Spinner'

export interface PreviewPaneProps {
  preview: PreviewState
  pageTitle: string | null
  busy: boolean
  onStart: () => void
  onRefresh: () => void
  onStop: () => void
  onOpenExternal: () => void
}

export function PreviewPane({
  preview,
  pageTitle,
  busy,
  onStart,
  onRefresh,
  onStop,
  onOpenExternal
}: PreviewPaneProps) {
  const running = preview.open || preview.building
  const frameKey = `${preview.url ?? ''}:${preview.lastBuiltAt ?? 0}:${preview.page ?? ''}`

  return (
    <div className="preview">
      <div className="preview__toolbar">
        <div className="preview__info">
          <Eye size={16} className="preview__info-icon" />
          <span className="preview__page">{pageTitle ?? 'Предпросмотр книги'}</span>
          {preview.url ? (
            <code className="preview__url" title={preview.url}>
              {preview.url}
            </code>
          ) : null}
        </div>
        <div className="preview__actions">
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={onRefresh}
            disabled={!preview.open || busy}
            title="Пересобрать страницу"
          >
            {busy ? <Spinner size={14} /> : <RefreshCw size={15} />}
            Обновить
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={onOpenExternal}
            disabled={!preview.url}
            title="Открыть предпросмотр в системном браузере"
          >
            <ExternalLink size={15} />
            Открыть в браузере
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={onStop}
            disabled={!running}
            title="Остановить сервер предпросмотра"
          >
            <Square size={14} />
            Остановить
          </button>
        </div>
      </div>

      {preview.error ? (
        <div className="alert alert--error" role="alert">
          <strong>Предпросмотр недоступен.</strong>
          <span>{preview.error}</span>
        </div>
      ) : null}

      <div className="preview__body">
        {preview.url ? (
          <div className="preview__frame-wrap">
            <iframe
              key={frameKey}
              className="preview__frame"
              src={preview.url}
              title="Предпросмотр книги"
              sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
            />
            {preview.building ? (
              <div className="preview__overlay" role="status">
                <Spinner size={22} />
                Собираем предпросмотр…
              </div>
            ) : null}
          </div>
        ) : preview.building ? (
          <div className="preview__empty" role="status">
            <Spinner size={26} />
            <p>Собираем предпросмотр…</p>
          </div>
        ) : (
          <div className="preview__empty">
            <Eye size={42} strokeWidth={1.4} />
            <p className="preview__empty-title">Предпросмотр не запущен</p>
            <p className="preview__hint">
              Превью собирает настоящий mdBook — страница выглядит так же, как на сайте.
            </p>
            <button type="button" className="btn btn--primary" onClick={onStart} disabled={busy}>
              {busy ? <Spinner size={16} /> : <Eye size={16} />}
              Запустить предпросмотр
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
