// Подтверждение удаления страницы (из SUMMARY.md и, по желанию, файла в корзину).
import { useEffect, useRef, useState } from 'react'
import { ShieldAlert, Trash2 } from 'lucide-react'
import { Modal } from './Modal'
import { Spinner } from './Spinner'

export interface PageDeleteDialogProps {
  title: string
  relPath: string
  busy: boolean
  onConfirm: (deleteFile: boolean) => Promise<boolean>
  onCancel: () => void
}

export function PageDeleteDialog({
  title,
  relPath,
  busy,
  onConfirm,
  onCancel
}: PageDeleteDialogProps) {
  const [deleteFile, setDeleteFile] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const cancelRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    cancelRef.current?.focus()
  }, [])

  const formBusy = busy || submitting

  return (
    <Modal
      title="Удалить страницу?"
      subtitle={relPath}
      icon={<ShieldAlert size={20} />}
      onClose={formBusy ? undefined : onCancel}
      closeDisabled={formBusy}
      footer={
        <>
          <button
            ref={cancelRef}
            type="button"
            className="btn btn--ghost"
            onClick={onCancel}
            disabled={formBusy}
          >
            Отмена
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={formBusy}
            onClick={() => {
              if (formBusy) return
              setError(null)
              setSubmitting(true)
              void onConfirm(deleteFile)
                .then((done) => {
                  if (!done) setSubmitting(false)
                })
                .catch((submitError: unknown) => {
                  setError(
                    submitError instanceof Error ? submitError.message : String(submitError)
                  )
                  setSubmitting(false)
                })
            }}
          >
            {formBusy ? <Spinner size={15} /> : <Trash2 size={16} />}
            Удалить
          </button>
        </>
      }
    >
      <div className="form">
        <p className="conflict__text">
          Страница <strong>«{title}»</strong> будет убрана из <code>SUMMARY.md</code>.
        </p>
        <label className="form__checkbox">
          <input
            type="checkbox"
            checked={deleteFile}
            onChange={(event) => setDeleteFile(event.target.checked)}
            disabled={formBusy}
          />
          <span>
            Удалить файл страницы (в корзину)
            <span className="form__hint form__hint--block">
              Если выключено — файл останется на диске и его можно будет вернуть в оглавление.
            </span>
          </span>
        </label>
        {error ? <div className="form__error">{error}</div> : null}
      </div>
    </Modal>
  )
}
