// Левая панель: название книги и дерево страниц из SUMMARY.md.
// Поддерживает контекстное меню, кнопку «+» (подраздел) и drag&drop
// с перестановкой/вложением страниц.
import {
  useEffect,
  useMemo,
  useState,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode
} from 'react'
import {
  BookOpen,
  ChevronRight,
  FilePenLine,
  FileText,
  FolderOpen,
  MoreHorizontal,
  PanelLeftClose,
  Plus,
  FolderPlus,
  Minus
} from 'lucide-react'
import type { BookData, TreeNode } from '@shared/types'
import {
  collectParentIds,
  computeDropMove,
  type PageMoveRequest,
  type TreeDropPosition
} from '../lib/utils'
import { Spinner } from './Spinner'

export interface TreeMenuPosition {
  x: number
  y: number
}

export interface BookTreeProps {
  book: BookData
  activePath: string | null
  loadingPath: string | null
  structureBusy: boolean
  onSelectPage: (relPath: string) => void
  onAddPage: () => void
  onAddPart: () => void
  onAddSeparator: () => void
  onAddSubpage: (node: TreeNode) => void
  onNodeMenu: (node: TreeNode, position: TreeMenuPosition) => void
  onMovePage: (request: PageMoveRequest) => void
  onCollapse: () => void
  onOpenAnother: () => void
}

