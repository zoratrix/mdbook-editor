// Настройки браузерной версии: JSON в %APPDATA%\MDBook Editor\settings.json.
// Не зависит от electron (в отличие от src/main/settings.ts).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { AppSettings } from '../shared/types'

export const DEFAULT_SETTINGS: AppSettings = {
  autoSaveMs: 800,
  theme: 'light',
  mdbookVersion: 'auto',
  recentBooks: []
}

/** Каталог данных приложения вне книги (по умолчанию %APPDATA%\MDBook Editor). */
export function resolveAppDataDir(): string {
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
  return path.join(appData, 'MDBook Editor')
}

export class SettingsStore {
  private readonly file: string
  private cache: AppSettings | null = null

  constructor(private readonly dir: string, private readonly log: (message: string) => void) {
    this.file = path.join(dir, 'settings.json')
  }

  get filePath(): string {
    return this.file
  }

  get(): AppSettings {
    if (this.cache) return this.cache
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<AppSettings>
      this.cache = {
        ...DEFAULT_SETTINGS,
        ...data,
        recentBooks: Array.isArray(data.recentBooks) ? data.recentBooks.filter((p) => typeof p === 'string') : []
      }
    } catch {
      this.cache = { ...DEFAULT_SETTINGS }
    }
    return this.cache
  }

  update(patch: Partial<AppSettings>): AppSettings {
    const current = this.get()
    this.cache = {
      ...current,
      ...patch,
      recentBooks: patch.recentBooks ?? current.recentBooks
    }
    this.persist()
    return this.cache
  }

  rememberRecentBook(bookRoot: string): void {
    const current = this.get()
    const recent = [bookRoot, ...current.recentBooks.filter((p) => p !== bookRoot)].slice(0, 12)
    this.update({ lastBookPath: bookRoot, recentBooks: recent })
  }

  private persist(): void {
    if (!this.cache) return
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      fs.writeFileSync(this.file, JSON.stringify(this.cache, null, 2), 'utf8')
    } catch (error) {
      this.log(
        `settings: не удалось сохранить ${this.file}: ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }
}
