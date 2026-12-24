// Диалог создания новой книги / достройки обычной папки с Markdown.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { BookPlus, TriangleAlert } from 'lucide-react'
import type { BookFolderInfo } from '@shared/types'
import { Modal } from './Modal'
import { Spinner } from './Spinner'

export interface BookInitDialogProps {
  info: BookFolderInfo
  mode: 'create' | 'repair'
  busy: boolean
  onSubmit: (title: string) => Promise<boolean>
  onCancel: () => void
}

export function BookInitDialog({ info, mode, busy, onSubmit, onCancel }: BookInitDialogProps) {
  const [title, setTitle] = useState(info.suggestedTitle)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const formBusy = busy || submitting
  const canSubmit = !info.problem

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (formBusy || !canSubmit) return
    const clean = title.trim()
    if (!clean) {
      setError('Введите название книги')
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

  const willGenerateSummary = !info.hasSummary

  return (
    <Modal
      title={mode === 'create' ? 'Новая книга mdBook' : 'Папка не является книгой mdBook'}
      subtitle={
        mode === 'create'
          ? 'Книга будет создана в выбранной папке'
          : 'Недостающие файлы можно создать автоматически'
      }
      icon={mode === 'create' ? <BookPlus size={19} /> : <TriangleAlert size={19} />}
      onClose={formBusy ? undefined : onCancel}
      closeDisabled={formBusy}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={formBusy}>
            Отмена
          </button>
          <button
            type="submit"
            form="book-init-form"
            className="btn btn--primary"
            disabled={formBusy || !canSubmit}
          >
            {formBusy ? <Spinner size={15} /> : <BookPlus size={16} />}
            {mode === 'create' ? 'Создать книгу' : 'Досоздать книгу'}
          </button>
        </>
      }
    >
      <form id="book-init-form" className="form" onSubmit={(event) => void handleSubmit(event)}>
        <div className="book-init__path" title={info.root}>
          {info.root}
        </div>
        {mode === 'repair' ? (
          <>
            <p className="book-init__text">
              В папке не хватает обязательных файлов mdBook:
            </p>
            <ul className="book-init__missing">
              {info.missing.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <p className="book-init__text">
              Приложение может досоздать недостающее: <code>book.toml</code>,{' '}
              <code>src/SUMMARY.md</code>, <code>src/README.md</code>.
            </p>
          </>
        ) : (
          <p className="book-init__text">
            Будут созданы <code>book.toml</code>, папка <code>src</code> с{' '}
            <code>README.md</code> и <code>SUMMARY.md</code>.
          </p>
        )}
        {info.problem ? (
          <div className="form__error">Не удалось прочитать book.toml: {info.problem}</div>
        ) : null}
        {willGenerateSummary && info.mdFiles > 0 ? (
          <p className="book-init__text">
            Найдено Markdown-файлов: <strong>{info.mdFiles}</strong>. Все они будут добавлены
            в оглавление как отдельные страницы.
          </p>
        ) : null}
        {!willGenerateSummary ? (
          <p className="book-init__text">Существующее оглавление SUMMARY.md сохранится.</p>
        ) : null}
        <label className="form__field">
          <span className="form__label">Название книги</span>
          <input
            ref={inputRef}
            className="form__input"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value)
              setError(null)
            }}
            placeholder="Например: Учебник по робототехнике"
            disabled={formBusy}
          />
        </label>
        {error ? <div className="form__error">{error}</div> : null}
      </form>
    </Modal>
  )
}
