import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/ipc'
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
} from '../shared/types'

const api: RendererApi = {
  openBookDialog: () => ipcRenderer.invoke(IPC.openBookDialog) as Promise<BookData | null>,
  openBook: (root: string) => ipcRenderer.invoke(IPC.openBook, root) as Promise<BookData>,
  refreshBook: () => ipcRenderer.invoke(IPC.refreshBook) as Promise<BookData>,
  closeBook: () => ipcRenderer.invoke(IPC.closeBook) as Promise<void>,
  readPage: (relPath: string) => ipcRenderer.invoke(IPC.readPage, relPath) as Promise<PageData>,
  savePage: (relPath: string, text: string, expectedHash: string) =>
    ipcRenderer.invoke(IPC.savePage, relPath, text, expectedHash) as Promise<SaveResult>,
  writeJournal: (relPath: string, text: string) =>
    ipcRenderer.invoke(IPC.writeJournal, relPath, text) as Promise<void>,
  clearJournal: (relPath: string) => ipcRenderer.invoke(IPC.clearJournal, relPath) as Promise<void>,
  getRecovery: () => ipcRenderer.invoke(IPC.getRecovery) as Promise<RecoveryItem[]>,
  buildBook: () => ipcRenderer.invoke(IPC.buildBook) as Promise<BuildOutcome>,
  startPreview: (pageRel: string) =>
    ipcRenderer.invoke(IPC.startPreview, pageRel) as Promise<PreviewState>,
  refreshPreview: (pageRel: string) =>
    ipcRenderer.invoke(IPC.refreshPreview, pageRel) as Promise<PreviewState>,
  stopPreview: () => ipcRenderer.invoke(IPC.stopPreview) as Promise<void>,
  getPreviewState: () => ipcRenderer.invoke(IPC.getPreviewState) as Promise<PreviewState>,
  openExternal: (url: string) => ipcRenderer.invoke(IPC.openExternal, url) as Promise<void>,
  revealInFolder: (absPath: string) =>
    ipcRenderer.invoke(IPC.revealInFolder, absPath) as Promise<void>,
  assetUrl: (pageRel: string, src: string) =>
    `book-asset://local/?page=${encodeURIComponent(pageRel)}&src=${encodeURIComponent(src)}`,
  getSettings: () => ipcRenderer.invoke(IPC.getSettings) as Promise<AppSettings>,
  setSettings: (patch: Partial<AppSettings>) =>
    ipcRenderer.invoke(IPC.setSettings, patch) as Promise<AppSettings>,
  createPage: (input: PageCreateInput) =>
    ipcRenderer.invoke(IPC.createPage, input) as Promise<PagesResult>,
  renamePage: (input: PageRenameInput) =>
    ipcRenderer.invoke(IPC.renamePage, input) as Promise<PagesResult>,
  deletePage: (input: PageDeleteInput) =>
    ipcRenderer.invoke(IPC.deletePage, input) as Promise<PagesResult>,
  movePage: (input: PageMoveInput) =>
    ipcRenderer.invoke(IPC.movePage, input) as Promise<PagesResult>,
  createPart: (input: PagePartInput) =>
    ipcRenderer.invoke(IPC.createPart, input) as Promise<PagesResult>,
  createSeparator: (input: PageSeparatorInput) =>
    ipcRenderer.invoke(IPC.createSeparator, input) as Promise<PagesResult>,
  pickImage: (pageRel: string) =>
    ipcRenderer.invoke(IPC.pickImage, pageRel) as Promise<PickedImage | null>,
  ensureBookStyle: () => ipcRenderer.invoke(IPC.ensureBookStyle) as Promise<BookStyleResult>,
  chooseBookFolder: () =>
    ipcRenderer.invoke(IPC.chooseBookFolder) as Promise<string | null>,
  inspectBookFolder: (root: string) =>
    ipcRenderer.invoke(IPC.inspectBookFolder, root) as Promise<BookFolderInfo>,
  initializeBook: (root: string, input?: InitializeBookInput) =>
    ipcRenderer.invoke(IPC.initializeBook, root, input) as Promise<BookData>,
  searchBook: (query: string) =>
    ipcRenderer.invoke(IPC.searchBook, query) as Promise<SearchMatch[]>,
  onPreviewUpdate: (cb: (state: PreviewState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: PreviewState): void => cb(state)
    ipcRenderer.on(IPC.evPreviewUpdate, listener)
    return () => ipcRenderer.removeListener(IPC.evPreviewUpdate, listener)
  },
  onBookChanged: (cb: (payload: { type: string; relPath?: string }) => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: { type: string; relPath?: string }
    ): void => cb(payload)
    ipcRenderer.on(IPC.evBookChanged, listener)
    return () => ipcRenderer.removeListener(IPC.evBookChanged, listener)
  }
}

contextBridge.exposeInMainWorld('api', api)
