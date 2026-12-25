import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import type { AppSettings } from '../shared/types'

const DEFAULT_SETTINGS: AppSettings = {
  autoSaveMs: 800,
  theme: 'light',
  mdbookVersion: 'auto',
  recentBooks: []
}

function settingsFile(): string {
  return path.join(app.getPath('userData'), 'settings.json')
}

let cache: AppSettings | null = null

export function getSettings(): AppSettings {
  if (cache) return cache
  try {
    const data = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) as Partial<AppSettings>
    cache = {
      ...DEFAULT_SETTINGS,
      ...data,
      recentBooks: Array.isArray(data.recentBooks) ? data.recentBooks : []
    }
  } catch {
    cache = { ...DEFAULT_SETTINGS }
  }
  return cache
}

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const current = getSettings()
  cache = {
    ...current,
    ...patch,
    recentBooks: patch.recentBooks ?? current.recentBooks
  }
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true })
  fs.writeFileSync(settingsFile(), JSON.stringify(cache, null, 2), 'utf8')
  return cache
}

export function rememberRecentBook(bookRoot: string): void {
  const current = getSettings()
  const recent = [bookRoot, ...current.recentBooks.filter((p) => p !== bookRoot)].slice(0, 12)
  updateSettings({ lastBookPath: bookRoot, recentBooks: recent })
}
