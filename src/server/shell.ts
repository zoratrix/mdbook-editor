// Системные действия без Electron: выбор папки, открытие ссылки, показ в папке.
import { spawn } from 'node:child_process'

export interface FolderPickResult {
  /** Выбранный путь; null — пользователь отменил выбор. */
  path: string | null
  /** Текст ошибки, если диалог не удалось показать. */
  error?: string
}

/**
 * Показывает системный диалог выбора папки через PowerShell + WinForms.
 * Результат передаётся в base64 (UTF-8), чтобы не зависеть от кодовой страницы.
 */
export function pickFolder(): Promise<FolderPickResult> {
  const script = [
    'Add-Type -AssemblyName System.Windows.Forms',
    '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
    "$dialog.Description = 'Выберите папку книги mdBook (где находится book.toml)'",
    '$dialog.ShowNewFolderButton = $false',
    'if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {',
    '  $bytes = [System.Text.Encoding]::UTF8.GetBytes($dialog.SelectedPath)',
    "  [Console]::Out.Write('B64:' + [Convert]::ToBase64String($bytes))",
    '}'
  ].join('\n')

  return new Promise<FolderPickResult>((resolve) => {
    let child
    try {
      child = spawn('powershell.exe', ['-NoProfile', '-STA', '-Command', script], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      })
    } catch (error) {
      resolve({ path: null, error: error instanceof Error ? error.message : String(error) })
      return
    }

    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (result: FolderPickResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }

    const timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        /* ignore */
      }
      finish({ path: null, error: 'Диалог выбора папки не закрылся за 15 минут' })
    }, 15 * 60 * 1000)

    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk
    })
    child.stderr?.on('data', (chunk: string) => {
      stderr += chunk
    })
    child.once('error', (error) => {
      finish({ path: null, error: error.message })
    })
    child.once('close', (code) => {
      const marker = stdout.indexOf('B64:')
      if (marker >= 0) {
        const encoded = stdout.slice(marker + 4).trim()
        try {
          const decoded = Buffer.from(encoded, 'base64').toString('utf8').trim()
          finish({ path: decoded || null })
          return
        } catch {
          finish({ path: null, error: 'Не удалось прочитать выбранный путь' })
          return
        }
      }
      if (code !== 0) {
        finish({ path: null, error: stderr.trim() || `Диалог завершился с кодом ${code}` })
        return
      }
      finish({ path: null })
    })
  })
}

/** Открывает http/https/mailto-ссылку в браузере по умолчанию. */
export function openExternalUrl(url: string): Promise<void> {
  if (!/^(https?:|mailto:)/i.test(url)) {
    return Promise.reject(new Error('Недопустимая ссылка'))
  }
  const safe = url.replace(/'/g, "''")
  return runPowerShell(`Start-Process '${safe}'`)
}

/** Показывает файл в Проводнике (explorer /select,<path>). */
export function revealInFolder(absolutePath: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let child
    try {
      child = spawn('explorer.exe', [`/select,${absolutePath}`], {
        windowsHide: true,
        stdio: 'ignore'
      })
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)))
      return
    }
    child.once('error', (error) => reject(error))
    child.once('close', () => resolve())
  })
}

function runPowerShell(command: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let child
    try {
      child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
        windowsHide: true,
        stdio: 'ignore'
      })
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)))
      return
    }
    child.once('error', (error) => reject(error))
    child.once('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`Команда завершилась с кодом ${code}`))
    })
  })
}

/** Системный диалог выбора изображения (OpenFileDialog). */
export function pickImageFile(): Promise<FolderPickResult> {
  const script = [
    'Add-Type -AssemblyName System.Windows.Forms',
    '$dialog = New-Object System.Windows.Forms.OpenFileDialog',
    "$dialog.Title = 'Выберите изображение для книги'",
    "$dialog.Filter = 'Изображения|*.png;*.jpg;*.jpeg;*.gif;*.svg;*.webp;*.avif;*.bmp|Все файлы|*.*'",
    'if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {',
    '  $bytes = [System.Text.Encoding]::UTF8.GetBytes($dialog.FileName)',
    "  [Console]::Out.Write('B64:' + [Convert]::ToBase64String($bytes))",
    '}'
  ].join('\n')

  return new Promise<FolderPickResult>((resolve) => {
    let child
    try {
      child = spawn('powershell.exe', ['-NoProfile', '-STA', '-Command', script], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      })
    } catch (error) {
      resolve({ path: null, error: error instanceof Error ? error.message : String(error) })
      return
    }

    let stdout = ''
    let settled = false
    const finish = (result: FolderPickResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }
    const timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        /* ignore */
      }
      finish({ path: null, error: 'Диалог выбора изображения не закрылся за 15 минут' })
    }, 15 * 60 * 1000)

    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk
    })
    child.once('error', (error) => finish({ path: null, error: error.message }))
    child.once('close', () => {
      const marker = stdout.indexOf('B64:')
      if (marker >= 0) {
        try {
          const decoded = Buffer.from(stdout.slice(marker + 4).trim(), 'base64')
            .toString('utf8')
            .trim()
          finish({ path: decoded || null })
        } catch {
          finish({ path: null, error: 'Не удалось прочитать выбранный путь' })
        }
        return
      }
      finish({ path: null })
    })
  })
}
