// Диалог переименования страницы: заголовок в SUMMARY, файл, обновление ссылок.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Pencil } from 'lucide-react'
import { baseName, normalizeFileName, validateFileName } from '../lib/utils'
import { Modal } from './Modal'
import { Spinner } from './Spinner'

export interface PageRenameDraft {
  newTitle?: string
  newFileName?: string
  updateLinks: boolean
}

export interface PageRenameDialogProps {
  relPath: string
  currentTitle: string
  busy: boolean
  onSubmit: (draft: PageRenameDraft) => Promise<boolean>
  onCancel: () => void
}

export function PageRenameDialog({
  relPath,
  currentTitle,
  busy,
  onSubmit,
  onCancel
}: PageRenameDialogProps) {
  const currentFileName = baseName(relPath)
  // Корневой README.md — стартовая страница книги, файл переименовывать нельзя.
  const isReadme = relPath.toLowerCase() === 'readme.md'

  const [title, setTitle] = useState(currentTitle)
  const [fileName, setFileName] = useState(currentFileName)
  const [updateLinks, setUpdateLinks] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const titleRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    titleRef.current?.focus()
    titleRef.current?.select()
  }, [])

  const formBusy = busy || submitting
  const cleanTitle = title.trim()
  const normalizedFileName = normalizeFileName(fileName)
  const fileChanged = !isReadme && normalizedFileName !== currentFileName
  const titleChanged = cleanTitle !== currentTitle
  const hasChanges = titleChanged || fileChanged

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (formBusy) return
    if (!cleanTitle) {
      setError('Введите название страницы')
      return
    }
    if (fileChanged) {
      const fileError = validateFileName(normalizedFileName)
      if (fileError) {
        setError(fileError)
        return
      }
    }
    if (!hasChanges) {
      onCancel()
      return
    }
    setError(null)
    setSubmitting(true)
    try {
      const done = await onSubmit({
        newTitle: titleChanged ? cleanTitle : undefined,
        newFileName: fileChanged ? normalizedFileName : undefined,
        updateLinks
      })
      if (!done) setSubmitting(false)
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : String(submitError))
      setSubmitting(false)
    }
  }

  return (
    <Modal
      title="Переименовать страницу"
      subtitle={relPath}
      icon={<Pencil size={18} />}
      onClose={formBusy ? undefined : onCancel}
      closeDisabled={formBusy}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={formBusy}>
            Отмена
          </button>
          <button
            type="submit"
            form="page-rename-form"
            className="btn btn--primary"
            disabled={formBusy || !hasChanges}
          >
            {formBusy ? <Spinner size={15} /> : <Pencil size={15} />}
            Сохранить
          </button>
        </>
      }
    >
      <form id="page-rename-form" className="form" onSubmit={(event) => void handleSubmit(event)}>
        <label className="form__field">
          <span className="form__label">Название в оглавлении</span>
          <input
            ref={titleRef}
            className="form__input"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value)
              setError(null)
            }}
            disabled={formBusy}
          />
        </label>

        <label className="form__field">
          <span className="form__label">Имя файла</span>
          <input
            className="form__input"
            value={fileName}
            onChange={(event) => {
              setFileName(event.target.value)
              setError(null)
            }}
            spellCheck={false}
            disabled={formBusy || isReadme}
          />
          {isReadme ? (
            <span className="form__notice form__notice--warning">
              README.md — стартовая страница книги: переименовывать файл нельзя (можно изменить
              только название в оглавлении).
            </span>
          ) : (
            <span className="form__hint">
              Файл будет переименован в папке страницы; ссылки в SUMMARY.md обновятся.
            </span>
          )}
        </label>

        <label className="form__checkbox">
          <input
            type="checkbox"
            checked={updateLinks}
            onChange={(event) => setUpdateLinks(event.target.checked)}
            disabled={formBusy || !fileChanged}
          />
          <span>
            Обновить ссылки на страницу в других главах
            <span className="form__hint form__hint--block">
              Ищутся относительные ссылки в Markdown-файлах книги.
            </span>
          </span>
        </label>

        {error ? <div className="form__error">{error}</div> : null}
      </form>
    </Modal>
  )
}
