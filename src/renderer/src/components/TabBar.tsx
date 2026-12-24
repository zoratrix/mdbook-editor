// Полоса вкладок открытых страниц (под верхней панелью).
import { X } from 'lucide-react'

export interface TabBarItem {
  relPath: string
  title: string
}

export interface TabBarProps {
  tabs: TabBarItem[]
  activePath: string | null
  /** Путь страницы с несохранёнными изменениями (для точки-индикатора). */
  dirtyPath: string | null
  onSelect: (relPath: string) => void
  onClose: (relPath: string) => void
}

export function TabBar({ tabs, activePath, dirtyPath, onSelect, onClose }: TabBarProps) {
  if (tabs.length === 0) return null
  return (
    <div className="tabbar" role="tablist" aria-label="Открытые страницы">
      <div className="tabbar__scroll">
        {tabs.map((tab) => {
          const active = tab.relPath === activePath
          const dirty = tab.relPath === dirtyPath
          return (
            <div
              key={tab.relPath}
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              className={
                active ? 'tabbar__tab tabbar__tab--active' : 'tabbar__tab'
              }
              title={tab.title}
              onClick={() => onSelect(tab.relPath)}
              onAuxClick={(event) => {
                if (event.button === 1) {
                  event.preventDefault()
                  onClose(tab.relPath)
                }
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onSelect(tab.relPath)
                } else if (event.key === 'Delete') {
                  event.preventDefault()
                  onClose(tab.relPath)
                }
              }}
            >
              <span className="tabbar__title">{tab.title}</span>
              {dirty ? (
                <span
                  className="tabbar__dirty"
                  title="Есть несохранённые изменения"
                  aria-label="Есть несохранённые изменения"
                />
              ) : null}
              <button
                type="button"
                className="tabbar__close"
                title="Закрыть вкладку"
                aria-label={`Закрыть «${tab.title}»`}
                onClick={(event) => {
                  event.stopPropagation()
                  onClose(tab.relPath)
                }}
              >
                <X size={13} />
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
