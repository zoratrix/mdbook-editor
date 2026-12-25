// Главный компонент renderer: состояние книги/страницы, режимы, автосохранение,
// предпросмотр, сборка и управление структурой книги. Вся работа с диском —
// только через window.api (IPC/preload).
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Code2,
  FilePlus2,
  FileText,
  FolderOpen,
  Pencil,
  Trash2
} from 'lucide-react'
import type {
  AppSettings,
  BookData,
  BookFolderInfo,
  BuildError,
  BuildOutcome,
  MdbookVersionPreference,
  PageCreateInput,
  PageData,
  PagesResult,
  PreviewState,
  RecoveryItem,
  RendererApi,
  SaveResult,
  SearchMatch,
  TreeNode
} from '@shared/types'
import PageEditor, { type PageEditorHandle } from './editor/PageEditor'
import { BookTree } from './components/BookTree'
import { BookInitDialog } from './components/BookInitDialog'
import { BuildModal } from './components/BuildModal'
import { ConflictModal } from './components/ConflictModal'
import { PageContextMenu, type PageMenuItem } from './components/PageContextMenu'
import { PageCreateDialog, type PageCreateDraft } from './components/PageCreateDialog'
import { PartCreateDialog } from './components/PartCreateDialog'
import { PageDeleteDialog } from './components/PageDeleteDialog'
import { PageRenameDialog, type PageRenameDraft } from './components/PageRenameDialog'
import { PreviewPane } from './components/PreviewPane'
import { RecoveryDialog } from './components/RecoveryDialog'
import { SearchDialog } from './components/SearchDialog'
import { StatusBar } from './components/StatusBar'
import { Spinner } from './components/Spinner'
import { TabBar } from './components/TabBar'
import { Toasts } from './components/Toasts'
import { TopBar } from './components/TopBar'
import { WelcomeScreen } from './components/WelcomeScreen'
import type { EditorMode, SaveStatus, ToastKind, ToastMessage } from './lib/types'
import {
  baseName,
  collectPagePaths,
  copyToClipboard,
  countWords,
  dirNameRel,
  errorMessage,
  findCreatedNode,
  findFirstPage,
  findNodeByPath,
  findSiblingInfo,
  flattenParentOptions,
  joinAbsolutePath,
  joinRelPath,
  toPageRelPath,
  type PageMoveRequest
} from './lib/utils'

/** Мост в main-процесс (preload может быть ещё не загружен при отладке UI). */
function getApi(): RendererApi {
  const api = window.api
  if (!api) throw new Error('Мост приложения не загружен (preload)')
  return api
}

/** API структуры книги; понятная ошибка, пока Lead не подключил IPC-обработчики. */
function structureApi(): RendererApi {
  const api = getApi()
  for (const name of [
    'createPage',
    'renamePage',
    'deletePage',
    'movePage',
    'createPart',
    'createSeparator'
  ] as const) {
    if (typeof api[name] !== 'function') {
      throw new Error(
        'Управление структурой книги пока не подключено в этой сборке приложения (нет IPC-обработчика).'
      )
    }
  }
  return api
}

interface BookChangedPayload {
  type: string
  relPath?: string
  book?: BookData
}

const EMPTY_PREVIEW: PreviewState = { open: false, building: false }

const TABS_STORAGE_PREFIX = 'mdbook-editor:tabs:'
const MAX_OPEN_TABS = 12

function tabsStorageKey(root: string): string {
  return `${TABS_STORAGE_PREFIX}${root}`
}

/** Сохранённые вкладки книги: {tabs, active} или null, если ничего нет. */
function readStoredTabs(root: string): { tabs: string[]; active: string | null } | null {
  try {
    const raw = localStorage.getItem(tabsStorageKey(root))
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return null
    const record = parsed as { tabs?: unknown; active?: unknown }
    return {
      tabs: Array.isArray(record.tabs)
        ? record.tabs.filter((value): value is string => typeof value === 'string')
        : [],
      active: typeof record.active === 'string' ? record.active : null
    }
  } catch {
    return null
  }
}

