// Поиск исполняемого файла mdBook.
//
// Порядок: явный путь из настроек -> встроенный (resources/mdbook) ->
// PATH -> типовые места установки. Затем версия (кэшируется).
//
// Модуль намеренно не импортирует electron: пути к ресурсам передаются через
// process.resourcesPath (который Electron выставляет сам) и через параметры.

import { spawn } from 'node:child_process'
import { promises as fs, statSync } from 'node:fs'
import path from 'node:path'
import type { MdBookInfo } from '../../shared/types'
import { MDBOOK_VERSIONS } from './book-version'

export interface MdBookResolution {
  /** Удалось ли найти исполняемый файл. */
  found: boolean
  /** Абсолютный путь к mdbook.exe (если found). */
  path?: string
  /** Версия без префикса, например "0.4.40". */
  version?: string
  /** true, если используется копия, поставляемая вместе с приложением. */
  bundled: boolean
  /** Откуда взят бинарник. */
  source?: 'settings' | 'bundled' | 'path' | 'common'
  /** Текст ошибки, если mdBook не найден или путь из настроек не сработал. */
  error?: string
}

export interface ResolveMdbookOptions {
  /** Корень проекта (dev-режим), например C:\...\mdbook-editor. */
  projectRoot?: string
  /** Каталог resources (packaged). По умолчанию process.resourcesPath. */
  resourcesPath?: string
  /** Дополнительные каталоги для поиска (в начало списка). */
  extraDirs?: string[]
  /**
   * Версия, которую искать первой (например, 0.5.4 для книги с новой темой).
   * Если она не найдена, resolveMdbook вернёт found: false — вызывающий код
   * может повторить поиск без предпочтения.
   */
  preferredVersion?: string
}

/** Приводит результат поиска к общему типу MdBookInfo (для IPC/UI). */
export function toMdBookInfo(resolution: MdBookResolution): MdBookInfo {
  return {
    found: resolution.found,
    version: resolution.version,
    path: resolution.path,
    bundled: resolution.bundled,
    error: resolution.error
  }
}

const VERSION_TIMEOUT_MS = 5_000
const WIN = process.platform === 'win32'

const versionCache = new Map<string, string | undefined>()

/** Сбрасывает кэш версий (для тестов и после смены настроек). */
export function clearVersionCache(): void {
  versionCache.clear()
}

/** Разбирает вывод `mdbook --version` ("mdbook v0.4.40"). */
export function parseVersionOutput(text: string): string | undefined {
  const match = text.match(/mdbook\s+v?(\d+\.\d+\.\d+)/i)
  return match ? match[1] : undefined
}

/**
 * Возвращает версию mdbook.exe или undefined, если запустить не удалось.
 * Результат кэшируется по пути. Таймаут — 5 секунд.
 */
export async function getVersion(exePath: string): Promise<string | undefined> {
  const key = normalizeKey(exePath)
  if (versionCache.has(key)) return versionCache.get(key)

  const version = await runVersionProbe(exePath)
  versionCache.set(key, version)
  return version
}

function runVersionProbe(exePath: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    let settled = false
    let stdout = ''
    let stderr = ''

    const finish = (value: string | undefined): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }

    let child: ReturnType<typeof spawn>
    try {
      child = spawn(exePath, ['--version'], {
        windowsHide: true,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe']
      })
    } catch {
      resolve(undefined)
      return
    }

    const timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        // ignore
      }
      finish(undefined)
    }, VERSION_TIMEOUT_MS)

    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk
    })
    child.stderr?.on('data', (chunk: string) => {
      stderr += chunk
    })
    child.once('error', () => finish(undefined))
    child.once('close', () => finish(parseVersionOutput(stdout) ?? parseVersionOutput(stderr)))
  })
}

/** Ищет mdBook по всем известным местам. */
export async function resolveMdbook(
  settingsPath?: string,
  options: ResolveMdbookOptions = {}
): Promise<MdBookResolution> {
  const attempts: string[] = []
  const requested = settingsPath?.trim()

  if (requested) {
    const exe = await toExecutableFile(requested)
    if (exe) {
      return resolution(exe, 'settings', false)
    }
    attempts.push(`${requested} (путь из настроек)`)
  }

  const preferred = options.preferredVersion?.trim() || undefined
  const candidates: Array<{ exe: string; source: MdBookResolution['source']; bundled: boolean }> = []

  for (const bundled of bundledCandidates(options)) {
    candidates.push({ exe: bundled, source: 'bundled', bundled: true })
  }
  for (const dir of options.extraDirs ?? []) {
    candidates.push({ exe: path.join(dir, 'mdbook.exe'), source: 'common', bundled: false })
  }
  const pathExe = findOnPath('mdbook')
  if (pathExe) candidates.push({ exe: pathExe, source: 'path', bundled: false })
  for (const candidate of typicalLocations()) {
    candidates.push({ exe: candidate, source: 'common', bundled: false })
  }

  const seen = new Set<string>()
  let fallback: MdBookResolution | undefined
  for (const candidate of candidates) {
    const key = normalizeKey(candidate.exe)
    if (seen.has(key)) continue
    seen.add(key)
    attempts.push(candidate.exe)
    if (!(await isFile(candidate.exe))) continue
    const version = await getVersion(candidate.exe)
    const found: MdBookResolution = {
      found: true,
      path: candidate.exe,
      version,
      bundled: candidate.bundled,
      source: candidate.source
    }
    if (!preferred || version === preferred) return found
    if (!fallback) fallback = found
  }

  const details = dedupe(attempts).slice(0, 8).join('; ')
  if (preferred) {
    return {
      found: false,
      bundled: false,
      error:
        `mdBook ${preferred} не найден. Проверены: ${details}. ` +
        (fallback?.version ? `Есть mdBook ${fallback.version}. ` : '') +
        'Выберите другую версию в строке состояния или укажите путь к mdbook.exe в настройках.'
    }
  }
  return {
    found: false,
    bundled: false,
    error:
      `mdBook не найден. Проверены: ${details}. ` +
      'Укажите путь к mdbook.exe в настройках или установите mdBook.'
  }
}

