// Слежение за файлами книги для браузерной версии (аналог watcher в main).
import { watch, type FSWatcher } from 'chokidar'
import path from 'node:path'
import type { BookConfig } from '../shared/types'
import { isInside } from '../core/paths'

export interface BookChange {
  type: string
  relPath?: string
}

export class BookWatcher {
  private watcher: FSWatcher | null = null

  constructor(private readonly onEvent: (payload: BookChange) => void) {}

  start(config: BookConfig): void {
    void this.stop()
    const { srcDir, root } = config
    this.watcher = watch([srcDir, path.join(root, 'book.toml')], {
      ignoreInitial: true,
      ignored: (candidate: string) => candidate.includes(`${path.sep}.mdbook-editor${path.sep}`),
      awaitWriteFinish: { stabilityThreshold: 250, pollInterval: 100 }
    })
    this.watcher.on('all', (event: string, changed: string) => {
      if (event === 'addDir' || event === 'unlinkDir') return
      if (changed.includes(`${path.sep}.mdbook-editor${path.sep}`)) return
      const relPath = isInside(srcDir, changed)
        ? path.relative(srcDir, changed).split(path.sep).join('/')
        : undefined
      this.onEvent({ type: event, relPath })
    })
  }

  async stop(): Promise<void> {
    if (!this.watcher) return
    const watcher = this.watcher
    this.watcher = null
    await watcher.close().catch(() => undefined)
  }
}
