// Меню вставки блоков по «/»: всплывающий список с фильтрацией,
// навигацией стрелками, Enter/Esc и кликом.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Code2,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  Table,
  type LucideIcon
} from 'lucide-react'

export type SlashItemId =
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bulletList'
  | 'orderedList'
  | 'taskList'
  | 'blockquote'
  | 'codeBlock'
  | 'table'
  | 'hr'
  | 'image'

export interface SlashItem {
  id: SlashItemId
  label: string
  description: string
  icon: LucideIcon
  keywords: string[]
}

export const SLASH_ITEMS: SlashItem[] = [
  { id: 'h1', label: 'Заголовок 1', description: 'Крупный заголовок раздела', icon: Heading1, keywords: ['заголовок', 'h1', 'heading'] },
  { id: 'h2', label: 'Заголовок 2', description: 'Подзаголовок', icon: Heading2, keywords: ['заголовок', 'h2', 'heading'] },
  { id: 'h3', label: 'Заголовок 3', description: 'Мелкий подзаголовок', icon: Heading3, keywords: ['заголовок', 'h3', 'heading'] },
  { id: 'bulletList', label: 'Маркированный список', description: 'Список с точками', icon: List, keywords: ['список', 'маркированный', 'ul', 'bullet'] },
  { id: 'orderedList', label: 'Нумерованный список', description: 'Список с номерами', icon: ListOrdered, keywords: ['список', 'нумерованный', 'ol', 'ordered'] },
  { id: 'taskList', label: 'Чек-лист', description: 'Список задач с галочками', icon: ListChecks, keywords: ['чек', 'задачи', 'todo', 'checkbox', 'task'] },
  { id: 'blockquote', label: 'Цитата', description: 'Выделенная цитата', icon: Quote, keywords: ['цитата', 'quote', 'blockquote'] },
  { id: 'codeBlock', label: 'Блок кода', description: 'Код с подсветкой синтаксиса', icon: Code2, keywords: ['код', 'code', 'fence'] },
  { id: 'table', label: 'Таблица', description: 'Таблица 3×3', icon: Table, keywords: ['таблица', 'table'] },
  { id: 'hr', label: 'Разделитель', description: 'Горизонтальная линия', icon: Minus, keywords: ['разделитель', 'линия', 'hr', 'divider'] },
  { id: 'image', label: 'Изображение', description: 'Выбрать картинку с компьютера', icon: ImagePlus, keywords: ['картинка', 'изображение', 'image', 'photo'] }
]

export function filterSlashItems(query: string): SlashItem[] {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return SLASH_ITEMS
  return SLASH_ITEMS.filter(
    (item) =>
      item.label.toLowerCase().includes(normalized) ||
      item.keywords.some((keyword) => keyword.includes(normalized))
  )
}

export interface SlashMenuProps {
  /** Координаты в окне (левый верхний угол меню). */
  x: number
  y: number
  query: string
  onSelect: (item: SlashItem) => void
  onClose: () => void
}

const MARGIN = 8

export function SlashMenu({ x, y, query, onSelect, onClose }: SlashMenuProps) {
  const items = useMemo(() => filterSlashItems(query), [query])
  const [activeIndex, setActiveIndex] = useState(0)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [position, setPosition] = useState({ left: x, top: y })

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  useEffect(() => {
    if (activeIndex < items.length) return
    setActiveIndex(items.length ? items.length - 1 : 0)
  }, [items.length, activeIndex])

  // Держим меню в пределах окна.
  useLayoutEffect(() => {
    const element = menuRef.current
    if (!element) return
    const rect = element.getBoundingClientRect()
    let left = x
    let top = y
    if (left + rect.width > window.innerWidth - MARGIN) left = window.innerWidth - rect.width - MARGIN
    if (top + rect.height > window.innerHeight - MARGIN) top = y - rect.height - 24
    setPosition({ left: Math.max(MARGIN, left), top: Math.max(MARGIN, top) })
  }, [x, y, items.length])

  // Клавиатура: стрелки/Enter/Esc перехватываем до редактора (capture).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        event.stopPropagation()
        if (items.length) setActiveIndex((index) => (index + 1) % items.length)
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        event.stopPropagation()
        if (items.length) setActiveIndex((index) => (index - 1 + items.length) % items.length)
      } else if (event.key === 'Enter') {
        event.preventDefault()
        event.stopPropagation()
        const item = items[activeIndex]
        if (item) onSelect(item)
      } else if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      } else if (event.key === 'Tab') {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [items, activeIndex, onSelect, onClose])

  // Клик мимо меню закрывает его.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent): void => {
      if (!menuRef.current?.contains(event.target as Node)) onClose()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [onClose])

  return createPortal(
    <div
      ref={menuRef}
      className="slash-menu"
      style={{ left: position.left, top: position.top }}
      role="listbox"
      aria-label="Вставить блок"
    >
      <div className="slash-menu__hint">
        {query ? `Вставка блока · «/${query}»` : 'Вставка блока'}
      </div>
      {items.length === 0 ? (
        <div className="slash-menu__empty">Ничего не найдено</div>
      ) : (
        items.map((item, index) => {
          const Icon = item.icon
          const active = index === activeIndex
          return (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={active}
              className={active ? 'slash-menu__item slash-menu__item--active' : 'slash-menu__item'}
              onMouseEnter={() => setActiveIndex(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onSelect(item)}
            >
              <span className="slash-menu__icon" aria-hidden="true">
                <Icon size={16} />
              </span>
              <span className="slash-menu__text">
                <span className="slash-menu__label">{item.label}</span>
                <span className="slash-menu__description">{item.description}</span>
              </span>
            </button>
          )
        })
      )}
    </div>,
    document.body
  )
}
