import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parse } from 'smol-toml'
import { detectCustomTheme, ensureBookStyle } from './book-style'
import { projectService } from './project'

const roots: string[] = []

function makeBook(bookToml: string, extra?: (root: string) => void): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mdbook-editor-style-'))
  roots.push(root)
  fs.mkdirSync(path.join(root, 'src'), { recursive: true })
  fs.writeFileSync(path.join(root, 'book.toml'), bookToml, 'utf8')
  fs.writeFileSync(path.join(root, 'src', 'SUMMARY.md'), '# Summary\n', 'utf8')
  extra?.(root)
  return root
}

afterEach(() => {
  projectService.close()
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

describe('book-style: книга с собственной темой', () => {
  it('не меняет book.toml и не создаёт mdbook-editor.css', async () => {
    const toml = [
      '[book]',
      'title = "Книга с темой"',
      '',
      '[output.html]',
      'default-theme = "light"',
      'additional-css = ["theme/css/dopamine.css"]',
      ''
    ].join('\n')
    const root = makeBook(toml, (dir) => {
      fs.mkdirSync(path.join(dir, 'theme', 'css'), { recursive: true })
      fs.writeFileSync(path.join(dir, 'theme', 'css', 'dopamine.css'), ':root {}\n', 'utf8')
    })
    projectService.open(root)
    const result = await ensureBookStyle()
    expect(result.changed).toBe(false)
    expect(result.skipped).toBe(true)
    expect(result.reason).toContain('тема')
    expect(fs.readFileSync(path.join(root, 'book.toml'), 'utf8')).toBe(toml)
    expect(fs.existsSync(path.join(root, 'mdbook-editor.css'))).toBe(false)
  })

  it('не трогает книгу с дополнительными стилями и без папки theme/', async () => {
    const toml = '[book]\ntitle = "x"\n\n[output.html]\nadditional-css = ["custom.css"]\n'
    const root = makeBook(toml)
    projectService.open(root)
    const result = await ensureBookStyle()
    expect(result.skipped).toBe(true)
    expect(fs.readFileSync(path.join(root, 'book.toml'), 'utf8')).toBe(toml)
    expect(fs.existsSync(path.join(root, 'mdbook-editor.css'))).toBe(false)
  })

  it('detectCustomTheme видит output.html.theme', () => {
    expect(detectCustomTheme('C:/book', { output: { html: { theme: 'my-theme' } } })).toBe('output.html.theme')
    expect(detectCustomTheme('C:/book', { output: { html: { 'additional-css': ['a.css'] } } })).toContain('a.css')
    expect(detectCustomTheme('C:/book', { output: { html: { 'additional-css': ['mdbook-editor.css'] } } })).toBeUndefined()
  })
})

describe('book-style: книга без темы', () => {
  it('как и раньше подключает mdbook-editor.css и дописывает additional-css', async () => {
    const toml = '[book]\ntitle = "x"\n\n[output.html]\n'
    const root = makeBook(toml)
    projectService.open(root)
    const result = await ensureBookStyle()
    expect(result.changed).toBe(true)
    expect(result.skipped).toBeUndefined()
    expect(fs.existsSync(path.join(root, 'mdbook-editor.css'))).toBe(true)
    const saved = parse(fs.readFileSync(path.join(root, 'book.toml'), 'utf8')) as {
      output?: { html?: { 'additional-css'?: string[] } }
    }
    expect(saved.output?.html?.['additional-css']).toContain('mdbook-editor.css')
  })

  it('повторный вызов ничего не меняет', async () => {
    const root = makeBook('[book]\ntitle = "x"\n')
    projectService.open(root)
    await ensureBookStyle()
    const afterFirst = fs.readFileSync(path.join(root, 'book.toml'), 'utf8')
    const second = await ensureBookStyle()
    expect(second.changed).toBe(false)
    expect(fs.readFileSync(path.join(root, 'book.toml'), 'utf8')).toBe(afterFirst)
  })
})
