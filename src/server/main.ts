// Точка входа браузерной версии: запускает локальный HTTP+SSE сервер.
// Запускается из webapp/launcher.mjs (Node из webapp/node или системный).
import fs from 'node:fs'
import path from 'node:path'
import { AppServer } from './server'

interface CliOptions {
  port?: number
  token?: string
  appRoot: string
}

function parseArgs(argv: string[]): CliOptions {
  let port: number | undefined
  let token: string | undefined
  let appRoot = process.env.MDAPP_APP_ROOT ?? ''
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--port') {
      const value = Number(argv[index + 1])
      if (Number.isInteger(value) && value > 0 && value < 65536) port = value
      index += 1
    } else if (arg === '--token') {
      token = argv[index + 1]
      index += 1
    } else if (arg === '--app-root') {
      appRoot = argv[index + 1] ?? ''
      index += 1
    }
  }
  if (!appRoot) {
    // webapp/server/server/main.js -> webapp
    appRoot = path.resolve(__dirname, '..', '..')
  }
  return { port, token, appRoot: path.resolve(appRoot) }
}

const options = parseArgs(process.argv.slice(2))

function appendLog(line: string): void {
  try {
    fs.appendFileSync(path.join(options.appRoot, 'server.log'), `${new Date().toISOString()} ${line}\n`, 'utf8')
  } catch {
    /* лог не критичен */
  }
}

process.on('uncaughtException', (error) => {
  appendLog(`uncaughtException: ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
  console.error('[mdbook-editor] uncaughtException', error)
})
process.on('unhandledRejection', (reason) => {
  appendLog(`unhandledRejection: ${reason instanceof Error ? reason.stack ?? reason.message : String(reason)}`)
  console.error('[mdbook-editor] unhandledRejection', reason)
})

const server = new AppServer({
  appRoot: options.appRoot,
  port: options.port,
  token: options.token,
  onShutdown: () => {
    removeStateFiles()
    // Даём stdout шанс сброситься, затем выходим.
    setTimeout(() => process.exit(0), 50).unref()
  }
})

function statePaths(): { pid: string; json: string } {
  return {
    pid: path.join(options.appRoot, 'server.pid'),
    json: path.join(options.appRoot, 'server.json')
  }
}

function removeStateFiles(): void {
  const files = statePaths()
  for (const file of [files.pid, files.json]) {
    try {
      fs.rmSync(file, { force: true })
    } catch {
      /* ignore */
    }
  }
}

async function main(): Promise<void> {
  const started = await server.start()
  appendLog(`started: url=${started.url} appRoot=${options.appRoot}`)
  console.log(`MDAPP_PORT=${started.port}`)
  console.log(`MDAPP_URL=${started.url}`)

  const files = statePaths()
  try {
    fs.writeFileSync(files.pid, String(process.pid), 'utf8')
    fs.writeFileSync(
      files.json,
      JSON.stringify(
        { pid: process.pid, port: started.port, token: server.appToken, url: started.url, startedAt: Date.now() },
        null,
        2
      ),
      'utf8'
    )
  } catch (error) {
    appendLog(`state files: ${error instanceof Error ? error.message : String(error)}`)
  }

  const shutdown = (signal: string): void => {
    appendLog(`signal: ${signal}`)
    void server.stop(signal).then(() => {
      removeStateFiles()
      setTimeout(() => process.exit(0), 50)
    })
  }
  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

void main().catch((error) => {
  appendLog(`start failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
  console.error('[mdbook-editor] не удалось запустить сервер:', error)
  process.exit(1)
})