export function BookTree({
  book,
  activePath,
  loadingPath,
  structureBusy,
  onSelectPage,
  onAddPage,
  onAddPart,
  onAddSeparator,
  onAddSubpage,
  onNodeMenu,
  onMovePage,
  onCollapse,
  onOpenAnother
}: BookTreeProps) {
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set())
  const [draggedNode, setDraggedNode] = useState<TreeNode | null>(null)
  const [dropHint, setDropHint] = useState<{
    nodeId?: string
    position: TreeDropPosition
  } | null>(null)

  // Активная страница всегда видна: раскрываем её родителей.
  useEffect(() => {
    if (!activePath) return
    const parents = collectParentIds(book.tree, activePath)
    if (parents.size === 0) return
    setCollapsedIds((previous) => {
      let changed = false
      const next = new Set(previous)
      parents.forEach((id) => {
        if (next.delete(id)) changed = true
      })
      return changed ? next : previous
    })
  }, [book.tree, activePath])

  // Смена книги/дерева во время перетаскивания — сбрасываем состояние.
  useEffect(() => {
    setDraggedNode(null)
    setDropHint(null)
  }, [book.tree])

  const toggle = (id: string): void => {
    setCollapsedIds((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const openMenu = (node: TreeNode, event: ReactMouseEvent<HTMLElement>): void => {
    event.preventDefault()
    event.stopPropagation()
    onNodeMenu(node, { x: event.clientX, y: event.clientY })
  }

  // ─── Drag&drop ────────────────────────────────────────────────────────────

  const canDrag = (node: TreeNode): boolean =>
    node.kind === 'chapter' && Boolean(node.path) && !structureBusy

  const canDropOn = (node: TreeNode): boolean =>
    Boolean(node.path) && node.kind !== 'draft' && !structureBusy

  const clearDrag = (): void => {
    setDraggedNode(null)
    setDropHint(null)
  }

  const handleDragStart = (event: ReactDragEvent<HTMLElement>, node: TreeNode): void => {
    if (!canDrag(node) || !node.path) {
      event.preventDefault()
      return
    }
    event.stopPropagation()
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', node.path)
    setDraggedNode(node)
    setDropHint(null)
  }

  const handleRowDragOver = (event: ReactDragEvent<HTMLElement>, node: TreeNode): void => {
    if (!draggedNode || !canDropOn(node)) return
    const rect = event.currentTarget.getBoundingClientRect()
    const ratio = (event.clientY - rect.top) / Math.max(1, rect.height)

    let position: TreeDropPosition
    if (ratio < 0.25) position = 'before'
    else if (ratio > 0.75) position = 'after'
    else if (node.kind === 'chapter') position = 'inside'
    else position = ratio < 0.5 ? 'before' : 'after'

    if (!computeDropMove(book.tree, draggedNode, node, position)) {
      setDropHint(null)
      return
    }
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    setDropHint({ nodeId: node.id, position })
  }

  const handleRowDrop = (event: ReactDragEvent<HTMLElement>, node: TreeNode): void => {
    event.preventDefault()
    event.stopPropagation()
    const dragged = draggedNode
    const hint = dropHint
    clearDrag()
    if (!dragged || !hint || hint.nodeId !== node.id) return
    const request = computeDropMove(book.tree, dragged, node, hint.position)
    if (request) onMovePage(request)
  }

  const handleRowDragLeave = (event: ReactDragEvent<HTMLElement>, node: TreeNode): void => {
    const related = event.relatedTarget as Node | null
    if (related && event.currentTarget.contains(related)) return
    if (dropHint?.nodeId === node.id) setDropHint(null)
  }

  const handlePartDragOver = (event: ReactDragEvent<HTMLElement>, node: TreeNode): void => {
    if (!draggedNode || structureBusy) return
    if (!computeDropMove(book.tree, draggedNode, node, 'part-after')) {
      setDropHint(null)
      return
    }
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    setDropHint({ nodeId: node.id, position: 'part-after' })
  }

  const handlePartDrop = (event: ReactDragEvent<HTMLElement>, node: TreeNode): void => {
    event.preventDefault()
    event.stopPropagation()
    const dragged = draggedNode
    const hint = dropHint
    clearDrag()
    if (!dragged || !hint || hint.nodeId !== node.id || hint.position !== 'part-after') return
    const request = computeDropMove(book.tree, dragged, node, 'part-after')
    if (request) onMovePage(request)
  }

  const handleNavDragOver = (event: ReactDragEvent<HTMLElement>): void => {
    if (!draggedNode || structureBusy) return
    const target = event.target as HTMLElement
    if (target.closest('.tree__row') || target.closest('.tree__part')) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    setDropHint({ position: 'root-end' })
  }

  const handleNavDrop = (event: ReactDragEvent<HTMLElement>): void => {
    const target = event.target as HTMLElement
    if (target.closest('.tree__row') || target.closest('.tree__part')) return
    event.preventDefault()
    event.stopPropagation()
    const dragged = draggedNode
    clearDrag()
    if (!dragged) return
    const request = computeDropMove(book.tree, dragged, null, 'root-end')
    if (request) onMovePage(request)
  }

  // ─── Отрисовка узлов ──────────────────────────────────────────────────────

  const renderNode = (node: TreeNode, depth: number): ReactNode => {
    if (node.kind === 'separator') {
      return <div key={node.id} className="tree__separator" role="separator" />
    }

    if (node.kind === 'part') {
      const partHint = dropHint?.nodeId === node.id && dropHint.position === 'part-after'
      return (
        <div key={node.id} className="tree__group">
          <div
            className={partHint ? 'tree__part tree__part--drop-after' : 'tree__part'}
            onDragOver={(event) => handlePartDragOver(event, node)}
            onDrop={(event) => handlePartDrop(event, node)}
            onDragLeave={() => {
              if (dropHint?.nodeId === node.id) setDropHint(null)
            }}
          >
            {node.title}
          </div>
          {node.children.map((child) => renderNode(child, depth))}
        </div>
      )
    }

    const isDraft = node.kind === 'draft'
    const hasChildren = node.children.length > 0
    const collapsed = collapsedIds.has(node.id)
    const active = Boolean(node.path) && node.path === activePath
    const isLoading = Boolean(node.path) && node.path === loadingPath
    const Icon = isDraft ? FilePenLine : FileText
    const dragging = draggedNode?.id === node.id
    const rowDrop =
      dropHint && dropHint.nodeId === node.id && dropHint.position !== 'part-after'
        ? dropHint.position
        : null

    const rowClass = [
      'tree__row',
      active ? 'tree__row--active' : '',
      isDraft ? 'tree__row--draft' : '',
      dragging ? 'tree__row--dragging' : '',
      rowDrop ? `tree__row--drop-${rowDrop}` : ''
    ]
      .filter(Boolean)
      .join(' ')

    return (
      <div key={node.id} className="tree__node">
        <div
          className={rowClass}
          style={{ paddingLeft: 8 + depth * 14 }}
          draggable={canDrag(node)}
          onDragStart={(event) => handleDragStart(event, node)}
          onDragEnd={clearDrag}
          onDragOver={(event) => handleRowDragOver(event, node)}
          onDrop={(event) => handleRowDrop(event, node)}
          onDragLeave={(event) => handleRowDragLeave(event, node)}
          onContextMenu={node.path ? (event) => openMenu(node, event) : undefined}
        >
          {hasChildren ? (
            <button
              type="button"
              className="tree__toggle"
              onClick={() => toggle(node.id)}
              aria-label={collapsed ? 'Развернуть раздел' : 'Свернуть раздел'}
              aria-expanded={!collapsed}
            >
              <ChevronRight
                size={14}
                className={collapsed ? 'tree__chevron' : 'tree__chevron tree__chevron--open'}
              />
            </button>
          ) : (
            <span className="tree__toggle tree__toggle--empty" aria-hidden="true" />
          )}
          <button
            type="button"
            className="tree__label"
            onClick={() => {
              if (node.path) onSelectPage(node.path)
              else if (hasChildren) toggle(node.id)
            }}
            disabled={!node.path && !hasChildren}
            title={node.path ?? node.title}
          >
            <Icon size={15} className="tree__icon" />
            <span className="tree__title">{node.title}</span>
            {isDraft ? <span className="tree__badge">черновик</span> : null}
            {isLoading ? <Spinner size={12} /> : null}
          </button>
          {node.kind === 'chapter' && node.path ? (
            <button
              type="button"
              className="tree__mini"
              title="Добавить подраздел"
              aria-label={`Добавить подраздел в «${node.title}»`}
              onClick={(event) => {
                event.stopPropagation()
                onAddSubpage(node)
              }}
            >
              <Plus size={14} />
            </button>
          ) : null}
          {node.path ? (
            <button
              type="button"
              className="tree__more"
              title="Действия со страницей"
              aria-label={`Действия: ${node.title}`}
              onClick={(event) => {
                event.stopPropagation()
                const rect = event.currentTarget.getBoundingClientRect()
                onNodeMenu(node, { x: rect.right, y: rect.bottom + 4 })
              }}
            >
              <MoreHorizontal size={15} />
            </button>
          ) : null}
        </div>
        {hasChildren && !collapsed ? (
          <div className="tree__children">
            {node.children.map((child) => renderNode(child, depth + 1))}
          </div>
        ) : null}
      </div>
    )
  }

  const authors = useMemo(() => book.config.authors.filter(Boolean).join(', '), [book.config.authors])

  return (
    <div className="sidebar__inner">
      <header className="sidebar__header">
        <div className="sidebar__book">
          <span className="sidebar__book-icon" aria-hidden="true">
            <BookOpen size={17} />
          </span>
          <div className="sidebar__book-text">
            <div className="sidebar__title" title={book.config.title}>
              {book.config.title || 'Книга без названия'}
            </div>
            {authors ? <div className="sidebar__authors">{authors}</div> : null}
          </div>
        </div>
        <div className="sidebar__actions">
          <button
            type="button"
            className="icon-btn"
            onClick={onAddPage}
            title="Создать страницу на этом уровне"
            aria-label="Создать страницу на этом уровне"
          >
            <Plus size={18} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onAddPart}
            title="Добавить раздел (часть книги)"
            aria-label="Добавить раздел (часть книги)"
          >
            <FolderPlus size={17} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onAddSeparator}
            title="Добавить разделитель"
            aria-label="Добавить разделитель"
          >
            <Minus size={17} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onCollapse}
            title="Свернуть панель"
            aria-label="Свернуть панель"
          >
            <PanelLeftClose size={17} />
          </button>
        </div>
      </header>

      <nav
        className="sidebar__nav"
        aria-label="Страницы книги"
        onDragOver={handleNavDragOver}
        onDrop={handleNavDrop}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            if (dropHint?.position === 'root-end') setDropHint(null)
          }
        }}
      >
        {book.tree.length === 0 ? (
          <p className="sidebar__empty">В SUMMARY.md не найдено страниц.</p>
        ) : (
          book.tree.map((node) => renderNode(node, 0))
        )}
        {dropHint?.position === 'root-end' ? (
          <div className="tree__drop-end" aria-hidden="true" />
        ) : null}
      </nav>

      <footer className="sidebar__footer">
        <button type="button" className="btn btn--ghost btn--sm sidebar__add" onClick={onAddPage}>
          <Plus size={15} />
          Страница
        </button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={onOpenAnother}>
          <FolderOpen size={15} />
          Другая книга
        </button>
      </footer>
    </div>
  )
}
