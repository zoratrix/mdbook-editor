// Диалог вставки/редактирования ссылки. window.prompt в Electron не
// показывается, поэтому используем собственный диалог.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link2 } from 'lucide-react'
import { Modal } from './Modal'

export interface LinkDialogProps {
  initialUrl: string
  hasSelection: boolean
  onCancel: () => void
  onSubmit: (url: string) => void
}

export function LinkDialog({ initialUrl, hasSelection, onCancel, onSubmit }: LinkDialogProps) {
  const [url, setUrl] = useState(initialUrl)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    const value = url.trim()
    if (!value) {
      setError('Введите адрес ссылки')
      return
    }
    if (/\s/.test(value)) {
      setError('Адрес не должен содержать пробелов')
      return
    }
    onSubmit(value)
  }

  return (
    <Modal
      title={hasSelection ? 'Ссылка' : 'Вставить ссылку'}
      icon={<Link2 size={18} />}
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onCancel}>
            Отмена
          </button>
          <button type="submit" form="link-dialog-form" className="btn btn--primary">
            {hasSelection ? 'Применить' : 'Вставить'}
          </button>
        </>
      }
    >
      <form id="link-dialog-form" className="form" onSubmit={submit}>
        <label className="form__field">
          <span className="form__label">Адрес ссылки</span>
          <input
            ref={inputRef}
            className="form__input"
            value={url}
            onChange={(event) => {
              setUrl(event.target.value)
              setError(null)
            }}
            placeholder="https://example.com или ./other-page.md"
            spellCheck={false}
          />
          <span className="form__hint">
            Можно указать полный адрес (https://…), относительный путь к странице книги
            или якорь (#раздел).
          </span>
        </label>
        {!hasSelection ? (
          <div className="form__notice">Выделения нет — адрес будет вставлен как текст ссылки.</div>
        ) : null}
        {error ? <div className="form__error">{error}</div> : null}
      </form>
    </Modal>
  )
}
