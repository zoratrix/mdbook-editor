// Верхняя панель: заголовок страницы, переключатель режимов, сохранение, действия.
import {
  Check,
  CircleAlert,
  Code2,
  Eye,
  Hammer,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PenLine,
  Search,
  Sun
} from 'lucide-react'
import type { EditorMode, SaveStatus } from '../lib/types'
import { Spinner } from './Spinner'

export interface TopBarProps {
  pageTitle: string
  pagePath: string | null
  bookTitle: string
  mode: EditorMode
  saveStatus: SaveStatus
  sidebarCollapsed: boolean
  building: boolean
  previewOpen: boolean
  theme: 'light' | 'dark'
  onModeChange: (mode: EditorMode) => void
  onToggleSidebar: () => void
  onBuild: () => void
  onPreview: () => void
  onSearch: () => void
  onToggleTheme: () => void
}

const MODES: Array<{ id: EditorMode; label: string; icon: typeof PenLine }> = [
  { id: 'visual', label: 'Визуальный', icon: PenLine },
  { id: 'source', label: 'Исходник', icon: Code2 },
  { id: 'preview', label: 'Предпросмотр', icon: Eye }
]

function SaveIndicator({ status }: { status: SaveStatus }) {
  if (status === 'idle') return null
  if (status === 'saving') {
    return (
      <span className="save-indicator save-indicator--saving" role="status">
        <Spinner size={13} />
        Сохранение…
      </span>
    )
  }
  if (status === 'dirty') {
    return (
      <span className="save-indicator save-indicator--dirty" title="Есть несохранённые изменения">
        <span className="save-indicator__dot" aria-hidden="true" />
        Не сохранено
      </span>
    )
  }
  if (status === 'saved') {
    return (
      <span className="save-indicator save-indicator--saved" role="status">
        <Check size={14} />
        Сохранено
      </span>
    )
  }
  return (
    <span className="save-indicator save-indicator--error" role="status">
      <CircleAlert size={14} />
      Ошибка сохранения
    </span>
  )
}

export function TopBar({
  pageTitle,
  pagePath,
  bookTitle,
  mode,
  saveStatus,
  sidebarCollapsed,
  building,
  previewOpen,
  theme,
  onModeChange,
  onToggleSidebar,
  onBuild,
  onPreview,
  onSearch,
  onToggleTheme
}: TopBarProps) {
  return (
    <header className="topbar">
      <div className="topbar__left">
        <button
          type="button"
          className="icon-btn"
          onClick={onToggleSidebar}
          title={sidebarCollapsed ? 'Показать панель' : 'Свернуть панель'}
          aria-label={sidebarCollapsed ? 'Показать панель' : 'Свернуть панель'}
        >
          {sidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
        <div className="topbar__titles">
          <div className="topbar__page" title={pageTitle}>
            {pageTitle}
          </div>
          <div className="topbar__book" title={pagePath ?? bookTitle}>
            {pagePath ?? bookTitle}
          </div>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={onSearch}
          title="Поиск по книге (Ctrl+F)"
          aria-label="Поиск по книге"
        >
          <Search size={17} />
        </button>
      </div>

      <div className="topbar__center">
        <div className="segmented" role="tablist" aria-label="Режим работы">
          {MODES.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={mode === id}
              className={
                mode === id ? 'segmented__btn segmented__btn--active' : 'segmented__btn'
              }
              onClick={() => onModeChange(id)}
              title={label}
            >
              <Icon size={15} />
              <span className="segmented__label">{label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="topbar__right">
        <button
          type="button"
          className="icon-btn"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
          aria-label={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
        >
          {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        <SaveIndicator status={saveStatus} />
        <button type="button" className="btn btn--secondary" onClick={onBuild} disabled={building}>
          {building ? <Spinner size={15} /> : <Hammer size={16} />}
          Собрать книгу
        </button>
        <button
          type="button"
          className={previewOpen && mode === 'preview' ? 'btn btn--primary' : 'btn btn--secondary'}
          onClick={onPreview}
          title="Открыть предпросмотр, собранный настоящим mdBook"
        >
          <Eye size={16} />
          Предпросмотр
        </button>
      </div>
    </header>
  )
}
