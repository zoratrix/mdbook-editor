// Реализация RendererApi для браузерной версии (Edge в режиме приложения).
// Внутри Electron этот модуль ничего не делает: там остаётся preload API.
import type {
  AppSettings,
  BookData,
  BookFolderInfo,
  BookStyleResult,
  BuildOutcome,
  PageCreateInput,
  PageData,
  PageDeleteInput,
  PageMoveInput,
  PagePartInput,
  PageRenameInput,
  PageSeparatorInput,
  PagesResult,
  PickedImage,
  InitializeBookInput,
  PreviewState,
  RecoveryItem,
  RendererApi,
  SaveResult,
  SearchMatch
} from '@shared/types'

const TOKEN_KEY = 'mdbook-editor:token'

let token = ''
let eventSource: EventSource | null = null
const subscribers = new Map<string, Set<(payload: unknown) => void>>()

function readToken(): string {
  let fromUrl: string | null = null
  try {
    fromUrl = new URLSearchParams(window.location.search).get('token')
    if (fromUrl) sessionStorage.setItem(TOKEN_KEY, fromUrl)
    const stored = fromUrl ?? sessionStorage.getItem(TOKEN_KEY)
    if (fromUrl) {
      // Прячем токен из адресной строки, оставляя его в sessionStorage вкладки.
      const url = new URL(window.location.href)
      url.searchParams.delete('token')
      window.history.replaceState({}, '', url.pathname + url.search + url.hash)
    }
    return stored ?? ''
  } catch {
    return fromUrl ?? ''
  }
}

function ensureToken(): string {
  if (token) return token
  token = readToken()
  if (!token) {
    throw new Error('Не передан токен приложения. Запустите редактор через Start.bat.')
  }
  return token
}

interface RequestOptions {
  method?: 'GET' | 'POST'
  body?: unknown
}

