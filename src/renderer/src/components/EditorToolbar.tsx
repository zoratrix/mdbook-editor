// Панель форматирования над визуальным редактором (sticky).
// Все действия выполняются через команды TipTap; ссылка и изображение
// требуют отдельных диалогов/выбора файла — их открывает PageEditor.
import { useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react'
import type { Editor } from '@tiptap/react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bold,
  Code,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Strikethrough,
  Table,
  Trash2,
  Undo2,
  Unlink,
  type LucideIcon
} from 'lucide-react'
import { CODE_LANGUAGE_OPTIONS, canonicalCodeLanguage } from '../editor/codeLanguages'

export interface EditorToolbarProps {
  editor: Editor | null
  onEditLink: () => void
  onInsertImage: () => void
}

interface ToolButtonProps {
  label: string
  icon: LucideIcon
  active?: boolean
  disabled?: boolean
  onClick: () => void
}

function ToolButton({ label, icon: Icon, active = false, disabled = false, onClick }: ToolButtonProps) {
  const handleMouseDown = (event: ReactMouseEvent<HTMLButtonElement>): void => {
    // Не отдаём фокус кнопке — выделение в редакторе должно сохраниться.
    event.preventDefault()
    if (disabled) return
    onClick()
  }
  return (
    <button
      type="button"
      className={active ? 'editor-tool editor-tool--active' : 'editor-tool'}
      title={label}
      aria-label={label}
      aria-pressed={active || undefined}
      disabled={disabled}
      onMouseDown={handleMouseDown}
      onClick={(event) => {
        // Клик с клавиатуры (Enter/Space) не вызывает mousedown.
        if (event.detail === 0 && !disabled) onClick()
      }}
    >
      <Icon size={16} />
    </button>
  )
}

function ToolSeparator() {
  return <span className="editor-toolbar__separator" aria-hidden="true" />
}

interface TableButtonProps {
  label: string
  title: string
  icon: LucideIcon
  disabled?: boolean
  danger?: boolean
  onClick: () => void
}

/** Кнопка панели редактирования таблицы (иконка + короткая подпись). */
function TableButton({ label, title, icon: Icon, disabled = false, danger = false, onClick }: TableButtonProps) {
  return (
    <button
      type="button"
      className={
        danger ? 'editor-tablebtn editor-tablebtn--danger' : 'editor-tablebtn'
      }
      title={title}
      aria-label={title}
      disabled={disabled}
      onMouseDown={(event) => {
        // Сохраняем выделение/позицию курсора в таблице.
        event.preventDefault()
        if (!disabled) onClick()
      }}
      onClick={(event) => {
        if (event.detail === 0 && !disabled) onClick()
      }}
    >
      <Icon size={14} />
      <span>{label}</span>
    </button>
  )
}

