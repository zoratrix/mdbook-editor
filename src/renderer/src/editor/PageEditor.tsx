import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import Placeholder from '@tiptap/extension-placeholder'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { TableKit } from '@tiptap/extension-table'
import type { JSONContent } from '@tiptap/core'
import type { PageData, SaveResult } from '@shared/types'
import { SourceView } from '../components/SourceView'
import { EditorToolbar } from '../components/EditorToolbar'
import { LinkDialog } from '../components/LinkDialog'
import { SlashMenu, type SlashItem } from '../components/SlashMenu'
import { AutoBlockIds, BlockMeta, BookImage, DetailsClose, DetailsOpen, RawBlock } from './extensions'
import { HeroBlock, MaterialsBlock } from './visualBlocks'
import { createEditorLowlight } from './codeLanguages'
import {
  buildCanonicalMarkdown,
  buildDocument,
  buildMarkdownFromDoc,
  type BuiltDocument
} from './document'
import './editor.css'

const lowlight = createEditorLowlight()

/** Ссылка на картинку книги для показа в редакторе (не меняет Markdown). */
function assetResolver(relPath: string): (src: string) => string {
  return (src: string) => {
    try {
      return window.api.assetUrl(relPath, src)
    } catch {
      return src
    }
  }
}

export interface PageEditorHandle {
  isDirty(): boolean
  getText(): string
  save(): Promise<SaveResult>
}

export interface PageEditorProps {
  page: PageData
  mode: 'visual' | 'source'
  onDirtyChange(dirty: boolean): void
  onConflict(result: SaveResult): void
  onSaved(result: SaveResult): void
  /** Необязательный обработчик ошибок редактора (в App не передан — покажем сами). */
  onError?: (message: string) => void
}

interface SlashState {
  query: string
  from: number
  to: number
  x: number
  y: number
}

interface LinkState {
  href: string
  hasSelection: boolean
  insideLink: boolean
}

