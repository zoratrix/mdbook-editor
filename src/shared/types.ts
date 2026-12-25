// Общие типы для main, preload и renderer (контракт IPC).

export interface BookConfig {
  /** Абсолютный путь к корню книги (где book.toml). */
  root: string
  title: string
  authors: string[]
  language: string
  /** Абсолютный путь к каталогу исходников (src). */
  srcDir: string
  summaryPath: string
}

export type TreeNodeKind = 'part' | 'chapter' | 'prefix' | 'suffix' | 'draft' | 'separator'

export interface TreeNode {
  id: string
  kind: TreeNodeKind
  title: string
  /** Путь относительно src/, только для глав. */
  path?: string
  /** Путь так, как записан в SUMMARY.md (для сохранения структуры). */
  rawTarget?: string
  /** Номер исходной строки в SUMMARY.md (0-based). */
  line?: number
  /** Уровень вложенности для нумерованных глав (0 — верхний). */
  level: number
  children: TreeNode[]
}

export interface MdBookInfo {
  found: boolean
  version?: string
  path?: string
  /** true, если используется встроенный бинарник приложения. */
  bundled?: boolean
  error?: string
}

export interface BookData {
  config: BookConfig
  tree: TreeNode[]
  summaryText: string
  mdbook: MdBookInfo
}

export interface PageData {
  relPath: string
  text: string
  mtimeMs: number
  size: number
  hash: string
  bom: boolean
  eol: 'lf' | 'crlf'
}

export interface ConflictInfo {
  mtimeMs: number
  size: number
  hash: string
}

export interface SaveResult {
  ok: boolean
  mtimeMs?: number
  hash?: string
  /** Сохранённый текст страницы (для обновления состояния renderer). */
  text?: string
  error?: string
  conflict?: ConflictInfo
}

export interface BuildError {
  file?: string
  line?: number
  column?: number
  message: string
  raw: string
}

export interface BuildOutcome {
  ok: boolean
  code: number
  log: string
  errors: BuildError[]
  durationMs: number
}

export interface PreviewState {
  open: boolean
  building: boolean
  url?: string
  port?: number
  /** Path of the page currently shown, relative to src/. */
  page?: string
  error?: string
  lastBuiltAt?: number
}

export interface RecoveryItem {
  relPath: string
  text: string
  savedAt: number
}

// ─── Управление структурой книги (SUMMARY.md + файлы) ───────────────────────

export interface PageCreateInput {
  title: string
  /** Имя файла без пути; по умолчанию сгенерируется из названия. */
  fileName?: string
  /** Родительская глава (relative src/); без неё — верхний уровень. */
  parentRelPath?: string
  /** Вставить после этой главы (relative src/). */
  afterRelPath?: string
}

export interface PageRenameInput {
  relPath: string
  /** Новое отображаемое название в SUMMARY. */
  newTitle?: string
  /** Новое имя файла (без пути). Если задано — файл переименовывается. */
  newFileName?: string
  /** Обновлять ссылки на страницу в других главах. */
  updateLinks?: boolean
}

export interface PageDeleteInput {
  relPath: string
  /** Удалить также файл (в корзину). Иначе только убрать из SUMMARY. */
  deleteFile?: boolean
}

export interface PageMoveInput {
  relPath: string
  /** Новый родитель; null/undefined — верхний уровень. */
  parentRelPath?: string | null
  /** Позиция среди соседей (0-based), если задана. */
  index?: number
  /** Либо просто сдвиг вверх/вниз. */
  direction?: 'up' | 'down'
}

export interface PagePartInput {
  title: string
  /** Вставить после этой главы (relative src/). */
  afterRelPath?: string
}

export interface PageSeparatorInput {
  /** Вставить после этой главы (relative src/). */
  afterRelPath?: string
}

export interface PagesResult {
  book: BookData
  /** Открытая/созданная страница (для create). */
  page?: PageData
  warnings?: string[]
}

export interface PickedImage {
  /** Путь относительно текущей страницы (для Markdown). */
  relativePath: string
  absolutePath: string
}

export interface BookStyleResult {
  changed: boolean
  /** Оформление книги не тронуто: у книги уже есть собственная тема. */
  skipped?: boolean
  reason?: string
  warnings?: string[]
}

export interface BookFolderInfo {
  root: string
  isBook: boolean
  hasBookToml: boolean
  hasSummary: boolean
  missing: string[]
  suggestedTitle: string
  /** Сколько .md-файлов будет включено в оглавление. */
  mdFiles: number
  problem?: string
}

export interface InitializeBookInput {
  title?: string
}

export interface SearchMatch {
  relPath: string
  /** Номер строки с совпадением, начиная с 1. */
  line: number
  /** Короткий фрагмент строки. */
  preview: string
}

export interface AppSettings {
  lastBookPath?: string
  mdbookPath?: string
  /** Какой встроенный mdBook использовать: auto — по книге, или точная версия. */
  mdbookVersion?: MdbookVersionPreference
  autoSaveMs: number
  theme: 'light' | 'dark'
  recentBooks: string[]
}

export type MdbookVersionPreference = 'auto' | '0.5.4' | '0.4.40'

export interface RendererApi {
  openBookDialog(): Promise<BookData | null>
  openBook(root: string): Promise<BookData>
  /** Перечитывает структуру текущей книги без перезапуска сервисов. */
  refreshBook(): Promise<BookData>
  closeBook(): Promise<void>
  readPage(relPath: string): Promise<PageData>
  savePage(relPath: string, text: string, expectedHash: string): Promise<SaveResult>
  writeJournal(relPath: string, text: string): Promise<void>
  clearJournal(relPath: string): Promise<void>
  getRecovery(): Promise<RecoveryItem[]>
  buildBook(): Promise<BuildOutcome>
  startPreview(pageRel: string): Promise<PreviewState>
  refreshPreview(pageRel: string): Promise<PreviewState>
  stopPreview(): Promise<void>
  getPreviewState(): Promise<PreviewState>
  openExternal(url: string): Promise<void>
  revealInFolder(absPath: string): Promise<void>
  /** URL для показа изображения из книги в визуальном редакторе. */
  assetUrl(pageRel: string, src: string): string
  getSettings(): Promise<AppSettings>
  setSettings(patch: Partial<AppSettings>): Promise<AppSettings>
  createPage(input: PageCreateInput): Promise<PagesResult>
  renamePage(input: PageRenameInput): Promise<PagesResult>
  deletePage(input: PageDeleteInput): Promise<PagesResult>
  movePage(input: PageMoveInput): Promise<PagesResult>
  createPart(input: PagePartInput): Promise<PagesResult>
  createSeparator(input: PageSeparatorInput): Promise<PagesResult>
  /** Выбрать изображение с диска и скопировать его в книгу. */
  pickImage(pageRel: string): Promise<PickedImage | null>
  /** Добавить в книгу оформление (центрирование изображений). */
  ensureBookStyle(): Promise<BookStyleResult>
  /** Диалог выбора папки (можно создать новую). */
  chooseBookFolder(): Promise<string | null>
  /** Проверить папку: книга это или её нужно достроить. */
  inspectBookFolder(root: string): Promise<BookFolderInfo>
  /** Создать/досоздать книгу mdBook в папке. */
  initializeBook(root: string, input?: InitializeBookInput): Promise<BookData>
  /** Поиск по всем страницам книги. */
  searchBook(query: string): Promise<SearchMatch[]>
  onPreviewUpdate(cb: (state: PreviewState) => void): () => void
  onBookChanged(cb: (payload: { type: string; relPath?: string }) => void): () => void
}
