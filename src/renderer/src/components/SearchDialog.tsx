// Поиск по всем страницам книги.
import { useEffect, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import type { SearchMatch } from '@shared/types'
import { Modal } from './Modal'
import { Spinner } from './Spinner'

export interface SearchDialogProps {
  onClose: () => void
  onSelect: (match: SearchMatch) => void
}

export function SearchDialog({ onClose, onSelect }: SearchDialogProps) {
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<SearchMatch[]>([])
  const [loading, setLoading] = useState(false)
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    const value = query.trim()
    if (value.length < 2) {
      setMatches([])
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    const timer = window.setTimeout(() => {
      window.api
        .searchBook(value)
        .then((result) => {
          if (cancelled) return
          setMatches(result)
          setActive(0)
        })
        .catch(() => {
          if (!cancelled) setMatches([])
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 200)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [query])

  const choose = (match: SearchMatch): void => {
    onSelect(match)
  }

  return (
    <Modal
      title="Поиск по книге"
      icon={<Search size={19} />}
      onClose={onClose}
      wide
      footer={
        <span className="search__hint">
          ↑↓ — выбор, Enter — открыть, Esc — закрыть
        </span>
      }
    >
      <div className="search">
        <input
          ref={inputRef}
          className="form__input search__input"
          value={query}
          placeholder="Введите текст (минимум 2 символа)"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              setActive((value) => Math.min(value + 1, matches.length - 1))
            } else if (event.key === 'ArrowUp') {
              event.preventDefault()
              setActive((value) => Math.max(value - 1, 0))
            } else if (event.key === 'Enter' && matches[active]) {
              event.preventDefault()
              choose(matches[active]!)
            }
          }}
        />
        <div className="search__results">
          {loading ? (
            <div className="search__state">
              <Spinner size={16} /> Ищем…
            </div>
          ) : query.trim().length < 2 ? (
            <div className="search__state">Введите запрос длиной от 2 символов.</div>
          ) : matches.length === 0 ? (
            <div className="search__state">Ничего не найдено.</div>
          ) : (
            matches.map((match, index) => (
              <button
                type="button"
                key={`${match.relPath}:${match.line}`}
                className={
                  index === active ? 'search__row search__row--active' : 'search__row'
                }
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(match)}
              >
                <div className="search__meta">
                  <span className="search__path">{match.relPath}</span>
                  <span className="search__line">строка {match.line}</span>
                </div>
                <div className="search__preview">{match.preview}</div>
              </button>
            ))
          )}
        </div>
      </div>
    </Modal>
  )
}