async function resolution(
  exe: string,
  source: MdBookResolution['source'],
  bundled: boolean
): Promise<MdBookResolution> {
  const version = await getVersion(exe)
  return { found: true, path: exe, version, bundled, source }
}

/** Каталоги, где может лежать встроенный бинарник (в порядке приоритета). */
function bundledCandidates(options: ResolveMdbookOptions): string[] {
  const result: string[] = []
  const resources = options.resourcesPath ?? readResourcesPath()
  if (resources) {
    for (const version of MDBOOK_VERSIONS) {
      result.push(path.join(resources, 'mdbook', version, 'mdbook.exe'))
      result.push(path.join(resources, `mdbook-${version}`, 'mdbook.exe'))
    }
    // Старая однофайловая раскладка resources/mdbook/mdbook.exe.
    result.push(path.join(resources, 'mdbook', 'mdbook.exe'))
  }

  const roots = new Set<string>()
  if (options.projectRoot) roots.add(path.resolve(options.projectRoot))
  roots.add(process.cwd())
  // out/main/index.js -> корень проекта (dev-сборка electron-vite).
  const dirname = typeof __dirname === 'string' ? __dirname : undefined
  if (dirname) roots.add(path.resolve(dirname, '..', '..'))

  for (const root of roots) {
    for (const version of MDBOOK_VERSIONS) {
      result.push(path.join(root, 'resources', 'mdbook', version, 'mdbook.exe'))
      result.push(path.join(root, 'tools', `mdbook-${version}`, 'mdbook.exe'))
    }
    result.push(path.join(root, 'resources', 'mdbook', 'mdbook.exe'))
  }
  return dedupe(result)
}

function readResourcesPath(): string | undefined {
  const value = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

/** Возвращает файл-исполняемый файл по пути (сам файл или mdbook.exe в папке). */
async function toExecutableFile(value: string): Promise<string | undefined> {
  const absolute = path.resolve(value)
  if (await isFile(absolute)) return absolute
  const withExe = path.join(absolute, 'mdbook.exe')
  if (await isFile(withExe)) return withExe
  return undefined
}

function findOnPath(name: string): string | undefined {
  const rawPath = process.env.PATH ?? process.env.Path ?? ''
  const dirs = rawPath
    .split(path.delimiter)
    .map((dir) => dir.replace(/^"|"$/g, '').trim())
    .filter(Boolean)
  const names = WIN ? [`${name}.exe`, `${name}.cmd`, name] : [name]
  for (const dir of dirs) {
    for (const candidateName of names) {
      const candidate = path.join(dir, candidateName)
      if (isFileSync(candidate)) return candidate
    }
  }
  return undefined
}

function typicalLocations(): string[] {
  const home = process.env.USERPROFILE ?? process.env.HOME ?? ''
  const localAppData = process.env.LOCALAPPDATA ?? ''
  const programData = process.env.ProgramData ?? 'C:\\ProgramData'
  if (WIN) {
    return dedupe([
      home ? path.join(home, '.cargo', 'bin', 'mdbook.exe') : '',
      localAppData ? path.join(localAppData, 'Programs', 'mdbook', 'mdbook.exe') : '',
      localAppData ? path.join(localAppData, 'Microsoft', 'WinGet', 'Links', 'mdbook.exe') : '',
      path.join(programData, 'chocolatey', 'bin', 'mdbook.exe'),
      home ? path.join(home, 'scoop', 'shims', 'mdbook.exe') : '',
      'C:\\Program Files\\mdbook\\mdbook.exe'
    ])
  }
  return ['/usr/local/bin/mdbook', '/usr/bin/mdbook', home ? path.join(home, '.cargo', 'bin', 'mdbook') : '']
}

async function isFile(filePath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(filePath)
    return stat.isFile()
  } catch {
    return false
  }
}

function isFileSync(filePath: string): boolean {
  try {
    // Синхронно — PATH-поиск вызывается редко и должен быть простым.
    return statSync(filePath).isFile()
  } catch {
    return false
  }
}

function normalizeKey(value: string): string {
  const resolved = path.resolve(value)
  return WIN ? resolved.toLowerCase() : resolved
}

function dedupe(values: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    if (!value) continue
    const key = normalizeKey(value)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(value)
  }
  return result
}
