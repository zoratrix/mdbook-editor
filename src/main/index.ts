import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import chokidar, { type FSWatcher } from 'chokidar'
import { IPC } from '../shared/ipc'
import type {
  AppSettings,
  BookData,
  BookStyleResult,
  PageCreateInput,
  PageData,
  PageDeleteInput,
  PageMoveInput,
  PagePartInput,
  PageRenameInput,
  PageSeparatorInput,
  PagesResult,
  PickedImage,
  PreviewState,
  RecoveryItem,
  SaveResult,
  SearchMatch
} from '../shared/types'
import { projectService } from './project'
import { pageService } from './pages'
import { importImageIntoBook } from './image-import'
import { searchBook } from './search'
import { ensureBookStyle } from './book-style'
import { initializeBook, inspectBookFolder } from './book-init'
import { installAssetProtocol, registerAssetScheme } from './asset-protocol'
import { getSettings, rememberRecentBook, updateSettings } from './settings'
import { findRecoverable, writeJournal, clearJournal } from './fsutil'
import { isInside } from '../core/paths'
import {
  buildBook,
  disposeMdbook,
  getPreviewState,
  mdbookInfo,
  refreshPreview,
  refreshPreviewAfterSave,
  setPreviewNotifier,
  setupMdbook,
  startPreview,
  stopPreview
} from './mdbook-glue'

let mainWindow: BrowserWindow | null = null
let watcher: FSWatcher | null = null

// ─── Диагностика запуска ────────────────────────────────────────────────────
// Пишем этапы запуска в файл, чтобы можно было понять, почему приложение
// не открылось на чужой машине (окно может не появиться без ошибки).
app.disableHardwareAcceleration()
// На части систем (ограниченные учётные записи, отдельные сборки Windows 10)
// песочница Chromium не стартует. Приложение работает только с локальными
// файлами, поэтому отключаем её и GPU — это делает запуск надёжнее.
app.commandLine.appendSwitch('no-sandbox')
app.commandLine.appendSwitch('disable-gpu')
app.commandLine.appendSwitch('disable-software-rasterizer')
registerAssetScheme()

function startupLogPaths(): string[] {
  const paths: string[] = []
  try {
    const dir = path.join(app.getPath('userData'), 'logs')
    fs.mkdirSync(dir, { recursive: true })
    paths.push(path.join(dir, 'startup.log'))
  } catch {
    /* userData недоступен */
  }
  try {
    paths.push(path.join(path.dirname(app.getPath('exe')), 'startup.log'))
  } catch {
    /* каталог exe недоступен */
  }
  if (!paths.length) paths.push(path.join(process.cwd(), 'startup.log'))
  return paths
}

function startupLogPath(): string {
  return startupLogPaths()[0]!
}

function logStartup(message: string, error?: unknown): void {
  const details =
    error instanceof Error ? `\n${error.stack ?? error.message}` : error ? `\n${String(error)}` : ''
  const line = `${new Date().toISOString()} ${message}${details}\n`
  for (const file of startupLogPaths()) {
    try {
      fs.appendFileSync(file, line, 'utf8')
    } catch {
      /* лог не критичен */
    }
  }
  console.log('[MDBook Editor]', message)
}

process.on('uncaughtException', (error) => {
  logStartup('uncaughtException', error)
  try {
    dialog.showErrorBox(
      'MDBook Editor — ошибка запуска',
      `${error.message}\n\nПодробности: ${startupLogPath()}`
    )
  } catch {
    /* окно ошибки недоступно */
  }
})
process.on('unhandledRejection', (reason) => {
  logStartup('unhandledRejection', reason)
})

logStartup('main module loaded')
logStartup(
  `paths: appPath=${app.getAppPath()} resources=${process.resourcesPath} userData=${app.getPath('userData')}`
)

function send(channel: string, payload?: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload)
  }
}

async function attachBook(root: string): Promise<BookData> {
  const book = projectService.open(root)
  await stopWatcher()
  await disposeMdbook()
  rememberRecentBook(root)
  book.mdbook = await setupMdbook()
  startWatcher(book)
  return book
}

async function stopWatcher(): Promise<void> {
  if (watcher) {
    await watcher.close().catch(() => undefined)
    watcher = null
  }
}

