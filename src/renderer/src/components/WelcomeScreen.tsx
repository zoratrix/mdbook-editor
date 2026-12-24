// Экран приветствия: открыть книгу, недавние книги, подсказка про mdBook.
import { BookOpen, BookPlus, Clock, FolderOpen, ShieldCheck } from 'lucide-react'
import { Spinner } from './Spinner'

export interface WelcomeScreenProps {
  recentBooks: string[]
  busy: boolean
  apiReady: boolean
  onOpenBook: () => void
  onCreateBook: () => void
  onOpenRecent: (root: string) => void
}

export function WelcomeScreen({
  recentBooks,
  busy,
  apiReady,
  onOpenBook,
  onCreateBook,
  onOpenRecent
}: WelcomeScreenProps) {
  return (
    <div className="welcome">
      <div className="welcome__inner">
        <div className="welcome__brand">
          <div className="welcome__logo" aria-hidden="true">
            <BookOpen size={30} strokeWidth={1.8} />
          </div>
          <h1 className="welcome__title">MDBook Editor</h1>
          <p className="welcome__tagline">
            Локальный визуальный редактор учебников на mdBook. Работает без интернета:
            исходники остаются обычными Markdown-файлами.
          </p>
        </div>

        <button
          type="button"
          className="btn btn--primary btn--lg welcome__open"
          onClick={onOpenBook}
          disabled={busy}
        >
          {busy ? <Spinner size={18} /> : <FolderOpen size={18} />}
          {busy ? 'Открываем книгу…' : 'Открыть книгу'}
        </button>

        <button
          type="button"
          className="btn btn--secondary btn--lg welcome__create"
          onClick={onCreateBook}
          disabled={busy}
        >
          <BookPlus size={18} />
          Создать новую книгу
        </button>

        {recentBooks.length > 0 ? (
          <section className="welcome__recent" aria-label="Недавние книги">
            <h2 className="welcome__recent-title">
              <Clock size={15} />
              Недавние книги
            </h2>
            <ul className="welcome__recent-list">
              {recentBooks.map((root) => (
                <li key={root}>
                  <button
                    type="button"
                    className="welcome__recent-item"
                    onClick={() => onOpenRecent(root)}
                    disabled={busy}
                    title={root}
                  >
                    <FolderOpen size={16} />
                    <span className="welcome__recent-path">{root}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {!apiReady ? (
          <div className="notice notice--warning" role="alert">
            Мост приложения не загружен (preload). Закройте и запустите приложение заново.
          </div>
        ) : null}

        <div className="notice welcome__hint">
          <ShieldCheck size={16} />
          <span>
            Для сборки книги и предпросмотра нужен установленный mdBook. Приложение не
            отправляет данные в интернет.
          </span>
        </div>
      </div>
    </div>
  )
}
