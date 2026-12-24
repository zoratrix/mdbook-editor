// Диалог создания страницы: название, имя файла (авто из названия), родитель.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { FilePlus2 } from 'lucide-react'
import type { PageCreateInput } from '@shared/types'
import type { ParentOption } from '../lib/types'
import { normalizeFileName, slugifyFileName, validateFileName } from '../lib/utils'
import { Modal } from './Modal'
import { Spinner } from './Spinner'

export type PageCreateDraft = Pick<PageCreateInput, 'title' | 'fileName' | 'parentRelPath'>

export interface PageCreateDialogProps {
  parentOptions: ParentOption[]
  initialParentRelPath: string | null
  /** Название страницы, после которой будет создана новая (если выбран корень). */
  afterTitle?: string
  busy: boolean
  onSubmit: (draft: PageCreateDraft) => Promise<boolean>
  onCancel: () => void
}

export function PageCreateDialog({
  parentOptions,
  initialParentRelPath,
  afterTitle,
  busy,
  onSubmit,
  onCancel
}: PageCreateDialogProps) {
  const [title, setTitle] = useState('')
  const [fileName, setFileName] = useState('')
  const [fileTouched, setFileTouched] = useState(false)
  const [parentRelPath, setParentRelPath] = useState<string>(initialParentRelPath ?? '')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const titleRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    titleRef.current?.focus()
  }, [])

  useEffect(() => {
    if (fileTouched) return
    setFileName(title.trim() ? slugifyFileName(title) : '')
  }, [title, fileTouched])

  const parentLabels = useMemo(
    () =>
      parentOptions.map((option) => ({
        value: option.relPath ?? '',
        label: `${'\u00A0\u00A0'.repeat(option.depth)}${option.label}`
      })),
    [parentOptions]
  )

  const formBusy = busy || submitting

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (formBusy) return
    const cleanTitle = title.trim()
    if (!cleanTitle) {
      setError('Введите название страницы')
      return
    }
    const cleanFileName = normalizeFileName(fileName || cleanTitle)
    const fileError = validateFileName(cleanFileName)
    if (fileError) {
      setError(fileError)
      return
    }
    setError(null)
    setSubmitting(true)
    try {
      const done = await onSubmit({
        title: cleanTitle,
        fileName: cleanFileName,
        parentRelPath: parentRelPath || undefined
      })
      if (!done) setSubmitting(false)
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : String(submitError))
      setSubmitting(false)
    }
  }

  return (
    <Modal
      title="Новая страница"
      icon={<FilePlus2 size={19} />}
      onClose={formBusy ? undefined : onCancel}
      closeDisabled={formBusy}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={formBusy}>
            Отмена
          </button>
          <button type="submit" form="page-create-form" className="btn btn--primary" disabled={formBusy}>
            {formBusy ? <Spinner size={15} /> : <FilePlus2 size={16} />}
            Создать
          </button>
        </>
      }
    >
      <form id="page-create-form" className="form" onSubmit={(event) => void handleSubmit(event)}>
        <label className="form__field">
          <span className="form__label">Название страницы</span>
          <input
            ref={titleRef}
            className="form__input"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value)
              setError(null)
            }}
            placeholder="Например: Введение"
            disabled={formBusy}
          />
        </label>

        <label className="form__field">
          <span className="form__label">Имя файла</span>
          <input
            className="form__input"
            value={fileName}
            onChange={(event) => {
              setFileTouched(true)
              setFileName(event.target.value)
              setError(null)
            }}
            placeholder="intro.md"
            spellCheck={false}
            disabled={formBusy}
          />
          <span className="form__hint">
            Создаётся в папке выбранного родителя. Расширение .md добавляется автоматически.
          </span>
        </label>

        <label className="form__field">
          <span className="form__label">Расположение</span>
          <select
            className="form__select"
            value={parentRelPath}
            onChange={(event) => setParentRelPath(event.target.value)}
            disabled={formBusy}
          >
            <option value="">Верхний уровень книги</option>
            {parentLabels.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <span className="form__hint">Страница будет добавлена в SUMMARY.md.</span>
          {!parentRelPath && afterTitle ? (
            <div className="form__notice">
              Будет добавлена после страницы «{afterTitle}» на том же уровне.
            </div>
          ) : null}
        </label>

        {error ? <div className="form__error">{error}</div> : null}
      </form>
    </Modal>
  )
}
