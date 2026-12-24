// Запуск `mdbook build` из main-процесса.
//
// - без shell (массив аргументов),
// - windowsHide,
// - сбор stdout/stderr, кода возврата и времени,
// - разбор ошибок через errors.ts,
// - безопасный каталог для предпросмотра (никогда не book/ и не src/).

import { spawn, type ChildProcess } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { BuildOutcome } from '../../shared/types'
import { isBuildFailure, parseBuildLog, type ParsedBuildError } from './errors'

export interface BuildBookOptions {
  /** Корень книги (каталог с book.toml). */
  bookRoot: string
  /** Абсолютный путь к mdbook.exe. */
  exe: string
  /**
   * Каталог вывода. Если не задан — mdBook использует `build.build-dir`
   * из book.toml (по умолчанию book/). Если задан — передаётся как есть
   * (относительный путь разрешается от корня книги, как в mdBook 0.4).
   */
  destDir?: string
  /** Таймаут, мс. По умолчанию 120 000. */
  timeoutMs?: number
  /** Отмена (например, при закрытии предпросмотра). */
  signal?: AbortSignal
  /** Дополнительные переменные окружения. */
  env?: NodeJS.ProcessEnv
}

export interface BuildResult extends BuildOutcome {
  /** Разобранные ошибки и предупреждения (с человеческими сообщениями). */
  errors: ParsedBuildError[]
  /** Сырой stdout mdBook. */
  stdout: string
  /** Сырой stderr mdBook. */
  stderr: string
  timedOut: boolean
  cancelled: boolean
}

export interface BuildPreviewOptions extends Omit<BuildBookOptions, 'destDir'> {
  /** Абсолютный каталог предпросмотра (внутри .mdbook-editor/preview или временный). */
  destDir: string
}

const DEFAULT_TIMEOUT_MS = 120_000

/** Собирает книгу в стандартный или указанный каталог. */
export async function buildBook(options: BuildBookOptions): Promise<BuildResult> {
  const started = Date.now()
  const bookRoot = path.resolve(options.bookRoot)
  const exe = options.exe?.trim()

  if (!exe) {
    return failureResult(started, 'Не задан путь к mdbook.exe.')
  }

  const args = ['build', bookRoot]
  if (options.destDir) {
    const destDir = path.isAbsolute(options.destDir)
      ? options.destDir
      : path.resolve(bookRoot, options.destDir)
    args.push('--dest-dir', destDir)
  }

  const run = await runProcess(exe, args, {
    cwd: bookRoot,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    signal: options.signal,
    env: options.env
  })

  let stderr = run.stderr
  if (run.launchError) {
    stderr = `ERROR Не удалось запустить mdBook (${exe}): ${run.launchError}\n${stderr}`
  } else if (run.timedOut) {
    stderr = `ERROR Сборка mdBook превысила таймаут ${options.timeoutMs ?? DEFAULT_TIMEOUT_MS} мс и была остановлена.\n${stderr}`
  } else if (run.cancelled) {
    stderr = `ERROR Сборка mdBook отменена.\n${stderr}`
  }

  const errors = parseBuildLog(stderr)
  const failedByCode = run.timedOut || run.cancelled || Boolean(run.launchError) || run.code !== 0
  const ok = !failedByCode && !isBuildFailure(run.code, errors)

  return {
    ok,
    code: run.timedOut || run.cancelled || run.launchError ? -1 : run.code,
    log: joinLog(stderr, run.stdout),
    errors,
    durationMs: Date.now() - started,
    stdout: run.stdout,
    stderr,
    timedOut: run.timedOut,
    cancelled: run.cancelled
  }
}

/**
 * Сборка для предпросмотра: всегда явный каталог назначения, с проверкой,
 * что это не корень книги, не src/ и не book/ (mdBook полностью очищает
 * каталог назначения).
 */
export async function buildPreview(options: BuildPreviewOptions): Promise<BuildResult> {
  const bookRoot = path.resolve(options.bookRoot)
  const destDir = path.resolve(bookRoot, options.destDir)
  const unsafeReason = isUnsafePreviewDest(bookRoot, destDir)
  if (unsafeReason) {
    return failureResult(Date.now(), `Небезопасный каталог предпросмотра: ${unsafeReason}`)
  }

  await fs.mkdir(destDir, { recursive: true }).catch(() => undefined)
  return buildBook({ ...options, bookRoot, destDir })
}

