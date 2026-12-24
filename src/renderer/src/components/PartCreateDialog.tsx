// Диалог создания раздела (части книги) — заголовка `# Название` в SUMMARY.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { FolderPlus } from 'lucide-react'
import { Modal } from './Modal'
import { Spinner } from './Spinner'

export interface PartCreateDialogProps {
  busy: boolean
  onSubmit: (title: string) => Promise<boolean>
  onCancel: () => void
}

export function PartCreateDialog({ busy, onSubmit, onCancel }: PartCreateDialogProps) {
  const [title, setTitle] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const titleRef = useRef<HTMLInputElement | null>(null)
  const formBusy = busy || submitting

  useEffect(() => {
    titleRef.current?.focus()
  }, [])

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (formBusy) return
    const clean = title.trim()
    if (!clean) {
      setError('Введите название раздела')
      return
    }
    setError(null)
    setSubmitting(true)
    try {
      const done = await onSubmit(clean)
      if (!done) setSubmitting(false)
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : String(submitError))
      setSubmitting(false)
    }
  }

  return (
    <Modal
      title="Новый раздел"
      subtitle="Часть книги — заголовок в оглавлении (SUMMARY.md)"
      icon={<FolderPlus size={19} />}
      onClose={formBusy ? undefined : onCancel}
      closeDisabled={formBusy}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={formBusy}>
            Отмена
          </button>
          <button
            type="submit"
            form="part-create-form"
            className="btn btn--primary"
            disabled={formBusy}
          >
            {formBusy ? <Spinner size={15} /> : <FolderPlus size={16} />}
            Добавить раздел
          </button>
        </>
      }
    >
      <form id="part-create-form" className="form" onSubmit={(event) => void handleSubmit(event)}>
        <label className="form__field">
          <span className="form__label">Название раздела</span>
          <input
            ref={titleRef}
            className="form__input"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value)
              setError(null)
            }}
            placeholder="Например: Раздел 1. Задания"
            disabled={formBusy}
          />
        </label>
        {error ? <div className="form__error">{error}</div> : null}
        <p className="form__hint">
          Раздел будет добавлен после текущей страницы на верхнем уровне оглавления.
        </p>
      </form>
    </Modal>
  )
}