export function EditorToolbar({ editor, onEditLink, onInsertImage }: EditorToolbarProps) {
  const [, setRevision] = useState(0)

  // Перерисовываем активные состояния на каждое изменение документа/выделения.
  useEffect(() => {
    if (!editor) return
    const update = (): void => setRevision((value) => value + 1)
    editor.on('transaction', update)
    editor.on('selectionUpdate', update)
    editor.on('focus', update)
    return () => {
      editor.off('transaction', update)
      editor.off('selectionUpdate', update)
      editor.off('focus', update)
    }
  }, [editor])

  if (!editor) return null

  const headingActive = (level: 1 | 2 | 3): boolean => editor.isActive('heading', { level })
  const linkActive = editor.isActive('link')
  const codeBlockActive = editor.isActive('codeBlock')
  const codeLanguageRaw = codeBlockActive
    ? ((editor.getAttributes('codeBlock').language as string | null | undefined) ?? null)
    : null
  const codeLanguage = canonicalCodeLanguage(codeLanguageRaw)
  const knownLanguageValues = CODE_LANGUAGE_OPTIONS.map((option) => option.value ?? '')
  const unknownLanguage =
    codeLanguage && !knownLanguageValues.includes(codeLanguage) ? codeLanguage : null

  const tableActive = editor.isActive('table')
  let canDeleteRow = true
  let canDeleteColumn = true
  if (tableActive) {
    try {
      canDeleteRow = editor.can().deleteRow()
    } catch {
      canDeleteRow = true
    }
    try {
      canDeleteColumn = editor.can().deleteColumn()
    } catch {
      canDeleteColumn = true
    }
  }

  return (
    <div className="editor-toolbar" role="toolbar" aria-label="Форматирование">
      <div className="editor-toolbar__group">
        <ToolButton
          label="Отменить (Ctrl+Z)"
          icon={Undo2}
          disabled={!editor.can().undo()}
          onClick={() => {
            editor.chain().focus().undo().run()
          }}
        />
        <ToolButton
          label="Повторить (Ctrl+Shift+Z)"
          icon={Redo2}
          disabled={!editor.can().redo()}
          onClick={() => {
            editor.chain().focus().redo().run()
          }}
        />
      </div>
      <ToolSeparator />
      <div className="editor-toolbar__group">
        <ToolButton
          label="Заголовок 1"
          icon={Heading1}
          active={headingActive(1)}
          onClick={() => {
            editor.chain().focus().toggleHeading({ level: 1 }).run()
          }}
        />
        <ToolButton
          label="Заголовок 2"
          icon={Heading2}
          active={headingActive(2)}
          onClick={() => {
            editor.chain().focus().toggleHeading({ level: 2 }).run()
          }}
        />
        <ToolButton
          label="Заголовок 3"
          icon={Heading3}
          active={headingActive(3)}
          onClick={() => {
            editor.chain().focus().toggleHeading({ level: 3 }).run()
          }}
        />
      </div>
      <ToolSeparator />
      <div className="editor-toolbar__group">
        <ToolButton
          label="Полужирный (Ctrl+B)"
          icon={Bold}
          active={editor.isActive('bold')}
          onClick={() => {
            editor.chain().focus().toggleBold().run()
          }}
        />
        <ToolButton
          label="Курсив (Ctrl+I)"
          icon={Italic}
          active={editor.isActive('italic')}
          onClick={() => {
            editor.chain().focus().toggleItalic().run()
          }}
        />
        <ToolButton
          label="Зачёркнутый"
          icon={Strikethrough}
          active={editor.isActive('strike')}
          onClick={() => {
            editor.chain().focus().toggleStrike().run()
          }}
        />
        <ToolButton
          label="Инлайн-код"
          icon={Code}
          active={editor.isActive('code')}
          onClick={() => {
            editor.chain().focus().toggleCode().run()
          }}
        />
        <ToolButton
          label="Ссылка"
          icon={Link2}
          active={linkActive}
          onClick={onEditLink}
        />
        {linkActive ? (
          <ToolButton
            label="Удалить ссылку"
            icon={Unlink}
            onClick={() => {
              editor.chain().focus().extendMarkRange('link').unsetLink().run()
            }}
          />
        ) : null}
      </div>
      <ToolSeparator />
      <div className="editor-toolbar__group">
        <ToolButton
          label="Маркированный список"
          icon={List}
          active={editor.isActive('bulletList')}
          onClick={() => {
            editor.chain().focus().toggleBulletList().run()
          }}
        />
        <ToolButton
          label="Нумерованный список"
          icon={ListOrdered}
          active={editor.isActive('orderedList')}
          onClick={() => {
            editor.chain().focus().toggleOrderedList().run()
          }}
        />
        <ToolButton
          label="Чек-лист"
          icon={ListChecks}
          active={editor.isActive('taskList')}
          onClick={() => {
            editor.chain().focus().toggleTaskList().run()
          }}
        />
      </div>
      <ToolSeparator />
      <div className="editor-toolbar__group">
        <ToolButton
          label="Цитата"
          icon={Quote}
          active={editor.isActive('blockquote')}
          onClick={() => {
            editor.chain().focus().toggleBlockquote().run()
          }}
        />
        <ToolButton
          label="Блок кода"
          icon={Code2}
          active={editor.isActive('codeBlock')}
          onClick={() => {
            editor.chain().focus().toggleCodeBlock().run()
          }}
        />
        {codeBlockActive ? (
          <label className="editor-toolbar__language" title="Язык кода">
            <span className="editor-toolbar__language-label">Язык</span>
            <select
              className="editor-toolbar__select"
              aria-label="Язык кода"
              value={codeLanguage ?? ''}
              onChange={(event) => {
                const value = event.target.value
                editor
                  .chain()
                  .focus()
                  .updateAttributes('codeBlock', { language: value || null })
                  .run()
              }}
            >
              {CODE_LANGUAGE_OPTIONS.map((option) => (
                <option key={option.value ?? 'none'} value={option.value ?? ''}>
                  {option.label}
                </option>
              ))}
              {unknownLanguage ? <option value={unknownLanguage}>{unknownLanguage}</option> : null}
            </select>
          </label>
        ) : null}
        <ToolButton
          label="Таблица 3×3"
          icon={Table}
          active={editor.isActive('table')}
          onClick={() => {
            editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
          }}
        />
        <ToolButton
          label="Горизонтальная линия"
          icon={Minus}
          onClick={() => {
            editor.chain().focus().setHorizontalRule().run()
          }}
        />
        <ToolButton label="Вставить изображение" icon={ImagePlus} onClick={onInsertImage} />
      </div>
      {tableActive ? (
        <div className="editor-tablebar" role="group" aria-label="Редактирование таблицы">
          <span className="editor-tablebar__title">
            <Table size={14} />
            Таблица
          </span>
          <div className="editor-tablebar__group">
            <TableButton
              label="Строка выше"
              title="Добавить строку выше"
              icon={ArrowUp}
              onClick={() => {
                editor.chain().focus().addRowBefore().run()
              }}
            />
            <TableButton
              label="Строка ниже"
              title="Добавить строку ниже"
              icon={ArrowDown}
              onClick={() => {
                editor.chain().focus().addRowAfter().run()
              }}
            />
            <TableButton
              label="Удалить строку"
              title="Удалить текущую строку"
              icon={Trash2}
              disabled={!canDeleteRow}
              onClick={() => {
                editor.chain().focus().deleteRow().run()
              }}
            />
          </div>
          <span className="editor-tablebar__sep" aria-hidden="true" />
          <div className="editor-tablebar__group">
            <TableButton
              label="Столбец слева"
              title="Добавить столбец слева"
              icon={ArrowLeft}
              onClick={() => {
                editor.chain().focus().addColumnBefore().run()
              }}
            />
            <TableButton
              label="Столбец справа"
              title="Добавить столбец справа"
              icon={ArrowRight}
              onClick={() => {
                editor.chain().focus().addColumnAfter().run()
              }}
            />
            <TableButton
              label="Удалить столбец"
              title="Удалить текущий столбец"
              icon={Trash2}
              disabled={!canDeleteColumn}
              onClick={() => {
                editor.chain().focus().deleteColumn().run()
              }}
            />
          </div>
          <span className="editor-tablebar__sep" aria-hidden="true" />
          <TableButton
            label="Удалить таблицу"
            title="Удалить всю таблицу"
            icon={Trash2}
            danger
            onClick={() => {
              editor.chain().focus().deleteTable().run()
            }}
          />
        </div>
      ) : null}
    </div>
  )
}