async function request<T>(pathname: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'POST'
  const headers: Record<string, string> = { 'X-App-Token': ensureToken() }
  let body: string | undefined
  if (method === 'POST') {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(options.body ?? {})
  }

  let response: Response
  try {
    response = await fetch(pathname, { method, headers, body, cache: 'no-store' })
  } catch {
    throw new Error(
      'Нет связи с локальным сервером MDBook Editor. Закройте окно и запустите Start.bat заново.'
    )
  }

  const text = await response.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text) as unknown
    } catch {
      throw new Error(`Некорректный ответ сервера (${response.status})`)
    }
  }

  if (!response.ok) {
    const message =
      data !== null && typeof data === 'object' && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Ошибка сервера (${response.status})`
    throw new Error(message)
  }

  return data as T
}

// ─── SSE: одно общее соединение на все подписки ─────────────────────────────

const KNOWN_EVENTS = ['preview-update', 'book-changed'] as const

function connectEvents(): void {
  if (eventSource) return
  const source = new EventSource(`/api/events?token=${encodeURIComponent(ensureToken())}`)
  eventSource = source
  for (const eventName of KNOWN_EVENTS) {
    source.addEventListener(eventName, (event: MessageEvent<string>) => {
      const listeners = subscribers.get(eventName)
      if (!listeners || listeners.size === 0) return
      let payload: unknown
      try {
        payload = JSON.parse(event.data) as unknown
      } catch {
        return
      }
      for (const listener of [...listeners]) {
        try {
          listener(payload)
        } catch {
          /* ошибка подписчика не должна ломать поток событий */
        }
      }
    })
  }
  source.onerror = () => {
    // EventSource переподключается сам; при закрытии сервера окно сообщит о потере связи.
  }
}

function subscribe(eventName: string, callback: (payload: unknown) => void): () => void {
  let listeners = subscribers.get(eventName)
  if (!listeners) {
    listeners = new Set()
    subscribers.set(eventName, listeners)
  }
  listeners.add(callback)
  try {
    connectEvents()
  } catch {
    /* токена ещё нет — события подключатся после перезапуска через Start.bat */
  }

  return () => {
    listeners?.delete(callback)
    const anyLeft = [...subscribers.values()].some((set) => set.size > 0)
    if (!anyLeft) {
      eventSource?.close()
      eventSource = null
    }
  }
}

// ─── Реализация RendererApi ─────────────────────────────────────────────────

async function openBookDialog(): Promise<BookData | null> {
  try {
    return await request<BookData | null>('/api/open-book-dialog', { body: {} })
  } catch (error) {
    // Системный диалог мог не открыться (нет PowerShell/доступа) — предлагаем
    // ввести путь вручную, чтобы пользователь всё равно попал в книгу.
    const settings = await request<AppSettings>('/api/get-settings', { body: {} }).catch(() => null)
    const suggested = settings?.lastBookPath ?? ''
    const entered = window.prompt(
      `Не удалось открыть системный диалог выбора папки.\n\n${
        error instanceof Error ? error.message : String(error)
      }\n\nВведите путь к папке книги (где лежит book.toml):`,
      suggested
    )
    if (!entered || !entered.trim()) return null
    return request<BookData>('/api/open-book', { body: { root: entered.trim() } })
  }
}

const api: RendererApi = {
  openBookDialog,
  openBook: (root: string) => request<BookData>('/api/open-book', { body: { root } }),
  refreshBook: () => request<BookData>('/api/book/refresh', {}),
  closeBook: () => request<void>('/api/close-book', { body: {} }),
  readPage: (relPath: string) => request<PageData>('/api/read-page', { body: { relPath } }),
  savePage: (relPath: string, text: string, expectedHash: string) =>
    request<SaveResult>('/api/save-page', { body: { relPath, text, expectedHash } }),
  writeJournal: (relPath: string, text: string) =>
    request<void>('/api/write-journal', { body: { relPath, text } }),
  clearJournal: (relPath: string) => request<void>('/api/clear-journal', { body: { relPath } }),
  getRecovery: () => request<RecoveryItem[]>('/api/recovery', { method: 'GET' }),
  buildBook: () => request<BuildOutcome>('/api/build', { body: {} }),
  startPreview: (pageRel: string) =>
    request<PreviewState>('/api/preview/start', { body: { pageRel } }),
  refreshPreview: (pageRel: string) =>
    request<PreviewState>('/api/preview/refresh', { body: { pageRel } }),
  stopPreview: () => request<void>('/api/preview/stop', { body: {} }),
  getPreviewState: () => request<PreviewState>('/api/preview/state', { method: 'GET' }),
  openExternal: async (url: string) => {
    try {
      await request<void>('/api/open-external', { body: { url } })
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer')
    }
  },
  revealInFolder: (absPath: string) =>
    request<void>('/api/reveal-in-folder', { body: { absPath } }),
  assetUrl: (pageRel: string, src: string) =>
    `/api/asset?token=${encodeURIComponent(ensureToken())}&page=${encodeURIComponent(
      pageRel
    )}&src=${encodeURIComponent(src)}`,
  getSettings: () => request<AppSettings>('/api/get-settings', { body: {} }),
  setSettings: (patch: Partial<AppSettings>) =>
    request<AppSettings>('/api/set-settings', { body: { patch } }),
  createPage: (input: PageCreateInput) =>
    request<PagesResult>('/api/pages/create', { body: input }),
  renamePage: (input: PageRenameInput) =>
    request<PagesResult>('/api/pages/rename', { body: input }),
  deletePage: (input: PageDeleteInput) =>
    request<PagesResult>('/api/pages/delete', { body: input }),
  movePage: (input: PageMoveInput) =>
    request<PagesResult>('/api/pages/move', { body: input }),
  createPart: (input: PagePartInput) =>
    request<PagesResult>('/api/pages/create-part', { body: input }),
  createSeparator: (input: PageSeparatorInput) =>
    request<PagesResult>('/api/pages/create-separator', { body: input }),
  pickImage: (pageRel: string) =>
    request<PickedImage | null>('/api/image/pick', { body: { pageRel } }),
  ensureBookStyle: () => request<BookStyleResult>('/api/book/ensure-style', {}),
  chooseBookFolder: () => request<string | null>('/api/choose-book-folder', {}),
  inspectBookFolder: (root: string) =>
    request<BookFolderInfo>('/api/inspect-book-folder', { body: { root } }),
  initializeBook: (root: string, input?: InitializeBookInput) =>
    request<BookData>('/api/initialize-book', { body: { root, ...(input ?? {}) } }),
  searchBook: (query: string) =>
    request<SearchMatch[]>('/api/search', { body: { query } }),
  onPreviewUpdate: (callback) => subscribe('preview-update', callback as (payload: unknown) => void),
  onBookChanged: (callback) => subscribe('book-changed', callback as (payload: unknown) => void)
}

/**
 * Устанавливает window.api для браузерной версии. Если preload уже создал API
 * (Electron), ничего не делает.
 */
export function installBrowserApi(): void {
  if (typeof window === 'undefined') return
  const existing = (window as unknown as { api?: RendererApi }).api
  if (existing) return
  // Без токена страница всё равно должна отрисоваться (и показать понятную
  // ошибку при действиях), поэтому ошибку здесь не выпускаем наружу.
  try {
    ensureToken()
  } catch {
    /* токен появится после запуска через Start.bat */
  }
  window.api = api
}
