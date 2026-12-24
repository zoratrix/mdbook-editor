import fs from 'node:fs/promises'
import path from 'node:path'
import { protocol } from 'electron'
import { projectService } from './project'
import { isInside } from '../core/paths'

export const ASSET_SCHEME = 'book-asset'

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon'
}

/** Должно вызываться до app.whenReady(). */
export function registerAssetScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: ASSET_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        corsEnabled: true
      }
    }
  ])
}

function normalizeSrc(src: string): string | null {
  const value = src.split('#')[0]?.split('?')[0] ?? ''
  if (!value || /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//')) return null
  return value.replace(/\\/g, '/')
}

interface AssetTarget {
  absolute: string
  mime: string
}

function resolveAsset(pageRel: string, src: string): AssetTarget | null {
  const config = projectService.current
  if (!config) return null
  const normalized = normalizeSrc(src)
  if (!normalized) return null
  const pageDir = path.posix.dirname(pageRel.replace(/\\/g, '/'))
  const relative = normalized.replace(/^\/+/, '')
  const absolute = path.resolve(config.srcDir, pageDir === '.' ? '' : pageDir, relative)
  if (!isInside(config.srcDir, absolute)) return null
  const mime = MIME[path.extname(absolute).toLowerCase()]
  if (!mime) return null
  return { absolute, mime }
}

/** Регистрирует обработчик протокола (после app.whenReady()). */
export function installAssetProtocol(): void {
  protocol.handle(ASSET_SCHEME, async (request) => {
    try {
      const url = new URL(request.url)
      const pageRel = url.searchParams.get('page') ?? ''
      const src = url.searchParams.get('src') ?? ''
      const target = resolveAsset(pageRel, src)
      if (!target) return new Response('Not found', { status: 404 })
      const data = await fs.readFile(target.absolute)
      return new Response(new Uint8Array(data), {
        status: 200,
        headers: {
          'Content-Type': target.mime,
          'Cache-Control': 'no-cache'
        }
      })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}
