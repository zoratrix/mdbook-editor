import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  concreteMdbookVersion,
  inferMdbookVersion,
  preferredMdbookVersion
} from './book-version'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

describe('inferMdbookVersion', () => {
  it('новая тема mdBook 0.5 (id с префиксом mdbook-) → 0.5.4', () => {
    const index = '<div id="mdbook-content"><aside id="mdbook-sidebar"></aside></div>'
    expect(inferMdbookVersion({ themeIndex: index })).toBe('0.5.4')
  })

  it('книга без темы → 0.4.40 (как раньше)', () => {
    expect(inferMdbookVersion({ bookToml: '[book]\ntitle = "x"\n' })).toBe('0.4.40')
  })

  it('старая тема без новых id → 0.4.40', () => {
    expect(inferMdbookVersion({ themeIndex: '<aside id="sidebar"></aside>' })).toBe('0.4.40')
  })

  it('поля 0.5 в конфиге → 0.5.4, удалённые в 0.5 поля → 0.4.40', () => {
    expect(inferMdbookVersion({ bookToml: '[output.html]\nsection-label = true\n' })).toBe('0.4.40')
    expect(inferMdbookVersion({ bookToml: '[output.html]\nsidebar-header-nav = false\n' })).toBe('0.5.4')
    expect(inferMdbookVersion({ bookToml: '[output.html]\ncurly-quotes = true\n' })).toBe('0.4.40')
  })
})

describe('preferredMdbookVersion', () => {
  it('явная настройка важнее эвристики', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mdbook-editor-ver-'))
    roots.push(root)
    fs.writeFileSync(path.join(root, 'book.toml'), '[book]\ntitle = "x"\n', 'utf8')
    expect(preferredMdbookVersion(root, 'auto')).toBe('0.4.40')
    expect(preferredMdbookVersion(root, '0.5.4')).toBe('0.5.4')
    expect(preferredMdbookVersion(root, '0.4.40')).toBe('0.4.40')
  })

  it('читает theme/index.hbs с диска', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mdbook-editor-ver-'))
    roots.push(root)
    fs.mkdirSync(path.join(root, 'theme'), { recursive: true })
    fs.writeFileSync(path.join(root, 'theme', 'index.hbs'), '<div id="mdbook-content"></div>', 'utf8')
    expect(preferredMdbookVersion(root, 'auto')).toBe('0.5.4')
  })

  it('concreteMdbookVersion отбрасывает auto и мусор', () => {
    expect(concreteMdbookVersion('auto')).toBeUndefined()
    expect(concreteMdbookVersion('1.0.0')).toBeUndefined()
    expect(concreteMdbookVersion('0.5.4')).toBe('0.5.4')
    expect(concreteMdbookVersion('0.4.40')).toBe('0.4.40')
  })
})
