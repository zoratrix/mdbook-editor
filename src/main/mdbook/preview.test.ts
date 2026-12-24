import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { isUnsafePreviewDest } from './build'
import {
  buildPreviewUrl,
  mimeTypeForPath,
  normalizePageRel,
  pageToPreviewPath,
  previewUrlForPath,
  resolvePreviewRequestPath
} from './preview'

describe('normalizePageRel', () => {
  it('нормализует слэши и убирает ./', () => {
    expect(normalizePageRel('./z_modA.md')).toBe('z_modA.md')
    expect(normalizePageRel('sub\\README.md')).toBe('sub/README.md')
    expect(normalizePageRel('  sub/a.md  ')).toBe('sub/a.md')
    expect(normalizePageRel('a.md#anchor')).toBe('a.md')
  })

  it('отказывается от пустых путей и выхода вверх', () => {
    expect(normalizePageRel('')).toBeUndefined()
    expect(normalizePageRel(undefined)).toBeUndefined()
    expect(normalizePageRel('../secret.md')).toBeUndefined()
    expect(normalizePageRel('sub/../../x.md')).toBeUndefined()
  })
})

describe('pageToPreviewPath', () => {
  it('меняет .md на .html', () => {
    expect(pageToPreviewPath('z_modA.md')).toBe('z_modA.html')
    expect(pageToPreviewPath('sub/chapter.md')).toBe('sub/chapter.html')
    expect(pageToPreviewPath('already.html')).toBe('already.html')
  })

  it('README.md превращается в index.html', () => {
    expect(pageToPreviewPath('README.md')).toBe('index.html')
    expect(pageToPreviewPath('sub/README.md')).toBe('sub/index.html')
  })

  it('отсутствующий файл ведёт на главную', () => {
    expect(pageToPreviewPath('draft.md', false)).toBe('index.html')
    expect(pageToPreviewPath(undefined, true)).toBe('index.html')
  })

  it('страница без расширения получает .html', () => {
    expect(pageToPreviewPath('chapter')).toBe('chapter.html')
  })
})

describe('buildPreviewUrl / previewUrlForPath', () => {
  it('собирает URL страницы', () => {
    expect(buildPreviewUrl(4321, 'z_modA.md')).toBe('http://127.0.0.1:4321/z_modA.html')
    expect(buildPreviewUrl(4321, 'README.md')).toBe('http://127.0.0.1:4321/index.html')
    expect(buildPreviewUrl(4321, 'draft.md', false)).toBe('http://127.0.0.1:4321/index.html')
  })

  it('кодирует пробелы и кириллицу', () => {
    const url = previewUrlForPath(4321, 'главная страница.html')
    expect(url).toBe(`http://127.0.0.1:4321/${encodeURIComponent('главная страница')}.html`)
  })
})

describe('mimeTypeForPath', () => {
  it('отдаёт MIME для основных типов предпросмотра', () => {
    expect(mimeTypeForPath('index.html')).toContain('text/html')
    expect(mimeTypeForPath('style.CSS')).toContain('text/css')
    expect(mimeTypeForPath('book.js')).toContain('javascript')
    expect(mimeTypeForPath('data.json')).toContain('application/json')
    expect(mimeTypeForPath('pic.png')).toBe('image/png')
    expect(mimeTypeForPath('pic.jpg')).toBe('image/jpeg')
    expect(mimeTypeForPath('pic.jpeg')).toBe('image/jpeg')
    expect(mimeTypeForPath('pic.gif')).toBe('image/gif')
    expect(mimeTypeForPath('pic.svg')).toBe('image/svg+xml')
    expect(mimeTypeForPath('pic.webp')).toBe('image/webp')
    expect(mimeTypeForPath('font.woff')).toBe('font/woff')
    expect(mimeTypeForPath('font.woff2')).toBe('font/woff2')
  })

  it('неизвестный тип — octet-stream', () => {
    expect(mimeTypeForPath('archive.bin')).toBe('application/octet-stream')
  })
})

describe('resolvePreviewRequestPath', () => {
  const root = path.resolve('C:/book/.mdbook-editor/preview')

  it('маппит / на index.html и добавляет index.html для папок', () => {
    expect(resolvePreviewRequestPath(root, '/')).toBe(path.join(root, 'index.html'))
    expect(resolvePreviewRequestPath(root, '/sub/')).toBe(path.join(root, 'sub', 'index.html'))
    expect(resolvePreviewRequestPath(root, '/css/general.css')).toBe(
      path.join(root, 'css', 'general.css')
    )
  })

  it('декодирует проценты и кириллицу', () => {
    const decoded = resolvePreviewRequestPath(root, '/%D0%B3%D0%BB%D0%B0%D0%B2%D0%B0.html')
    expect(decoded).toBe(path.join(root, 'глава.html'))
  })

  it('не выпускает за пределы каталога предпросмотра', () => {
    expect(resolvePreviewRequestPath(root, '/../secret.txt')).toBeNull()
    expect(resolvePreviewRequestPath(root, '/..%2Fsecret.txt')).toBeNull()
    expect(resolvePreviewRequestPath(root, '/sub/../../secret.txt')).toBeNull()
    expect(resolvePreviewRequestPath(root, '/C:/Windows/win.ini')).toBeNull()
  })
})

describe('isUnsafePreviewDest', () => {
  const bookRoot = path.resolve('C:/book')

  it('запрещает корень, src/ и book/', () => {
    expect(isUnsafePreviewDest(bookRoot, bookRoot)).toBeTruthy()
    expect(isUnsafePreviewDest(bookRoot, path.join(bookRoot, 'src'))).toBeTruthy()
    expect(isUnsafePreviewDest(bookRoot, path.join(bookRoot, 'src', 'tmp'))).toBeTruthy()
    expect(isUnsafePreviewDest(bookRoot, path.join(bookRoot, 'book'))).toBeTruthy()
    expect(isUnsafePreviewDest(bookRoot, path.join(bookRoot, 'book', 'x'))).toBeTruthy()
  })

  it('разрешает .mdbook-editor/preview и внешний временный каталог', () => {
    expect(
      isUnsafePreviewDest(bookRoot, path.join(bookRoot, '.mdbook-editor', 'preview'))
    ).toBeUndefined()
    expect(isUnsafePreviewDest(bookRoot, path.resolve('C:/Temp/preview'))).toBeUndefined()
  })
})
