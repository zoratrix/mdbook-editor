// Вспомогательные HTTP-функции: JSON-ответы, чтение тела, статика.
import { createReadStream } from 'node:fs'
import fs from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { isInside } from '../core/paths'

const MAX_BODY_BYTES = 32 * 1024 * 1024

/** Ошибка API с HTTP-статусом и понятным сообщением для UI. */
export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message)
  }
}

export function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload)
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  })
  response.end(body)
}

export function sendText(response: ServerResponse, status: number, text: string): void {
  response.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store'
  })
  response.end(text)
}

/** Читает и разбирает JSON-тело запроса; пустое тело — пустой объект. */
export async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const buffer = chunk as Buffer
    size += buffer.length
    if (size > MAX_BODY_BYTES) throw new ApiError(413, 'Слишком большой запрос')
    chunks.push(buffer)
  }
  if (chunks.length === 0) return {}
  const text = Buffer.concat(chunks).toString('utf8')
  try {
    const parsed = JSON.parse(text) as unknown
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ApiError(400, 'Тело запроса должно быть JSON-объектом')
    }
    return parsed as Record<string, unknown>
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw new ApiError(400, 'Некорректный JSON в теле запроса')
  }
}

/** Достаёт обязательную строку из тела запроса. */
export function requireString(body: Record<string, unknown>, key: string): string {
  const value = body[key]
  if (typeof value !== 'string' || value.length === 0) {
    throw new ApiError(400, `Не передано поле «${key}»`)
  }
  return value
}

/** Достаёт необязательную строку из тела запроса. */
export function optionalString(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key]
  return typeof value === 'string' ? value : undefined
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm'
}

/**
 * Отдаёт файл из каталога renderer. Защита от выхода за пределы каталога,
 * MIME по расширению, долгий кэш для хешированных assets.
 */
export async function serveStaticFile(
  rendererRoot: string,
  pathname: string,
  response: ServerResponse
): Promise<void> {
  if (pathname === '/favicon.ico') {
    response.writeHead(204)
    response.end()
    return
  }

  let relative = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '')
  if (relative.endsWith('/')) relative += 'index.html'

  let absolute = path.resolve(rendererRoot, ...relative.split('/'))
  if (!isInside(rendererRoot, absolute)) {
    sendText(response, 403, 'Запрещено')
    return
  }

  let stat
  try {
    stat = await fs.stat(absolute)
    if (stat.isDirectory()) {
      absolute = path.join(absolute, 'index.html')
      stat = await fs.stat(absolute)
    }
  } catch {
    sendText(response, 404, 'Файл не найден')
    return
  }

  const extension = path.extname(absolute).toLowerCase()
  const headers: Record<string, string | number> = {
    'Content-Type': MIME_TYPES[extension] ?? 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': absolute.includes(`${path.sep}assets${path.sep}`)
      ? 'public, max-age=31536000, immutable'
      : 'no-cache'
  }
  response.writeHead(200, headers)
  createReadStream(absolute).pipe(response)
}