/** Возвращает причину, по которой каталог нельзя использовать для предпросмотра. */
export function isUnsafePreviewDest(bookRoot: string, destDir: string): string | undefined {
  const root = path.resolve(bookRoot)
  const dest = path.resolve(destDir)
  const relative = path.relative(root, dest)

  if (relative === '') return 'каталог совпадает с корнем книги'
  if (relative === '..' || relative.startsWith(`..${path.sep}`)) return undefined // снаружи книги — разрешаем

  const [first] = relative.split(path.sep)
  if (first === 'src') return 'каталог находится внутри src/ (исходники книги)'
  if (first === 'book') return 'каталог совпадает с book/ или находится внутри него'
  return undefined
}

interface RunProcessOptions {
  cwd: string
  timeoutMs: number
  signal?: AbortSignal
  env?: NodeJS.ProcessEnv
}

interface RunProcessResult {
  code: number
  stdout: string
  stderr: string
  timedOut: boolean
  cancelled: boolean
  launchError?: string
}

function runProcess(exe: string, args: string[], options: RunProcessOptions): Promise<RunProcessResult> {
  return new Promise((resolve) => {
    let child: ChildProcess
    try {
      child = spawn(exe, args, {
        cwd: options.cwd,
        windowsHide: true,
        shell: false,
        env: options.env ? { ...process.env, ...options.env } : process.env,
        stdio: ['ignore', 'pipe', 'pipe']
      })
    } catch (error) {
      resolve({
        code: -1,
        stdout: '',
        stderr: '',
        timedOut: false,
        cancelled: false,
        launchError: error instanceof Error ? error.message : String(error)
      })
      return
    }

    let stdout = ''
    let stderr = ''
    let settled = false
    let timedOut = false
    let cancelled = false
    let launchError: string | undefined
    let forceFinish: NodeJS.Timeout | undefined

    const finish = (code: number): void => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      if (forceFinish) clearTimeout(forceFinish)
      options.signal?.removeEventListener('abort', onAbort)
      resolve({ code, stdout, stderr, timedOut, cancelled, launchError })
    }

    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk
    })
    child.stderr?.on('data', (chunk: string) => {
      stderr += chunk
    })

    const timeout = setTimeout(() => {
      timedOut = true
      terminate(child)
      // Если процесс не закрылся после taskkill — не висим вечно.
      forceFinish = setTimeout(() => finish(-1), 5_000)
      forceFinish.unref?.()
    }, options.timeoutMs)

    const onAbort = (): void => {
      cancelled = true
      terminate(child)
      forceFinish = setTimeout(() => finish(-1), 5_000)
      forceFinish.unref?.()
    }
    options.signal?.addEventListener('abort', onAbort, { once: true })

    child.once('error', (error) => {
      launchError = error instanceof Error ? error.message : String(error)
      // 'close' может не прийти после ошибки запуска.
      finish(-1)
    })
    child.once('close', (code) => {
      const wasKilled = timedOut || cancelled
      finish(wasKilled ? -1 : (code ?? -1))
    })
  })
}

/** Аккуратно завершает процесс mdBook и его дочерние процессы. */
function terminate(child: ChildProcess): void {
  if (!child.pid) return
  if (process.platform === 'win32') {
    try {
      spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore'
      }).on('error', () => undefined)
    } catch {
      // fallback ниже
    }
  }
  try {
    child.kill()
  } catch {
    // процесс уже завершён
  }
  if (process.platform !== 'win32') {
    const killer = setTimeout(() => {
      try {
        child.kill('SIGKILL')
      } catch {
        // ignore
      }
    }, 1500)
    killer.unref?.()
  }
}

function joinLog(stderr: string, stdout: string): string {
  const parts = [stderr.trim(), stdout.trim()].filter(Boolean)
  return parts.join('\n')
}

function failureResult(started: number, message: string): BuildResult {
  const stderr = `ERROR ${message}`
  const errors = parseBuildLog(stderr)
  return {
    ok: false,
    code: -1,
    log: stderr,
    errors,
    durationMs: Date.now() - started,
    stdout: '',
    stderr,
    timedOut: false,
    cancelled: false
  }
}