const PageEditor = forwardRef<PageEditorHandle, PageEditorProps>(function PageEditor(
  { page, mode, onDirtyChange, onConflict, onSaved, onError },
  ref
) {
  const [visualVersion, setVisualVersion] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [sourceText, setSourceText] = useState(page.text)
  const [slash, setSlash] = useState<SlashState | null>(null)
  const [linkState, setLinkState] = useState<LinkState | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const dirtyRef = useRef(false)
  const builtRef = useRef<BuiltDocument>(
    buildDocument(page.text, { resolveAsset: assetResolver(page.relPath) })
  )
  const baseHashRef = useRef(page.hash)
  const pageRef = useRef(page)
  const modeRef = useRef(mode)
  const sourceTextRef = useRef(sourceText)
  const editorRef = useRef<Editor | null>(null)
  const loadedHashRef = useRef(page.hash)
  const slashRef = useRef<SlashState | null>(null)
  const linkSelectionRef = useRef<{ from: number; to: number } | null>(null)
  const noticeTimerRef = useRef<number | null>(null)
  const callbacks = useRef({ onDirtyChange, onConflict, onSaved, onError })
  callbacks.current = { onDirtyChange, onConflict, onSaved, onError }
  slashRef.current = slash

  useEffect(() => {
    sourceTextRef.current = sourceText
  }, [sourceText])
  useEffect(() => {
    modeRef.current = mode
  }, [mode])

  // При уходе из визуального режима закрываем всплывающие меню/диалоги.
  useEffect(() => {
    if (mode === 'visual') return
    setSlash(null)
    setLinkState(null)
  }, [mode])
  useEffect(() => {
    pageRef.current = page
  }, [page])

  const setDirtyState = useCallback((next: boolean) => {
    if (dirtyRef.current === next) return
    dirtyRef.current = next
    setDirty(next)
    callbacks.current.onDirtyChange(next)
  }, [])

  const showError = useCallback((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    if (callbacks.current.onError) {
      callbacks.current.onError(message)
      return
    }
    setNotice(message)
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 8000)
  }, [])

  useEffect(
    () => () => {
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current)
    },
    []
  )

  /** Открывать меню «/» только у пустого абзаца, где набрано «/запрос». */
  const updateSlashMenu = useCallback((editorInstance: Editor | null) => {
    if (!editorInstance || !editorInstance.isEditable) {
      setSlash(null)
      return
    }
    const { state } = editorInstance
    const { selection } = state
    if (!selection.empty) {
      setSlash(null)
      return
    }
    const { $from } = selection
    if ($from.parent.type.name !== 'paragraph' || $from.parentOffset === 0) {
      setSlash(null)
      return
    }
    const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc')
    const match = /^\/([^\s/]*)$/.exec(textBefore)
    if (!match) {
      setSlash(null)
      return
    }
    const coords = editorInstance.view.coordsAtPos(selection.from)
    setSlash({
      query: match[1] ?? '',
      from: $from.start(),
      to: selection.from,
      x: coords.left,
      y: coords.bottom + 4
    })
  }, [])

  const openLinkDialog = useCallback(() => {
    const currentEditor = editorRef.current
    if (!currentEditor) return
    const { from, to } = currentEditor.state.selection
    linkSelectionRef.current = { from, to }
    const attributes = currentEditor.getAttributes('link') as { href?: unknown }
    setLinkState({
      href: typeof attributes.href === 'string' ? attributes.href : '',
      hasSelection: from !== to,
      insideLink: currentEditor.isActive('link')
    })
    setSlash(null)
  }, [])

  const submitLink = useCallback(
    (url: string) => {
      const currentEditor = editorRef.current
      const selection = linkSelectionRef.current
      const state = linkState
      setLinkState(null)
      if (!currentEditor) return
      try {
        if (selection && (selection.from !== selection.to || state?.insideLink)) {
          currentEditor
            .chain()
            .focus()
            .setTextSelection(selection)
            .extendMarkRange('link')
            .setLink({ href: url })
            .run()
        } else {
          currentEditor
            .chain()
            .focus()
            .insertContent({
              type: 'text',
              text: url,
              marks: [{ type: 'link', attrs: { href: url } }]
            })
            .run()
        }
      } catch (error) {
        showError(error)
      }
    },
    [linkState, showError]
  )

  const insertImageFromDisk = useCallback(
    async (editorInstance?: Editor | null) => {
      const currentEditor = editorInstance ?? editorRef.current
      if (!currentEditor) return
      try {
        const relPath = pageRef.current.relPath
        const api = window.api
        if (typeof api.pickImage !== 'function') {
          throw new Error('Вставка изображений пока не подключена в этой сборке приложения.')
        }
        const picked = await api.pickImage(relPath)
        if (!picked) return
        const src = api.assetUrl(relPath, picked.relativePath)
        const alt = picked.relativePath.split('/').pop() ?? ''
        const insertAt = currentEditor.state.selection.from
        currentEditor
          .chain()
          .focus()
          .insertContentAt(insertAt, {
            type: 'image',
            attrs: { src, alt, title: null, markdownSrc: picked.relativePath }
          })
          .run()
      } catch (error) {
        showError(error)
      }
    },
    [showError]
  )

  const handleSlashSelect = useCallback(
    (item: SlashItem) => {
      const current = slashRef.current
      const currentEditor = editorRef.current
      if (!current || !currentEditor) return
      setSlash(null)
      const chain = currentEditor.chain().focus().deleteRange({ from: current.from, to: current.to })
      switch (item.id) {
        case 'h1':
          chain.setHeading({ level: 1 }).run()
          break
        case 'h2':
          chain.setHeading({ level: 2 }).run()
          break
        case 'h3':
          chain.setHeading({ level: 3 }).run()
          break
        case 'bulletList':
          chain.toggleBulletList().run()
          break
        case 'orderedList':
          chain.toggleOrderedList().run()
          break
        case 'taskList':
          chain.toggleTaskList().run()
          break
        case 'blockquote':
          chain.toggleBlockquote().run()
          break
        case 'codeBlock':
          chain.toggleCodeBlock().run()
          break
        case 'table':
          chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
          break
        case 'hr':
          chain.setHorizontalRule().run()
          break
        case 'image':
          chain.run()
          void insertImageFromDisk(currentEditor)
          break
        default:
          chain.run()
      }
    },
    [insertImageFromDisk]
  )

  const loadFromText = useCallback(
    (text: string, hash: string, relPath: string) => {
      builtRef.current = buildDocument(text, { resolveAsset: assetResolver(relPath) })
      baseHashRef.current = hash
      loadedHashRef.current = hash
      sourceTextRef.current = text
      setSourceText(text)
      setDirtyState(false)
      setVisualVersion((v) => v + 1)
    },
    [setDirtyState]
  )

  // Перезагрузка при смене страницы или внешнем изменении файла.
  useEffect(() => {
    const previous = pageRef.current
    if (page.relPath !== previous.relPath) {
      pageRef.current = page
      loadFromText(page.text, page.hash, page.relPath)
      return
    }
    if (page.hash !== loadedHashRef.current && page.hash !== baseHashRef.current) {
      if (!dirtyRef.current) {
        pageRef.current = page
        loadFromText(page.text, page.hash, page.relPath)
      }
    } else {
      pageRef.current = page
    }
  }, [page, loadFromText])

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({
          codeBlock: false,
          link: {
            openOnClick: false,
            autolink: true,
            HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' }
          },
          heading: { levels: [1, 2, 3, 4, 5, 6] }
        }),
        CodeBlockLowlight.configure({ lowlight }),
        BookImage.configure({ inline: true, allowBase64: true }),
        TableKit.configure({ table: { resizable: false } }),
        TaskList,
        TaskItem.configure({ nested: true }),
        Placeholder.configure({
          placeholder: 'Начните печатать или вставьте текст…'
        }),
        BlockMeta,
        AutoBlockIds,
        RawBlock,
        DetailsOpen,
        DetailsClose,
        HeroBlock,
        MaterialsBlock
      ],
      content: builtRef.current.doc,
      editable: mode === 'visual',
      editorProps: {
        attributes: { class: 'page-editor-content', spellcheck: 'true' }
      },
      onUpdate: ({ editor: currentEditor }) => {
        setDirtyState(true)
        updateSlashMenu(currentEditor)
      },
      onSelectionUpdate: ({ editor: currentEditor }) => {
        updateSlashMenu(currentEditor)
      },
      onBlur: () => {
        setSlash(null)
      }
    },
    [page.relPath, visualVersion]
  )

  useEffect(() => {
    editorRef.current = editor ?? null
    if (editor) {
      editor.setEditable(mode === 'visual')
      updateSlashMenu(editor)
    }
  }, [editor, mode, updateSlashMenu])

  // Переключение режимов: визуальный → исходник отдаёт текущий Markdown,
  // исходник → визуальный пересобирает документ из текста исходника.
  const prevModeRef = useRef(mode)
  useEffect(() => {
    const prev = prevModeRef.current
    prevModeRef.current = mode
    if (prev === mode) return
    if (mode === 'source' && editor) {
      try {
        sourceTextRef.current = buildMarkdownFromDoc(
          builtRef.current,
          editor.state.doc.toJSON() as JSONContent,
          pageRef.current.eol
        )
        setSourceText(sourceTextRef.current)
      } catch (error) {
        sourceTextRef.current = pageRef.current.text
        setSourceText(pageRef.current.text)
        console.error(error)
      }
    } else if (mode === 'visual') {
      loadFromText(sourceTextRef.current, pageRef.current.hash, pageRef.current.relPath)
      setDirtyState(true)
    }
  }, [mode, editor, loadFromText, setDirtyState])

  const computeText = useCallback((): string => {
    if (modeRef.current === 'source') return sourceTextRef.current
    const currentEditor = editorRef.current
    if (!currentEditor) throw new Error('Редактор ещё не готов')
    // Ошибку сериализации нельзя глушить: иначе можно записать старый текст
    // и «потерять» правки, показав при этом «Сохранено».
    return buildMarkdownFromDoc(
      builtRef.current,
      currentEditor.state.doc.toJSON() as JSONContent,
      pageRef.current.eol
    )
  }, [])

  const save = useCallback(async (): Promise<SaveResult> => {
    let text: string
    let normalized = false
    try {
      text = computeText()
    } catch (error) {
      // Редкий случай: посегментная проверка не сошлась. Не блокируем
      // пользователя — сохраняем страницу целиком в каноническом Markdown.
      try {
        const currentEditor = editorRef.current
        if (!currentEditor || modeRef.current === 'source') throw error
        text = buildCanonicalMarkdown(
          currentEditor.state.doc.toJSON() as JSONContent,
          pageRef.current.eol
        )
        normalized = true
      } catch {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    if (!dirtyRef.current && text === pageRef.current.text) {
      return { ok: true, mtimeMs: 0, hash: baseHashRef.current }
    }
    const result = await window.api.savePage(pageRef.current.relPath, text, baseHashRef.current)
    if (result.ok) {
      result.text = text
      baseHashRef.current = result.hash ?? baseHashRef.current
      loadedHashRef.current = result.hash ?? loadedHashRef.current
      sourceTextRef.current = text
      setSourceText(text)
      setDirtyState(false)
      callbacks.current.onSaved(result)
      if (normalized) {
        loadFromText(text, result.hash ?? baseHashRef.current, pageRef.current.relPath)
        showError(
          'Страница сохранена в нормализованном Markdown. Правки не потеряны, но разметка страницы могла измениться.'
        )
      }
    } else if (result.conflict) {
      callbacks.current.onConflict(result)
    }
    return result
  }, [computeText, loadFromText, setDirtyState, showError])

  useImperativeHandle(
    ref,
    () => ({
      isDirty: () => dirtyRef.current,
      getText: () => {
        try {
          return computeText()
        } catch {
          return ''
        }
      },
      save
    }),
    [computeText, save]
  )

  if (mode === 'source') {
    return (
      <div className="page-source">
        <SourceView
          value={sourceText}
          onChange={(text) => {
            setSourceText(text)
            sourceTextRef.current = text
            setDirtyState(true)
          }}
          autoFocus
        />
      </div>
    )
  }

  return (
    <div className={`page-editor${dirty ? ' is-dirty' : ''}`}>
      <EditorToolbar
        editor={editor}
        onEditLink={openLinkDialog}
        onInsertImage={() => void insertImageFromDisk(editor)}
      />
      {notice ? (
        <div className="editor-notice" role="alert">
          <span>{notice}</span>
          <button
            type="button"
            className="editor-notice__close"
            onClick={() => setNotice(null)}
            aria-label="Скрыть сообщение"
          >
            ×
          </button>
        </div>
      ) : null}
      <div className="page-editor__content">
        <EditorContent editor={editor} />
      </div>
      {slash ? (
        <SlashMenu
          x={slash.x}
          y={slash.y}
          query={slash.query}
          onSelect={handleSlashSelect}
          onClose={() => setSlash(null)}
        />
      ) : null}
      {linkState ? (
        <LinkDialog
          initialUrl={linkState.href}
          hasSelection={linkState.hasSelection || linkState.insideLink}
          onCancel={() => setLinkState(null)}
          onSubmit={submitLink}
        />
      ) : null}
    </div>
  )
})

export { PageEditor }
export default PageEditor