export default function App() {
  const [book, setBook] = useState<BookData | null>(null)
  const [page, setPage] = useState<PageData | null>(null)
  const [mode, setMode] = useState<EditorMode>('visual')
  const [dirty, setDirty] = useState(false)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle')
  const [conflict, setConflict] = useState<{ result: SaveResult; page: PageData } | null>(null)
  const [conflictBusy, setConflictBusy] = useState(false)
  const [preview, setPreview] = useState<PreviewState>(EMPTY_PREVIEW)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [buildOpen, setBuildOpen] = useState(false)
  const [building, setBuilding] = useState(false)
  const [buildOutcome, setBuildOutcome] = useState<BuildOutcome | null>(null)
  const [copiedLog, setCopiedLog] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [welcomeBusy, setWelcomeBusy] = useState(false)
  const [pageLoading, setPageLoading] = useState(false)
  const [loadingRel, setLoadingRel] = useState<string | null>(null)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [toasts, setToasts] = useState<ToastMessage[]>([])
  const [editorEpoch, setEditorEpoch] = useState(0)
  const [liveText, setLiveText] = useState('')
  const [apiReady] = useState(() => typeof window.api !== 'undefined')

  // Управление структурой книги.
  const [structureBusy, setStructureBusy] = useState(false)
  const [createDialog, setCreateDialog] = useState<{
    parentRelPath: string | null
    afterRelPath?: string
  } | null>(null)
  const [renameTarget, setRenameTarget] = useState<TreeNode | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<TreeNode | null>(null)
  const [partDialogOpen, setPartDialogOpen] = useState(false)
  const [initDialog, setInitDialog] = useState<{
    root: string
    info: BookFolderInfo
    mode: 'create' | 'repair'
  } | null>(null)
  const [initBusy, setInitBusy] = useState(false)
  const [recoveryItems, setRecoveryItems] = useState<RecoveryItem[]>([])
  const [recoveryBusy, setRecoveryBusy] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [openTabs, setOpenTabs] = useState<string[]>([])
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const [contextMenu, setContextMenu] = useState<{
    node: TreeNode
    x: number
    y: number
  } | null>(null)

  const editorRef = useRef<PageEditorHandle | null>(null)
  const pageRef = useRef<PageData | null>(null)
  const bookRef = useRef<BookData | null>(null)
  const dirtyRef = useRef(false)
  const conflictRef = useRef<{ result: SaveResult; page: PageData } | null>(null)
  const previewRef = useRef<PreviewState>(EMPTY_PREVIEW)
  const modeRef = useRef<EditorMode>('visual')
  const saveInFlightRef = useRef(false)
  const savePromiseRef = useRef<Promise<SaveResult | null> | null>(null)
  const structureBusyRef = useRef(false)
  const lastSaveAtRef = useRef(0)
  const toastSeqRef = useRef(0)
  const saveNowRef = useRef<() => Promise<SaveResult | null>>(async () => null)
  const bookChangedRef = useRef<(payload: BookChangedPayload) => void>(() => undefined)
  const tabsRef = useRef<string[]>([])

  pageRef.current = page
  bookRef.current = book
  dirtyRef.current = dirty
  conflictRef.current = conflict
  previewRef.current = preview
  modeRef.current = mode
  structureBusyRef.current = structureBusy
  tabsRef.current = openTabs

  // ─── Уведомления ──────────────────────────────────────────────────────────

  const dismissToast = (id: number): void => {
    setToasts((previous) => previous.filter((toast) => toast.id !== id))
  }

  const pushToast = (kind: ToastKind, text: string): void => {
    const id = ++toastSeqRef.current
    setToasts((previous) => [...previous, { id, kind, text }])
    window.setTimeout(
      () => setToasts((previous) => previous.filter((toast) => toast.id !== id)),
      kind === 'error' ? 7000 : kind === 'warning' ? 8000 : 4000
    )
  }

  // ─── Сохранение ───────────────────────────────────────────────────────────

  const applySaveResult = (result: SaveResult, forPage: PageData): void => {
    if (result.ok) {
      lastSaveAtRef.current = Date.now()
      const savedText = result.text ?? forPage.text
      setPage((current) =>
        current && current.relPath === forPage.relPath
          ? {
              ...current,
              text: savedText,
              hash: result.hash ?? current.hash,
              mtimeMs: result.mtimeMs ?? current.mtimeMs
            }
          : current
      )
      setDirty(false)
      setConflict(null)
      setSaveStatus('saved')
      setLiveText(savedText)
      void getApi().clearJournal(forPage.relPath).catch(() => undefined)
      return
    }
    if (result.conflict) {
      setConflict((previous) => previous ?? { result, page: forPage })
      setSaveStatus('error')
      return
    }
    setSaveStatus('error')
    pushToast('error', result.error ?? 'Не удалось сохранить страницу')
  }

  const saveNow = async (): Promise<SaveResult | null> => {
    // Если сохранение уже идёт — дожидаемся его, а не выходим сразу:
    // иначе сборка/предпросмотр могут стартовать со старым файлом.
    if (savePromiseRef.current) return savePromiseRef.current
    const current = pageRef.current
    const editor = editorRef.current
    if (!current || !editor) return null
    if (!dirtyRef.current && !editor.isDirty()) return null
    saveInFlightRef.current = true
    // Своё сохранение не должно выглядеть как внешнее изменение файла:
    // watcher может прислать событие раньше, чем вернётся результат записи.
    // Иначе редактор пересоздаётся и курсор в исходнике прыгает в начало.
    lastSaveAtRef.current = Date.now()
    setSaveStatus('saving')
    const run = (async (): Promise<SaveResult | null> => {
      try {
        const result = await editor.save()
        applySaveResult(result, current)
        return result
      } catch (error) {
        setSaveStatus('error')
        pushToast('error', `Не удалось сохранить: ${errorMessage(error)}`)
        return null
      } finally {
        saveInFlightRef.current = false
      }
    })()
    savePromiseRef.current = run
    try {
      return await run
    } finally {
      savePromiseRef.current = null
    }
  }

  // ─── Страницы и книга ─────────────────────────────────────────────────────

  /** Добавляет вкладку страницы (без дублей, не больше MAX_OPEN_TABS). */
  const registerTab = (relPath: string): void => {
    setOpenTabs((previous) => {
      if (previous.includes(relPath)) return previous
      const next = [...previous, relPath]
      while (next.length > MAX_OPEN_TABS) {
        const active = pageRef.current?.relPath
        const removable = next.findIndex((tab) => tab !== active && tab !== relPath)
        if (removable < 0) break
        next.splice(removable, 1)
      }
      return next
    })
  }

  const loadPage = async (relPath: string): Promise<PageData | null> => {
    setPageLoading(true)
    setLoadingRel(relPath)
    try {
      const next = await getApi().readPage(relPath)
      setPage(next)
      setLiveText(next.text)
      setDirty(false)
      setSaveStatus('idle')
      setConflict(null)
      setEditorEpoch((value) => value + 1)
      registerTab(relPath)
      return next
    } catch (error) {
      pushToast('error', `Не удалось открыть страницу: ${errorMessage(error)}`)
      return null
    } finally {
      setPageLoading(false)
      setLoadingRel(null)
    }
  }

  const openPage = async (relPath: string): Promise<void> => {
    if (conflictRef.current) {
      pushToast('info', 'Сначала решите конфликт сохранения')
      return
    }
    if (pageRef.current?.relPath === relPath) return
    if (dirtyRef.current) {
      const saved = await saveNow()
      if (saved && !saved.ok) return
    }
    const next = await loadPage(relPath)
    if (next && previewRef.current.open) await refreshPreviewFor(next.relPath)
  }

  /** Переключение на вкладку (dirty сохраняется внутри openPage). */
  const selectTab = async (relPath: string): Promise<void> => {
    if (pageRef.current?.relPath === relPath) return
    await openPage(relPath)
  }

  /** Закрытие вкладки: активную сохраняем и заменяем соседней/первой страницей. */
  const closeTab = async (relPath: string): Promise<void> => {
    const isActive = pageRef.current?.relPath === relPath
    if (isActive && dirtyRef.current) {
      const saved = await saveNow()
      if (saved && !saved.ok) return
    }
    const tabsBefore = tabsRef.current
    const closedIndex = tabsBefore.indexOf(relPath)
    const remaining = tabsBefore.filter((tab) => tab !== relPath)
    setOpenTabs(remaining)
    if (!isActive) return

    if (remaining.length > 0) {
      const nextTab = remaining[Math.min(Math.max(closedIndex, 0), remaining.length - 1)]
      if (nextTab) await openPage(nextTab)
      return
    }
    const first = bookRef.current ? (findFirstPage(bookRef.current.tree)?.path ?? null) : null
    if (first) {
      if (first === relPath) {
        // Единственная страница книги — оставляем её открытой с вкладкой.
        setOpenTabs([first])
      } else {
        await openPage(first)
      }
      return
    }
    setPage(null)
    setLiveText('')
  }

  const toggleTheme = (): void => {
    const next: 'light' | 'dark' = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    setSettings((previous) => (previous ? { ...previous, theme: next } : previous))
    void (async () => {
      try {
        const updated = await getApi().setSettings({ theme: next })
        setSettings(updated)
      } catch (error) {
        pushToast('error', `Не удалось сохранить тему: ${errorMessage(error)}`)
      }
    })()
  }

  const openBookData = async (data: BookData): Promise<void> => {
    try {
      await getApi().stopPreview()
    } catch {
      /* предпросмотр мог быть не запущен */
    }
    setPreview(EMPTY_PREVIEW)
    setBook(data)
    setConflict(null)
    setDirty(false)
    setSaveStatus('idle')
    setCreateDialog(null)
    setRenameTarget(null)
    setDeleteTarget(null)
    setContextMenu(null)
    // Восстанавливаем вкладки этой книги из localStorage (только существующие страницы).
    const validPaths = new Set(collectPagePaths(data.tree))
    const stored = readStoredTabs(data.config.root)
    const restoredTabs = (stored?.tabs ?? []).filter((relPath) => validPaths.has(relPath))
    const storedActive =
      stored?.active && validPaths.has(stored.active) ? stored.active : null
    setOpenTabs(restoredTabs)

    const target = storedActive ?? findFirstPage(data.tree)?.path ?? null
    if (target) {
      const loaded = await loadPage(target)
      if (!loaded) setPage(null)
    } else {
      setPage(null)
      setLiveText('')
    }
    try {
      setSettings(await getApi().getSettings())
    } catch {
      /* настройки не критичны */
    }
    try {
      setRecoveryItems(await getApi().getRecovery())
    } catch {
      setRecoveryItems([])
    }
    try {
      const style = await getApi().ensureBookStyle()
      if (style.changed) {
        pushToast('info', 'Оформление книги обновлено: изображения по центру.')
      }
      if (style.warnings?.length) {
        style.warnings.forEach((warning) => pushToast('warning', warning))
      }
    } catch {
      /* оформление книги не критично для открытия */
    }
  }

  /** Переключает предпочтительную версию mdBook и переоткрывает книгу. */
  const changeMdbookVersion = async (preference: MdbookVersionPreference): Promise<void> => {
    try {
      if (dirtyRef.current) {
        const saved = await saveNow()
        if (!saved || !saved.ok) return
      }
      const updated = await getApi().setSettings({ mdbookVersion: preference })
      setSettings(updated)
      if (!bookRef.current) return
      const data = await getApi().openBook(bookRef.current.config.root)
      await openBookData(data)
    } catch (error) {
      pushToast('error', `Не удалось переключить mdBook: ${errorMessage(error)}`)
    }
  }

  /** Открывает книгу; если папка не книга — предлагает досоздать файлы mdBook. */
  const openBookPath = async (root: string): Promise<void> => {
    try {
      const data = await getApi().openBook(root)
      await openBookData(data)
    } catch (error) {
      try {
        const info = await getApi().inspectBookFolder(root)
        if (!info.isBook) {
          const emptyFolder =
            !info.hasBookToml && !info.hasSummary && info.mdFiles === 0 && !info.problem
          setInitDialog({ root, info, mode: emptyFolder ? 'create' : 'repair' })
          return
        }
      } catch {
        /* покажем исходную ошибку */
      }
      pushToast('error', `Не удалось открыть книгу: ${errorMessage(error)}`)
    }
  }

  const openBookDialog = async (): Promise<void> => {
    setWelcomeBusy(true)
    try {
      const folder = await getApi().chooseBookFolder()
      if (folder) await openBookPath(folder)
    } catch (error) {
      pushToast('error', `Не удалось открыть книгу: ${errorMessage(error)}`)
    } finally {
      setWelcomeBusy(false)
    }
  }

  const openRecent = async (root: string): Promise<void> => {
    setWelcomeBusy(true)
    try {
      await openBookPath(root)
    } finally {
      setWelcomeBusy(false)
    }
  }

  /** Кнопка «Новая книга»: выбираем папку (её можно создать в диалоге). */
  const startCreateBook = async (): Promise<void> => {
    setWelcomeBusy(true)
    try {
      const folder = await getApi().chooseBookFolder()
      if (!folder) return
      const info = await getApi().inspectBookFolder(folder)
      if (info.isBook) {
        pushToast('info', 'В этой папке уже есть книга — открываю её.')
        await openBookPath(folder)
        return
      }
      setInitDialog({ root: folder, info, mode: 'create' })
    } catch (error) {
      pushToast('error', `Не удалось создать книгу: ${errorMessage(error)}`)
    } finally {
      setWelcomeBusy(false)
    }
  }

  const submitBookInit = async (title: string): Promise<boolean> => {
    if (!initDialog) return false
    setInitBusy(true)
    try {
      const data = await getApi().initializeBook(initDialog.root, { title })
      const mode = initDialog.mode
      setInitDialog(null)
      await openBookData(data)
      pushToast('success', mode === 'create' ? 'Книга создана' : 'Книга готова к работе')
      return true
    } catch (error) {
      pushToast('error', `Не удалось создать книгу: ${errorMessage(error)}`)
      return false
    } finally {
      setInitBusy(false)
    }
  }

  // ─── Управление структурой книги ──────────────────────────────────────────

  /**
   * Общая обёртка структурных операций: сохраняет «грязную» страницу,
   * вызывает API, обновляет книгу из результата и показывает warnings.
   * Возвращает null, если операция не выполнена (пользователь увидел тост).
   */
  const runStructure = async (
    action: (api: RendererApi) => Promise<PagesResult>
  ): Promise<PagesResult | null> => {
    if (structureBusyRef.current) return null
    if (dirtyRef.current) {
      const saved = await saveNow()
      if (!saved || !saved.ok) return null
    }
    structureBusyRef.current = true
    setStructureBusy(true)
    try {
      const result = await action(structureApi())
      if (result.warnings && result.warnings.length > 0) {
        result.warnings.forEach((warning) => pushToast('warning', warning))
      }
      setBook(result.book)
      return result
    } catch (error) {
      pushToast('error', errorMessage(error))
      return null
    } finally {
      structureBusyRef.current = false
      setStructureBusy(false)
    }
  }

  const openCreatePageDialog = (parentRelPath: string | null, afterRelPath?: string): void => {
    setContextMenu(null)
    setCreateDialog({ parentRelPath, afterRelPath })
  }

  const submitCreate = async (draft: PageCreateDraft): Promise<boolean> => {
    // Если выбран конкретный родитель — используем parentRelPath и НЕ передаём
    // afterRelPath (иначе бэкенд вставит страницу не туда). Для корня сохраняем
    // afterRelPath, переданный при открытии диалога («после активной страницы»).
    const useAfterRelPath = !draft.parentRelPath
    const input: PageCreateInput = {
      title: draft.title,
      fileName: draft.fileName,
      parentRelPath: draft.parentRelPath,
      afterRelPath: useAfterRelPath ? createDialog?.afterRelPath : undefined
    }
    const result = await runStructure((api) => api.createPage(input))
    if (!result) return false
    setCreateDialog(null)
    if (modeRef.current === 'preview') setMode('visual')

    if (result.page) {
      setPage(result.page)
      setLiveText(result.page.text)
      setDirty(false)
      setSaveStatus('idle')
      setConflict(null)
      setEditorEpoch((value) => value + 1)
      registerTab(result.page.relPath)
    } else {
      const created = findCreatedNode(result.book.tree, input.fileName, input.title)
      if (created?.path) {
        await loadPage(created.path)
      } else {
        const first = findFirstPage(result.book.tree)
        if (first?.path) await loadPage(first.path)
      }
    }
    pushToast('success', `Страница «${input.title}» создана`)
    return true
  }

  const submitRename = async (draft: PageRenameDraft): Promise<boolean> => {
    const target = renameTarget
    if (!target?.path) return false
    const oldRelPath = target.path
    const result = await runStructure((api) =>
      api.renamePage({
        relPath: oldRelPath,
        newTitle: draft.newTitle,
        newFileName: draft.newFileName,
        updateLinks: draft.updateLinks
      })
    )
    if (!result) return false
    setRenameTarget(null)

    const current = pageRef.current
    if (current && current.relPath === oldRelPath) {
      if (result.page) {
        // Бэкенд вернул актуальную страницу (например, после переименования файла).
        setPage(result.page)
        setLiveText(result.page.text)
        setDirty(false)
        setSaveStatus('idle')
        setEditorEpoch((value) => value + 1)
        registerTab(result.page.relPath)
      } else if (draft.newFileName) {
        const newRelPath = joinRelPath(dirNameRel(oldRelPath), draft.newFileName)
        if (newRelPath !== oldRelPath) {
          const loaded = await loadPage(newRelPath)
          if (!loaded) {
            pushToast('error', 'Страница переименована, но не открылась по новому пути')
          }
        }
      }
    }
    pushToast('success', 'Страница переименована')
    return true
  }

  const submitDelete = async (deleteFile: boolean): Promise<boolean> => {
    const target = deleteTarget
    if (!target?.path) return false
    const oldRelPath = target.path
    const pathsBefore = collectPagePaths(bookRef.current?.tree ?? [])
    const index = pathsBefore.indexOf(oldRelPath)
    const neighbor =
      index >= 0 ? (pathsBefore[index + 1] ?? pathsBefore[index - 1] ?? null) : null

    const result = await runStructure((api) =>
      api.deletePage({ relPath: oldRelPath, deleteFile })
    )
    if (!result) return false
    setDeleteTarget(null)

    const current = pageRef.current
    if (current && current.relPath === oldRelPath) {
      const candidate =
        neighbor && findNodeByPath(result.book.tree, neighbor)
          ? neighbor
          : (findFirstPage(result.book.tree)?.path ?? null)
      if (candidate) await loadPage(candidate)
      else {
        setPage(null)
        setLiveText('')
      }
    }
    pushToast('success', deleteFile ? 'Страница и файл удалены' : 'Страница убрана из оглавления')
    return true
  }

  const movePageBy = async (node: TreeNode, direction: 'up' | 'down'): Promise<void> => {
    const relPath = node.path
    if (!relPath) return
    const result = await runStructure((api) => api.movePage({ relPath, direction }))
    if (result) {
      pushToast('success', direction === 'up' ? 'Страница перемещена выше' : 'Страница перемещена ниже')
    }
  }

  const addPart = async (title: string): Promise<boolean> => {
    const result = await runStructure((api) =>
      api.createPart({ title, afterRelPath: pageRef.current?.relPath })
    )
    if (!result) return false
    setPartDialogOpen(false)
    pushToast('success', 'Раздел добавлен')
    return true
  }

  const addSeparator = async (): Promise<void> => {
    const result = await runStructure((api) =>
      api.createSeparator({ afterRelPath: pageRef.current?.relPath })
    )
    if (result) pushToast('success', 'Разделитель добавлен')
  }

  const restoreRecoveryItem = async (item: RecoveryItem): Promise<void> => {
    setRecoveryBusy(true)
    try {
      const current = await getApi().readPage(item.relPath)
      const result = await getApi().savePage(item.relPath, item.text, current.hash)
      if (!result.ok) {
        pushToast('error', 'Не удалось восстановить: файл изменён. Откройте страницу вручную.')
        return
      }
      await getApi().clearJournal(item.relPath)
      setRecoveryItems((prev) => prev.filter((entry) => entry.relPath !== item.relPath))
      pushToast('success', `Восстановлено: ${item.relPath}`)
      if (pageRef.current?.relPath === item.relPath || !pageRef.current) {
        await loadPage(item.relPath)
      }
    } catch (error) {
      pushToast('error', `Не удалось восстановить страницу: ${errorMessage(error)}`)
    } finally {
      setRecoveryBusy(false)
    }
  }

  const discardRecoveryItem = async (item: RecoveryItem): Promise<void> => {
    setRecoveryBusy(true)
    try {
      await getApi().clearJournal(item.relPath)
      setRecoveryItems((prev) => prev.filter((entry) => entry.relPath !== item.relPath))
    } catch (error) {
      pushToast('error', `Не удалось удалить копию: ${errorMessage(error)}`)
    } finally {
      setRecoveryBusy(false)
    }
  }

  const movePageTo = async (request: PageMoveRequest): Promise<void> => {
    const result = await runStructure((api) => api.movePage(request))
    if (result) pushToast('success', 'Страница перемещена')
  }

  const revealPageInFolder = async (node: TreeNode): Promise<void> => {
    const currentBook = bookRef.current
    const relPath = node.path
    if (!currentBook || !relPath) return
    try {
      await getApi().revealInFolder(joinAbsolutePath(currentBook.config.srcDir, relPath))
    } catch (error) {
      pushToast('error', `Не удалось показать в папке: ${errorMessage(error)}`)
    }
  }

  const openPageInSource = async (node: TreeNode): Promise<void> => {
    const relPath = node.path
    if (!relPath) return
    if (pageRef.current?.relPath !== relPath) await openPage(relPath)
    setMode('source')
  }

  const openNodeMenu = (node: TreeNode, position: { x: number; y: number }): void => {
    setContextMenu({ node, x: position.x, y: position.y })
  }

  const buildNodeMenu = (node: TreeNode): PageMenuItem[] => {
    const relPath = node.path
    if (!relPath) return []
    const canStructure = node.kind === 'chapter' || node.kind === 'prefix' || node.kind === 'suffix'
    const canHaveChildren = node.kind === 'chapter'
    const siblings = findSiblingInfo(bookRef.current?.tree ?? [], relPath)
    const items: PageMenuItem[] = []

    if (canHaveChildren) {
      items.push({
        id: 'create-child',
        label: 'Добавить подраздел',
        icon: FilePlus2,
        disabled: structureBusy,
        onSelect: () => openCreatePageDialog(relPath)
      })
    }
    items.push({
      id: 'rename',
      label: 'Переименовать',
      icon: Pencil,
      disabled: structureBusy || !canStructure,
      onSelect: () => setRenameTarget(node)
    })
    items.push({
      id: 'delete',
      label: 'Удалить',
      icon: Trash2,
      danger: true,
      disabled: structureBusy || !canStructure,
      onSelect: () => setDeleteTarget(node)
    })
    items.push({
      id: 'move-up',
      label: 'Переместить вверх',
      icon: ArrowUp,
      separatorBefore: true,
      disabled:
        structureBusy || !canStructure || !siblings || siblings.index === 0,
      onSelect: () => void movePageBy(node, 'up')
    })
    items.push({
      id: 'move-down',
      label: 'Переместить вниз',
      icon: ArrowDown,
      disabled:
        structureBusy || !canStructure || !siblings || siblings.index >= siblings.count - 1,
      onSelect: () => void movePageBy(node, 'down')
    })
    items.push({
      id: 'open-source',
      label: 'Открыть в исходнике',
      icon: Code2,
      separatorBefore: true,
      disabled: structureBusy,
      onSelect: () => void openPageInSource(node)
    })
    items.push({
      id: 'reveal',
      label: 'Показать в папке',
      icon: FolderOpen,
      disabled: structureBusy,
      onSelect: () => void revealPageInFolder(node)
    })
    return items
  }

  // ─── Предпросмотр ─────────────────────────────────────────────────────────

  const refreshPreviewFor = async (relPath: string): Promise<void> => {
    setPreviewBusy(true)
    try {
      const state = await getApi().refreshPreview(relPath)
      setPreview(state)
    } catch (error) {
      pushToast('error', `Не удалось обновить предпросмотр: ${errorMessage(error)}`)
    } finally {
      setPreviewBusy(false)
    }
  }

  const startPreview = async (): Promise<void> => {
    const current = pageRef.current
    if (!current) return
    setPreviewBusy(true)
    try {
      const state = await getApi().startPreview(current.relPath)
      setPreview(state)
    } catch (error) {
      setPreview((previous) => ({ ...previous, building: false, error: errorMessage(error) }))
      pushToast('error', `Не удалось запустить предпросмотр: ${errorMessage(error)}`)
    } finally {
      setPreviewBusy(false)
    }
  }

  const stopPreviewNow = async (): Promise<void> => {
    setPreviewBusy(true)
    try {
      await getApi().stopPreview()
      setPreview(EMPTY_PREVIEW)
    } catch (error) {
      pushToast('error', `Не удалось остановить предпросмотр: ${errorMessage(error)}`)
    } finally {
      setPreviewBusy(false)
    }
  }

  const refreshPreviewCurrent = async (): Promise<void> => {
    const current = pageRef.current
    if (!current) return
    if (dirtyRef.current) {
      const saved = await saveNow()
      if (saved && !saved.ok) return
    }
    await refreshPreviewFor(current.relPath)
  }

  const openPreviewInBrowser = async (): Promise<void> => {
    const url = previewRef.current.url
    if (!url) return
    try {
      await getApi().openExternal(url)
    } catch (error) {
      pushToast('error', `Не удалось открыть браузер: ${errorMessage(error)}`)
    }
  }

  // ─── Режимы, сборка, конфликты ────────────────────────────────────────────

  const changeMode = async (next: EditorMode): Promise<void> => {
    if (next === modeRef.current) return
    if (next === 'preview') {
      if (!pageRef.current) {
        pushToast('info', 'Сначала выберите страницу в дереве слева')
        return
      }
      if (dirtyRef.current) {
        const saved = await saveNow()
        if (saved && !saved.ok) return
      }
      setMode('preview')
      const current = pageRef.current
      if (!current) return
      if (!previewRef.current.open) await startPreview()
      else await refreshPreviewFor(current.relPath)
      return
    }
    setMode(next)
  }

  const runBuild = async (): Promise<void> => {
    if (dirtyRef.current) {
      const saved = await saveNow()
      if (saved && !saved.ok) return
    }
    setBuildOutcome(null)
    setBuildOpen(true)
    setBuilding(true)
    try {
      const outcome = await getApi().buildBook()
      setBuildOutcome(outcome)
    } catch (error) {
      const message = errorMessage(error)
      setBuildOutcome({
        ok: false,
        code: -1,
        log: message,
        errors: [{ message, raw: '' }],
        durationMs: 0
      })
    } finally {
      setBuilding(false)
    }
  }

  const openBuildError = async (error: BuildError): Promise<void> => {
    const relPath = toPageRelPath(error.file, bookRef.current)
    if (!relPath) {
      pushToast('info', error.message || 'Не удалось определить страницу с ошибкой')
      return
    }
    setBuildOpen(false)
    await openPage(relPath)
  }

  const copyBuildLog = async (): Promise<void> => {
    if (!buildOutcome) return
    try {
      await copyToClipboard(buildOutcome.log)
      setCopiedLog(true)
      window.setTimeout(() => setCopiedLog(false), 2000)
    } catch (error) {
      pushToast('error', `Не удалось скопировать лог: ${errorMessage(error)}`)
    }
  }

  const resolveConflictReload = async (): Promise<void> => {
    const current = conflictRef.current
    if (!current) return
    setConflictBusy(true)
    try {
      await loadPage(current.page.relPath)
    } finally {
      setConflictBusy(false)
    }
  }

  const resolveConflictKeepMine = async (): Promise<void> => {
    const current = conflictRef.current
    if (!current) return
    const text = editorRef.current?.getText() ?? current.page.text
    const expectedHash = current.result.conflict?.hash ?? current.page.hash
    setConflictBusy(true)
    try {
      const result = await getApi().savePage(current.page.relPath, text, expectedHash)
      if (result.ok) {
        // Редактор хранит собственный base-hash, поэтому после «принудительного»
        // сохранения пересоздаём его с актуальными page.text/page.hash.
        lastSaveAtRef.current = Date.now()
        setPage((previousState) =>
          previousState && previousState.relPath === current.page.relPath
            ? {
                ...previousState,
                text,
                hash: result.hash ?? previousState.hash,
                mtimeMs: result.mtimeMs ?? previousState.mtimeMs
              }
            : previousState
        )
        setLiveText(text)
        setDirty(false)
        setSaveStatus('saved')
        setConflict(null)
        setEditorEpoch((value) => value + 1)
        void getApi().clearJournal(current.page.relPath).catch(() => undefined)
      } else if (result.conflict) {
        setConflict({ result, page: current.page })
      } else {
        pushToast('error', result.error ?? 'Не удалось сохранить страницу')
      }
    } catch (error) {
      pushToast('error', `Не удалось сохранить: ${errorMessage(error)}`)
    } finally {
      setConflictBusy(false)
    }
  }

  const handleDirtyChange = (next: boolean): void => {
    setDirty(next)
    setSaveStatus((current) => {
      if (next) return 'dirty'
      return current === 'saving' ? current : 'idle'
    })
  }

  const handleConflict = (result: SaveResult): void => {
    const current = pageRef.current
    if (!current) return
    setConflict((previous) => previous ?? { result, page: current })
    setSaveStatus('error')
  }

  const handleSaved = (result: SaveResult): void => {
    const current = pageRef.current
    if (current) applySaveResult(result, current)
  }

  const handleBookChanged = async (payload: BookChangedPayload): Promise<void> => {
    if (payload.type === 'book-opened' && payload.book) {
      if (dirtyRef.current) await saveNow()
      await openBookData(payload.book)
      return
    }
    const currentBook = bookRef.current
    if (!currentBook) return
    // Пока идёт структурная операция, события своего же watcher не обрабатываем:
    // дерево уже обновлено из PagesResult.book, а промежуточные события только
    // мешали бы (например, «файл изменён вне приложения» при переименовании).
    if (structureBusyRef.current) return

    // book.toml или SUMMARY.md изменились — перечитываем книгу и дерево.
    if (payload.relPath === undefined || payload.relPath === 'SUMMARY.md') {
      try {
        const data = await getApi().refreshBook()
        setBook(data)
      } catch (error) {
        try {
          setBook(await getApi().openBook(currentBook.config.root))
        } catch {
          pushToast('error', `Не удалось обновить структуру книги: ${errorMessage(error)}`)
        }
      }
      return
    }

    const currentPage = pageRef.current
    if (!currentPage || payload.relPath !== currentPage.relPath) return
    // Своё только что записанное изменение не должно выглядеть как внешнее.
    if (
      saveInFlightRef.current ||
      savePromiseRef.current ||
      Date.now() - lastSaveAtRef.current < 4000
    ) {
      return
    }
    if (payload.type === 'unlink') {
      setSaveStatus('error')
      pushToast('error', `Файл страницы удалён на диске: ${currentPage.relPath}`)
      return
    }
    if (dirtyRef.current || conflictRef.current) {
      pushToast('info', 'Файл изменён вне приложения. Сохраните или перезагрузите страницу.')
      return
    }
    try {
      const next = await getApi().readPage(currentPage.relPath)
      if (next.hash === currentPage.hash) return
      setPage(next)
      setLiveText(next.text)
      setEditorEpoch((value) => value + 1)
      pushToast('info', 'Страница обновлена: файл изменён вне приложения.')
    } catch {
      /* файл мог исчезнуть между событиями */
    }
  }

  saveNowRef.current = saveNow
  bookChangedRef.current = (payload) => {
    void handleBookChanged(payload)
  }

  // ─── Эффекты ──────────────────────────────────────────────────────────────

  useEffect(() => {
    void (async () => {
      try {
        setSettings(await getApi().getSettings())
      } catch {
        /* preload может быть ещё не готов при отладке */
      }
      try {
        setPreview(await getApi().getPreviewState())
      } catch {
        /* предпросмотр ещё не запускался */
      }
    })()
  }, [])

  useEffect(() => {
    if (!apiReady) return
    const api = getApi()
    const offPreview = api.onPreviewUpdate((state) => setPreview(state))
    const offBook = api.onBookChanged((payload) => bookChangedRef.current(payload))
    return () => {
      offPreview()
      offBook()
    }
  }, [apiReady])

  const autoSaveMs = settings?.autoSaveMs && settings.autoSaveMs >= 300 ? settings.autoSaveMs : 800

  useEffect(() => {
    const id = window.setInterval(() => {
      if (!dirtyRef.current || saveInFlightRef.current || conflictRef.current) return
      void saveNowRef.current()
    }, autoSaveMs)
    return () => window.clearInterval(id)
  }, [autoSaveMs])

  // Пока есть несохранённые правки — обновляем счётчики и журнал восстановления.
  useEffect(() => {
    if (!dirty) return
    const id = window.setInterval(() => {
      const editor = editorRef.current
      const current = pageRef.current
      if (!editor || !current) return
      try {
        const text = editor.getText()
        setLiveText(text)
        void getApi()
          .writeJournal(current.relPath, text)
          .catch(() => undefined)
      } catch {
        /* редактор может быть не готов */
      }
    }, 1500)
    return () => window.clearInterval(id)
  }, [dirty])

  useEffect(() => {
    if (!settings) return
    setTheme(settings.theme === 'dark' ? 'dark' : 'light')
  }, [settings])

  // Дублируем тему на body: так тёмные переменные получают порталы
  // (например, меню «/») и фон страницы за пределами .app.
  useEffect(() => {
    document.body.classList.toggle('app--dark', theme === 'dark')
    return () => document.body.classList.remove('app--dark')
  }, [theme])

  // Сохраняем открытые вкладки и активную страницу для этой книги.
  useEffect(() => {
    const currentBook = bookRef.current
    if (!currentBook) return
    try {
      localStorage.setItem(
        tabsStorageKey(currentBook.config.root),
        JSON.stringify({ tabs: openTabs, active: pageRef.current?.relPath ?? null })
      )
    } catch {
      /* localStorage может быть недоступен */
    }
  }, [openTabs, page?.relPath, book])

  // Дерево изменилось (удаление/переименование/SUMMARY) — убираем несуществующие вкладки.
  useEffect(() => {
    if (!book) return
    const validPaths = new Set(collectPagePaths(book.tree))
    setOpenTabs((previous) => {
      const next = previous.filter((relPath) => validPaths.has(relPath))
      return next.length === previous.length ? previous : next
    })
  }, [book])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void saveNowRef.current()
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        setSearchOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    document.title = book ? `${book.config.title} — MDBook Editor` : 'MDBook Editor'
  }, [book])

  useEffect(() => {
    if (saveStatus !== 'saved') return
    const id = window.setTimeout(() => setSaveStatus('idle'), 1800)
    return () => window.clearTimeout(id)
  }, [saveStatus])

  // ─── Рендер ───────────────────────────────────────────────────────────────

  const pageNode = book && page ? findNodeByPath(book.tree, page.relPath) : null
  const pageTitle = page ? (pageNode?.title ?? baseName(page.relPath)) : 'Страница не выбрана'
  const pageNodeTitle = pageNode?.title ?? (page ? baseName(page.relPath) : null)
  const words = useMemo(() => countWords(liveText), [liveText])
  const chars = liveText.length
  const parentOptions = useMemo(() => flattenParentOptions(book?.tree ?? []), [book?.tree])
  const tabItems = useMemo(
    () =>
      openTabs.map((relPath) => ({
        relPath,
        title: (book && findNodeByPath(book.tree, relPath)?.title) || baseName(relPath)
      })),
    [openTabs, book]
  )

  if (!book) {
    return (
      <div className={theme === 'dark' ? 'app app--welcome app--dark' : 'app app--welcome'}>
        <WelcomeScreen
          recentBooks={settings?.recentBooks ?? []}
          busy={welcomeBusy}
          apiReady={apiReady}
          onOpenBook={() => void openBookDialog()}
          onCreateBook={() => void startCreateBook()}
          onOpenRecent={(root) => void openRecent(root)}
        />
        {initDialog ? (
          <BookInitDialog
            info={initDialog.info}
            mode={initDialog.mode}
            busy={initBusy}
            onCancel={() => setInitDialog(null)}
            onSubmit={submitBookInit}
          />
        ) : null}
        <Toasts toasts={toasts} onDismiss={dismissToast} />
      </div>
    )
  }

  return (
    <div className={theme === 'dark' ? 'app app--dark' : 'app'}>
      <div className="app__workspace">
        <aside
          className={sidebarCollapsed ? 'sidebar sidebar--collapsed' : 'sidebar'}
          aria-label="Содержание книги"
        >
          {sidebarCollapsed ? null : (
            <BookTree
              book={book}
              activePath={page?.relPath ?? null}
              loadingPath={loadingRel}
              structureBusy={structureBusy}
              onSelectPage={(relPath) => void openPage(relPath)}
              onAddPage={() => openCreatePageDialog(null, page?.relPath ?? undefined)}
              onAddPart={() => setPartDialogOpen(true)}
              onAddSeparator={() => void addSeparator()}
              onAddSubpage={(node) => openCreatePageDialog(node.path ?? null)}
              onNodeMenu={openNodeMenu}
              onMovePage={(request) => void movePageTo(request)}
              onCollapse={() => setSidebarCollapsed(true)}
              onOpenAnother={() => void openBookDialog()}
            />
          )}
        </aside>

        <main className="main">
          <TopBar
            pageTitle={pageTitle}
            pagePath={page?.relPath ?? null}
            bookTitle={book.config.title}
            mode={mode}
            saveStatus={saveStatus}
            sidebarCollapsed={sidebarCollapsed}
            building={building}
            previewOpen={preview.open}
            theme={theme}
            onModeChange={(next) => void changeMode(next)}
            onToggleSidebar={() => setSidebarCollapsed((value) => !value)}
            onBuild={() => void runBuild()}
            onPreview={() => void changeMode('preview')}
            onSearch={() => setSearchOpen(true)}
            onToggleTheme={toggleTheme}
          />

          <TabBar
            tabs={tabItems}
            activePath={page?.relPath ?? null}
            dirtyPath={dirty && page ? page.relPath : null}
            onSelect={(relPath) => void selectTab(relPath)}
            onClose={(relPath) => void closeTab(relPath)}
          />

          <div className="workspace">
            {pageLoading ? (
              <div className="workspace__loading" role="status">
                <Spinner size={22} />
                <span>Открываем страницу…</span>
              </div>
            ) : null}

            {!page && !pageLoading ? (
              <div className="empty-state">
                <FileText size={42} strokeWidth={1.4} />
                <p>Выберите главу в дереве слева</p>
              </div>
            ) : null}

            {page && mode !== 'preview' ? (
              <div className={mode === 'source' ? 'editor-host editor-host--source' : 'editor-host'}>
                <div className="editor-host__inner">
                  <PageEditor
                    key={`${page.relPath}:${editorEpoch}`}
                    ref={editorRef}
                    page={page}
                    mode={mode}
                    onDirtyChange={handleDirtyChange}
                    onConflict={handleConflict}
                    onSaved={handleSaved}
                  />
                </div>
              </div>
            ) : null}

            {mode === 'preview' ? (
              <PreviewPane
                preview={preview}
                pageTitle={pageNodeTitle}
                busy={previewBusy}
                onStart={() => void startPreview()}
                onRefresh={() => void refreshPreviewCurrent()}
                onStop={() => void stopPreviewNow()}
                onOpenExternal={() => void openPreviewInBrowser()}
              />
            ) : null}
          </div>

          <StatusBar
            book={book}
            page={page}
            mode={mode}
            words={words}
            chars={chars}
            mdbook={book.mdbook}
            mdbookPreference={settings?.mdbookVersion ?? 'auto'}
            onMdbookVersionChange={(preference) => void changeMdbookVersion(preference)}
          />
        </main>
      </div>

      {buildOpen ? (
        <BuildModal
          building={building}
          outcome={buildOutcome}
          copied={copiedLog}
          onClose={() => setBuildOpen(false)}
          onOpenError={(error) => void openBuildError(error)}
          onCopyLog={() => void copyBuildLog()}
        />
      ) : null}

      {conflict ? (
        <ConflictModal
          pagePath={conflict.page.relPath}
          busy={conflictBusy}
          onReload={() => void resolveConflictReload()}
          onKeepMine={() => void resolveConflictKeepMine()}
        />
      ) : null}

      {searchOpen ? (
        <SearchDialog
          onClose={() => setSearchOpen(false)}
          onSelect={(match: SearchMatch) => {
            setSearchOpen(false)
            if (pageRef.current?.relPath !== match.relPath) void openPage(match.relPath)
            pushToast('info', `${match.relPath}, строка ${match.line}`)
          }}
        />
      ) : null}

      {recoveryItems.length > 0 ? (
        <RecoveryDialog
          items={recoveryItems}
          busy={recoveryBusy}
          onRestore={(item) => void restoreRecoveryItem(item)}
          onDiscard={(item) => void discardRecoveryItem(item)}
          onClose={() => setRecoveryItems([])}
        />
      ) : null}

      {partDialogOpen ? (
        <PartCreateDialog
          busy={structureBusy}
          onCancel={() => setPartDialogOpen(false)}
          onSubmit={addPart}
        />
      ) : null}

      {initDialog ? (
        <BookInitDialog
          info={initDialog.info}
          mode={initDialog.mode}
          busy={initBusy}
          onCancel={() => setInitDialog(null)}
          onSubmit={submitBookInit}
        />
      ) : null}

      {createDialog ? (
        <PageCreateDialog
          parentOptions={parentOptions}
          initialParentRelPath={createDialog.parentRelPath}
          afterTitle={
            createDialog.afterRelPath ? (pageNodeTitle ?? createDialog.afterRelPath) : undefined
          }
          busy={structureBusy}
          onCancel={() => setCreateDialog(null)}
          onSubmit={submitCreate}
        />
      ) : null}

      {renameTarget ? (
        <PageRenameDialog
          relPath={renameTarget.path ?? ''}
          currentTitle={renameTarget.title}
          busy={structureBusy}
          onCancel={() => setRenameTarget(null)}
          onSubmit={submitRename}
        />
      ) : null}

      {deleteTarget ? (
        <PageDeleteDialog
          title={deleteTarget.title}
          relPath={deleteTarget.path ?? ''}
          busy={structureBusy}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={submitDelete}
        />
      ) : null}

      {contextMenu ? (
        <PageContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={buildNodeMenu(contextMenu.node)}
          onClose={() => setContextMenu(null)}
        />
      ) : null}

      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  )
}