function startWatcher(book: BookData): void {
  const { srcDir, root } = book.config
  const paths = [srcDir, path.join(root, 'book.toml')]
  watcher = chokidar.watch(paths, {
    ignoreInitial: true,
    ignored: (candidate: string) => candidate.includes(`${path.sep}.mdbook-editor${path.sep}`),
    awaitWriteFinish: { stabilityThreshold: 250, pollInterval: 100 }
  })
  watcher.on('all', (event, changed) => {
    if (event === 'addDir' || event === 'unlinkDir') return
    if (changed.includes(`${path.sep}.mdbook-editor${path.sep}`)) return
    const relPath = isInside(srcDir, changed)
      ? path.relative(srcDir, changed).split(path.sep).join('/')
      : undefined
    send(IPC.evBookChanged, { type: event, relPath })
  })
}

function registerIpc(): void {
  ipcMain.handle(IPC.openBookDialog, async (): Promise<BookData | null> => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: 'Открыть книгу mdBook',
      properties: ['openDirectory'],
      buttonLabel: 'Открыть книгу'
    })
    if (result.canceled || !result.filePaths[0]) return null
    return attachBook(result.filePaths[0])
  })

  ipcMain.handle(IPC.openBook, async (_event, root: string): Promise<BookData> => {
    if (typeof root !== 'string' || !root) throw new Error('Не указан путь к книге')
    return attachBook(root)
  })

  ipcMain.handle(IPC.chooseBookFolder, async (): Promise<string | null> => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: 'Выберите папку для книги mdBook',
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: 'Выбрать папку'
    })
    if (result.canceled || !result.filePaths[0]) return null
    return result.filePaths[0]
  })

  ipcMain.handle(IPC.inspectBookFolder, async (_event, root: string) =>
    inspectBookFolder(root)
  )

  ipcMain.handle(
    IPC.initializeBook,
    async (_event, root: string, input?: { title?: string }): Promise<BookData> => {
      await initializeBook(root, input ?? {})
      return attachBook(root)
    }
  )

  ipcMain.handle(IPC.refreshBook, async (): Promise<BookData> => {
    if (!projectService.current) throw new Error('Книга не открыта')
    const book = projectService.reloadBook()
    try {
      book.mdbook = await mdbookInfo()
    } catch {
      /* сведения о mdBook не критичны */
    }
    return book
  })

  ipcMain.handle(IPC.closeBook, async (): Promise<void> => {
    await stopWatcher()
    await stopPreview()
    await disposeMdbook()
    projectService.close()
  })

  ipcMain.handle(IPC.readPage, async (_event, relPath: string): Promise<PageData> => {
    return projectService.readPage(relPath)
  })

  ipcMain.handle(
    IPC.savePage,
    async (_event, relPath: string, text: string, expectedHash: string): Promise<SaveResult> => {
      if (typeof text !== 'string') throw new Error('Некорректные данные страницы')
      const result = await projectService.savePage(relPath, text, expectedHash)
      if (result.ok) {
        await pageService.syncTitleFromContent(relPath, text).catch(() => false)
        refreshPreviewAfterSave(relPath)
      }
      return result
    }
  )

  ipcMain.handle(IPC.writeJournal, async (_event, relPath: string, text: string): Promise<void> => {
    const config = projectService.current
    if (!config) return
    if (typeof relPath !== 'string' || typeof text !== 'string') return
    // Не даём журналу расти бесконечно: обновляем не чаще, чем раз в 2 секунды.
    const key = `${config.root}:${relPath}`
    const now = Date.now()
    const last = journalTimes.get(key) ?? 0
    if (now - last < 2000) return
    journalTimes.set(key, now)
    await writeJournal(config.root, relPath, text, '')
  })

  ipcMain.handle(IPC.clearJournal, async (_event, relPath: string): Promise<void> => {
    const config = projectService.current
    if (config) await clearJournal(config.root, relPath)
  })

  ipcMain.handle(IPC.getRecovery, async (): Promise<RecoveryItem[]> => {
    const config = projectService.current
    if (!config) return []
    const items = await findRecoverable(config.root, config.srcDir)
    return items.map((item) => ({
      relPath: item.relPath,
      text: item.text,
      savedAt: item.savedAt
    }))
  })

  ipcMain.handle(IPC.buildBook, async () => buildBook())

  ipcMain.handle(IPC.startPreview, async (_event, pageRel: string): Promise<PreviewState> => {
    return startPreview(pageRel)
  })

  ipcMain.handle(IPC.refreshPreview, async (_event, pageRel: string): Promise<PreviewState> => {
    return refreshPreview(pageRel)
  })

  ipcMain.handle(IPC.stopPreview, async (): Promise<void> => stopPreview())
  ipcMain.handle(IPC.getPreviewState, async (): Promise<PreviewState> => getPreviewState())

  ipcMain.handle(IPC.openExternal, async (_event, url: string): Promise<void> => {
    if (typeof url !== 'string' || !/^(https?:|mailto:)/i.test(url)) {
      throw new Error('Недопустимая ссылка')
    }
    await shell.openExternal(url)
  })

  ipcMain.handle(IPC.revealInFolder, async (_event, absPath: string): Promise<void> => {
    const config = projectService.current
    if (!config || typeof absPath !== 'string' || !isInside(config.root, absPath)) {
      throw new Error('Путь находится вне книги')
    }
    shell.showItemInFolder(absPath)
  })

  ipcMain.handle(IPC.getSettings, async (): Promise<AppSettings> => getSettings())
  ipcMain.handle(
    IPC.setSettings,
    async (_event, patch: Partial<AppSettings>): Promise<AppSettings> => updateSettings(patch)
  )

  ipcMain.handle(
    IPC.createPage,
    async (_event, input: PageCreateInput): Promise<PagesResult> =>
      pageResultAfterOperation(await pageService.createPage(input))
  )
  ipcMain.handle(
    IPC.renamePage,
    async (_event, input: PageRenameInput): Promise<PagesResult> =>
      pageResultAfterOperation(await pageService.renamePage(input))
  )
  ipcMain.handle(
    IPC.deletePage,
    async (_event, input: PageDeleteInput): Promise<PagesResult> =>
      pageResultAfterOperation(await pageService.deletePage(input))
  )
  ipcMain.handle(
    IPC.movePage,
    async (_event, input: PageMoveInput): Promise<PagesResult> =>
      pageResultAfterOperation(await pageService.movePage(input))
  )
  ipcMain.handle(
    IPC.createPart,
    async (_event, input: PagePartInput): Promise<PagesResult> =>
      pageResultAfterOperation(await pageService.createPart(input))
  )
  ipcMain.handle(
    IPC.createSeparator,
    async (_event, input: PageSeparatorInput): Promise<PagesResult> =>
      pageResultAfterOperation(await pageService.createSeparator(input))
  )
  ipcMain.handle(
    IPC.pickImage,
    async (_event, pageRel: string): Promise<PickedImage | null> => {
      const config = projectService.current
      if (!config) throw new Error('Книга не открыта')
      const result = await dialog.showOpenDialog(mainWindow!, {
        title: 'Выберите изображение',
        properties: ['openFile'],
        filters: [
          {
            name: 'Изображения',
            extensions: ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'avif', 'bmp']
          }
        ]
      })
      if (result.canceled || !result.filePaths[0]) return null
      return importImageIntoBook(config.srcDir, pageRel, result.filePaths[0])
    }
  )
  ipcMain.handle(
    IPC.searchBook,
    async (_event, query: string): Promise<SearchMatch[]> => {
      const config = projectService.current
      if (!config) return []
      return searchBook(config.srcDir, query)
    }
  )
  ipcMain.handle(IPC.ensureBookStyle, async (): Promise<BookStyleResult> => ensureBookStyle())
}

