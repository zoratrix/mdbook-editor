import path from 'node:path'
import { app } from 'electron'
import type {
  BuildError,
  BuildOutcome,
  MdBookInfo,
  PreviewState
} from '../shared/types'
import {
  buildBook as runMdbookBuild,
  hasErrorSeverity,
  PreviewService,
  resolveMdbook,
  toMdBookInfo,
  type MdBookResolution
} from './mdbook'
import { projectService } from './project'
import { getSettings } from './settings'
import { preferredMdbookVersion } from './mdbook/book-version'

let resolution: MdBookResolution | null = null
let preview: PreviewService | null = null
let previewNotifier: (state: PreviewState) => void = () => undefined
let lastBuildLog = ''

export function setPreviewNotifier(notifier: (state: PreviewState) => void): void {
  previewNotifier = notifier
}

function devRoot(): string {
  return app.getAppPath()
}

function locateOptions(): {
  projectRoot: string
  resourcesPath: string
  extraDirs: string[]
} {
  return {
    projectRoot: devRoot(),
    resourcesPath: process.resourcesPath,
    extraDirs: [
      path.join(devRoot(), 'tools', 'mdbook-0.4.40'),
      path.join(devRoot(), 'resources', 'mdbook')
    ]
  }
}

/** Определяет mdBook для открытой книги и создаёт сервис предпросмотра. */
export async function setupMdbook(): Promise<MdBookInfo> {
  const config = projectService.current
  if (!config) return { found: false, error: 'Книга не открыта' }

  await disposeMdbook()
  const settings = getSettings()
  const options = locateOptions()
  const preferred = preferredMdbookVersion(config.root, settings.mdbookVersion)
  resolution = await resolveMdbook(settings.mdbookPath, {
    ...options,
    preferredVersion: preferred
  })
  if (!resolution.found && !settings.mdbookPath?.trim()) {
    // Нужной версии нет в этой сборке (например, в dev-режиме скачан один
    // бинарник) — берём тот mdBook, который есть. Явный путь из настроек
    // не подменяем: его выбрал пользователь.
    resolution = await resolveMdbook(settings.mdbookPath, options)
  }
  if (!resolution.found || !resolution.path) {
    resolution = {
      ...resolution,
      error:
        resolution.error ??
        'mdBook не найден. Установите mdBook 0.5.4 (или 0.4.40) или укажите путь в настройках.'
    }
    return toMdBookInfo(resolution)
  }

  try {
    preview = new PreviewService({
      bookRoot: config.root,
      srcDir: config.srcDir,
      mdbook: resolution.path,
      listPages: () => projectService.listPages(),
      onUpdate: (state) => previewNotifier(state)
    })
  } catch (error) {
    preview = null
    return {
      found: true,
      path: resolution.path,
      version: resolution.version,
      bundled: resolution.bundled,
      error: error instanceof Error ? error.message : String(error)
    }
  }

  return toMdBookInfo(resolution)
}

export async function mdbookInfo(): Promise<MdBookInfo> {
  if (!resolution) {
    return setupMdbook()
  }
  return toMdBookInfo(resolution)
}

function toBuildOutcome(result: Awaited<ReturnType<typeof runMdbookBuild>>): BuildOutcome {
  const errors: BuildError[] = result.errors.map((error) => ({
    file: error.file,
    line: error.line,
    column: error.column,
    message: error.humanMessage ?? error.message,
    raw: error.raw
  }))
  lastBuildLog = result.log
  return {
    ok: result.code === 0 && !hasErrorSeverity(result.errors),
    code: result.code,
    log: result.log,
    errors,
    durationMs: result.durationMs
  }
}

function missingPagesOutcome(missing: string[]): BuildOutcome {
  const log = [
    'Сборка отменена: в SUMMARY.md есть страницы, которых нет в книге.',
    'mdBook 0.4 при сборке создал бы их автоматически, поэтому приложение',
    'не запускает сборку, чтобы не менять исходники.',
    '',
    ...missing.map((page) => `  • ${page}`),
    '',
    'Создайте эти страницы или исправьте SUMMARY.md.'
  ].join('\n')
  return {
    ok: false,
    code: -1,
    log,
    errors: missing.map((page) => ({
      file: page,
      message: `Нет файла страницы: ${page}`,
      raw: page
    })),
    durationMs: 0
  }
}

/** Сборка книги в стандартный каталог (book/ по умолчанию). */
export async function buildBook(): Promise<BuildOutcome> {
  const config = projectService.current
  if (!config) {
    return {
      ok: false,
      code: -1,
      log: 'Книга не открыта',
      errors: [{ message: 'Книга не открыта', raw: '' }],
      durationMs: 0
    }
  }
  const info = await mdbookInfo()
  if (!info.found || !info.path) {
    return {
      ok: false,
      code: -1,
      log: info.error ?? 'mdBook не найден',
      errors: [{ message: info.error ?? 'mdBook не найден', raw: '' }],
      durationMs: 0
    }
  }
  const validation = projectService.validatePages()
  if (!validation.ok) return missingPagesOutcome(validation.missing)

  const result = await runMdbookBuild({
    bookRoot: config.root,
    exe: info.path
  })
  return toBuildOutcome(result)
}

export async function startPreview(pageRel: string): Promise<PreviewState> {
  if (!preview) {
    const info = await setupMdbook()
    if (!info.found) {
      return {
        open: false,
        building: false,
        error: info.error ?? 'mdBook не найден'
      }
    }
  }
  if (!preview) {
    return { open: false, building: false, error: 'Предпросмотр недоступен' }
  }
  return preview.start(pageRel)
}

export async function refreshPreview(pageRel: string): Promise<PreviewState> {
  if (!preview) return { open: false, building: false, error: 'Предпросмотр не запущен' }
  return preview.refresh(pageRel)
}

/** Обновляет предпросмотр после автосохранения, если он открыт. */
export function refreshPreviewAfterSave(pageRel: string): void {
  if (!preview) return
  const state = preview.getState()
  if (!state.open) return
  void preview.refresh(state.page ?? pageRel).catch(() => undefined)
}

export async function stopPreview(): Promise<void> {
  if (preview) await preview.stop()
}

export async function getPreviewState(): Promise<PreviewState> {
  if (!preview) return { open: false, building: false }
  return preview.getState()
}

export function getLastBuildLog(): string {
  return lastBuildLog
}

export async function disposeMdbook(): Promise<void> {
  if (preview) {
    await preview.stop().catch(() => undefined)
    preview = null
  }
  resolution = null
}
