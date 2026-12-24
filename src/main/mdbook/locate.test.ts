import { describe, expect, it } from 'vitest'
import { parseVersionOutput, toMdBookInfo } from './locate'

describe('parseVersionOutput', () => {
  it('достаёт версию из стандартного вывода', () => {
    expect(parseVersionOutput('mdbook v0.4.40\n')).toBe('0.4.40')
    expect(parseVersionOutput('mdbook v0.5.4')).toBe('0.5.4')
    expect(parseVersionOutput(' mdbook v1.2.3 \r\n')).toBe('1.2.3')
  })

  it('не путается на мусоре', () => {
    expect(parseVersionOutput('')).toBeUndefined()
    expect(parseVersionOutput('something went wrong')).toBeUndefined()
    expect(parseVersionOutput('mdbook v0.4')).toBeUndefined()
  })
})

describe('toMdBookInfo', () => {
  it('переносит поля в общий тип MdBookInfo', () => {
    expect(
      toMdBookInfo({ found: true, path: 'C:/x/mdbook.exe', version: '0.4.40', bundled: false })
    ).toEqual({
      found: true,
      path: 'C:/x/mdbook.exe',
      version: '0.4.40',
      bundled: false,
      error: undefined
    })
  })
})