async function pageResultAfterOperation(result: PagesResult): Promise<PagesResult> {
  try {
    result.book.mdbook = await mdbookInfo()
    refreshPreviewAfterSave('SUMMARY.md')
  } catch {
    /* сведения о mdBook не критичны */
  }
  return result
}

const journalTimes = new Map<string, number>()

function createWindow(): void {
  logStartup('creating BrowserWindow')
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    title: 'MDBook Editor',
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  logStartup('BrowserWindow created')

  mainWindow.once('ready-to-show', () => {
    logStartup('ready-to-show')
    mainWindow?.show()
  })
  // Если по какой-то причине ready-to-show не пришёл — показываем окно сами.
  const showTimer = setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      logStartup('fallback: forcing window show')
      mainWindow.show()
    }
  }, 2500)
  mainWindow.on('closed', () => {
    clearTimeout(showTimer)
    logStartup('window closed')
  })

  mainWindow.webContents.on('did-finish-load', () => logStartup('renderer did-finish-load'))
  mainWindow.webContents.on('did-fail-load', (_event, code, description, url) => {
    logStartup(`renderer did-fail-load ${code} ${description} ${url}`)
    try {
      dialog.showErrorBox(
        'MDBook Editor — ошибка интерфейса',
        `Не удалось загрузить интерфейс (${code} ${description}).\n${url}\n\n` +
          `Подробности: ${startupLogPath()}`
      )
    } catch {
      /* ignore */
    }
  })
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    logStartup(`renderer gone: ${details.reason} exitCode=${details.exitCode}`)
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault())

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  const target = devUrl ?? path.join(__dirname, '../renderer/index.html')
  logStartup(`loading renderer: ${target}`)
  if (devUrl) {
    void mainWindow.loadURL(devUrl)
  } else {
    void mainWindow.loadFile(target)
  }
}

function buildMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'Файл',
      submenu: [
        {
          label: 'Открыть книгу…',
          accelerator: 'CmdOrCtrl+O',
          click: () => {
            void (async () => {
              const result = await dialog.showOpenDialog(mainWindow!, {
                title: 'Открыть книгу mdBook',
                properties: ['openDirectory'],
                buttonLabel: 'Открыть книгу'
              })
              if (result.canceled || !result.filePaths[0]) return
              try {
                const book = await attachBook(result.filePaths[0])
                send(IPC.evBookChanged, { type: 'book-opened', book })
              } catch (error) {
                dialog.showErrorBox(
                  'Не удалось открыть книгу',
                  error instanceof Error ? error.message : String(error)
                )
              }
            })()
          }
        },
        { type: 'separator' },
        { role: 'quit', label: 'Выход' }
      ]
    },
    {
      label: 'Вид',
      submenu: [
        { role: 'reload', label: 'Перезагрузить' },
        { role: 'toggleDevTools', label: 'Инструменты разработчика' },
        { type: 'separator' },
        { role: 'resetZoom', label: 'Обычный масштаб' },
        { role: 'zoomIn', label: 'Увеличить' },
        { role: 'zoomOut', label: 'Уменьшить' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Полный экран' }
      ]
    },
    {
      label: 'Справка',
      submenu: [
        {
          label: 'О программе',
          click: () => {
            dialog.showMessageBox(mainWindow!, {
              type: 'info',
              title: 'MDBook Editor',
              message: 'MDBook Editor',
              detail:
                'Локальный визуальный редактор учебников mdBook.\n' +
                `Версия ${app.getVersion()}\n\nРаботает офлайн. Предпросмотр — настоящий mdBook.`
            })
          }
        }
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

app.whenReady().then(async () => {
  try {
    logStartup(`app ready, version=${app.getVersion()}, electron=${process.versions.electron}, chrome=${process.versions.chrome}`)
    installAssetProtocol()
    app.setAppUserModelId('ru.mdbook.editor')
    app.setName('MDBook Editor')
    Menu.setApplicationMenu(null)
    setPreviewNotifier((state) => send(IPC.evPreviewUpdate, state))
    registerIpc()
    logStartup('IPC registered')
    buildMenu()
    logStartup('menu built')
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
    app.on('render-process-gone', (_event, contents, details) => {
      logStartup(`render-process-gone ${contents.getType?.() ?? ''} ${details.reason} ${details.exitCode}`)
    })
  } catch (error) {
    logStartup('startup failed', error)
    try {
      dialog.showErrorBox(
        'MDBook Editor — не удалось запустить',
        `${error instanceof Error ? error.message : String(error)}\n\n` +
          `Подробности: ${startupLogPath()}`
      )
    } catch {
      /* ignore */
    }
    app.exit(1)
  }
})

app.on('window-all-closed', () => {
  void disposeMdbook().finally(() => {
    if (process.platform !== 'darwin') app.quit()
  })
})

app.on('before-quit', () => {
  void disposeMdbook()
})
