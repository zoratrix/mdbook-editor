// Модальное окно сборки книги: лог mdBook и список ошибок с переходом к странице.
import {
  CheckCircle2,
  ClipboardCopy,
  FileWarning,
  Hammer,
  TriangleAlert
} from 'lucide-react'
import type { BuildError, BuildOutcome } from '@shared/types'
import { Spinner } from './Spinner'
import { Modal } from './Modal'

export interface BuildModalProps {
  building: boolean
  outcome: BuildOutcome | null
  copied: boolean
  onClose: () => void
  onOpenError: (error: BuildError) => void
  onCopyLog: () => void
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return ''
  if (ms < 1000) return `${Math.round(ms)} мс`
  return `${(ms / 1000).toFixed(1)} с`
}

export function BuildModal({
  building,
  outcome,
  copied,
  onClose,
  onOpenError,
  onCopyLog
}: BuildModalProps) {
  const errors = outcome?.errors ?? []
  const duration = outcome ? formatDuration(outcome.durationMs) : ''

  return (
    <Modal
      title="Сборка книги"
      subtitle="mdbook build"
      icon={<Hammer size={19} />}
      wide
      onClose={onClose}
      closeDisabled={building}
      footer={
        <>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={onCopyLog}
            disabled={!outcome?.log && !building}
          >
            <ClipboardCopy size={16} />
            {copied ? 'Лог скопирован' : 'Скопировать лог'}
          </button>
          <button type="button" className="btn btn--secondary" onClick={onClose} disabled={building}>
            Закрыть
          </button>
        </>
      }
    >
      {building && !outcome ? (
        <div className="build__progress" role="status">
          <Spinner size={22} />
          <span>Собираем книгу…</span>
        </div>
      ) : null}

      {outcome ? (
        <>
          <div className={outcome.ok ? 'build__status build__status--ok' : 'build__status build__status--fail'}>
            {outcome.ok ? <CheckCircle2 size={19} /> : <TriangleAlert size={19} />}
            <div>
              <strong>{outcome.ok ? 'Книга собрана' : 'Сборка завершилась с ошибками'}</strong>
              <span className="build__status-meta">
                {duration ? `за ${duration}` : ''}
                {!outcome.ok ? ` · код ${outcome.code} · ошибок: ${errors.length}` : ''}
              </span>
            </div>
          </div>

          {errors.length > 0 ? (
            <section className="build__section">
              <h3 className="build__section-title">Ошибки</h3>
              <ul className="build__errors">
                {errors.map((error, index) => {
                  const location =
                    error.file != null
                      ? `${error.file}${error.line != null ? `:${error.line}` : ''}`
                      : null
                  return (
                    <li key={`${location ?? 'error'}-${index}`}>
                      <button
                        type="button"
                        className="build__error"
                        onClick={() => onOpenError(error)}
                        disabled={!error.file}
                        title={error.file ? 'Открыть страницу с ошибкой' : error.message}
                      >
                        <FileWarning size={15} />
                        <span className="build__error-text">
                          {location ? <code className="build__error-location">{location}</code> : null}
                          <span>{error.message}</span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          ) : null}

          <section className="build__section">
            <h3 className="build__section-title">Лог сборки</h3>
            <pre className="build__log">{outcome.log?.trim() ? outcome.log : 'Вывод сборки пуст.'}</pre>
          </section>
        </>
      ) : null}
    </Modal>
  )
}
