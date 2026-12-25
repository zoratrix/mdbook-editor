// mdBook для браузерной версии: поиск бинарника, сборка книги и предпросмотр
// (переиспользует сервисы src/main/mdbook, не зависящие от electron).
import path from 'node:path'
import {
  buildBook as runMdbookBuild,
  hasErrorSeverity,
  PreviewService,
  resolveMdbook,
  toMdBookInfo,
  type MdBookResolution,
  type ResolveMdbookOptions
} from '../main/mdbook'
import { projectService } from '../main/project'
import { preferredMdbookVersion } from '../main/mdbook/book-version'
import type { BuildError, BuildOutcome, MdBookInfo, PreviewState } from '../shared/types'
import type { SettingsStore } from './settings'

export class MdbookManager {
  private resolution: MdBookResolution | null = null
  private preview: PreviewService | null = null

  constructor(
    private readonly appRoot: string,
    private readonly settings: SettingsStore,
    private readonly emitPreview: (state: PreviewState) => void,
    private readonly log: (message: string) => void
  ) {}

  private locateOptions(): ResolveMdbookOptions {
    return {
      projectRoot: this.appRoot,
      resourcesPath: path.join(this.appRoot, 'resources'),
      extraDirs: [
        path.join(this.appRoot, 'resources', 'mdbook'),
        // dev-запуск: webapp рядом с корнем проекта (tools/mdbook)
        path.join(this.appRoot, '..', 'tools', 'mdbook-0.4.40'),
        path.join(this.appRoot, '..', 'tools', 'mdbook')
      ]
    }
  }

  /** Определяет mdBook для открытой книги и создаёт сервис предпросмотра. */
  async setup(): Promise<MdBookInfo> {
    const config = projectService.current
    if (!config) return { found: false, error: 'Книга не открыта' }

    await this.dispose()
    try {
      const settings = this.settings.get()
      const options = this.locateOptions()
      this.resolution = await resolveMdbook(settings.mdbookPath, {
        ...options,
        preferredVersion: preferredMdbookVersion(config.root, settings.mdbookVersion)
      })
      if (!this.resolution.found && !settings.mdbookPath?.trim()) {
        this.resolution = await resolveMdbook(settings.mdbookPath, options)
      }
    } catch (error) {
      this.log(`mdbook: ошибка поиска: ${error instanceof Error ? error.message : String(error)}`)
      this.resolution = {
        found: false,
        bundled: false,
        error: error instanceof Error ? error.message : String(error)
      }
    }

    if (!this.resolution.found || !this.resolution.path) {
      this.resolution = {
        ...this.resolution,
        error:
          this.resolution.error ??
          'mdBook не найден. Установите mdBook 0.5.4 (или 0.4.40) или укажите путь в настройках.'
      }
      return toMdBookInfo(this.resolution)
    }

    try {
      this.preview = new PreviewService({
        bookRoot: config.root,
        srcDir: config.srcDir,
        mdbook: this.resolution.path,
        listPages: () => projectService.listPages(),
        onUpdate: (state) => this.emitPreview(state)
      })
    } catch (error) {
      this.preview = null
      return {
        found: true,
        path: this.resolution.path,
        version: this.resolution.version,
        bundled: this.resolution.bundled,
        error: error instanceof Error ? error.message : String(error)
      }
    }

    return toMdBookInfo(this.resolution)
  }

  async info(): Promise<MdBookInfo> {
    if (!this.resolution) return this.setup()
    return toMdBookInfo(this.resolution)
  }

  /** Сборка книги в стандартный каталог (book/ по умолчанию). */
  async build(): Promise<BuildOutcome> {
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
    const info = await this.info()
    if (!info.found || !info.path) {
      const message = info.error ?? 'mdBook не найден'
      return {
        ok: false,
        code: -1,
        log: message,
        errors: [{ message, raw: '' }],
        durationMs: 0
      }
    }

    const validation = projectService.validatePages()
    if (!validation.ok) return missingPagesOutcome(validation.missing)

    const result = await runMdbookBuild({ bookRoot: config.root, exe: info.path })
    const errors: BuildError[] = result.errors.map((error) => ({
      file: error.file,
      line: error.line,
      column: error.column,
      message: error.humanMessage ?? error.message,
      raw: error.raw
    }))
    return {
      ok: result.code === 0 && !hasErrorSeverity(result.errors),
      code: result.code,
      log: result.log,
      errors,
      durationMs: result.durationMs
    }
  }

  async startPreview(pageRel: string): Promise<PreviewState> {
    if (!this.preview) {
      const info = await this.info()
      if (!info.found) {
        return { open: false, building: false, error: info.error ?? 'mdBook не найден' }
      }
    }
    if (!this.preview) return { open: false, building: false, error: 'Предпросмотр недоступен' }
    return this.preview.start(pageRel)
  }

  async refreshPreview(pageRel: string): Promise<PreviewState> {
    if (!this.preview) return { open: false, building: false, error: 'Предпросмотр не запущен' }
    return this.preview.refresh(pageRel)
  }

  /** Обновляет предпросмотр после автосохранения, если он открыт. */
  refreshAfterSave(pageRel: string): void {
    if (!this.preview) return
    const state = this.preview.getState()
    if (!state.open) return
    void this.preview.refresh(state.page ?? pageRel).catch(() => undefined)
  }

  async stopPreview(): Promise<void> {
    if (!this.preview) return
    try {
      await this.preview.stop()
    } catch (error) {
      this.log(`preview: ошибка остановки: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  getPreviewState(): PreviewState {
    return this.preview ? this.preview.getState() : { open: false, building: false }
  }

  async dispose(): Promise<void> {
    if (this.preview) {
      const preview = this.preview
      this.preview = null
      await preview.stop().catch(() => undefined)
    }
    this.resolution = null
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
