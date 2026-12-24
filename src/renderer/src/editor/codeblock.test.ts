import { describe, expect, it } from 'vitest'
import { parsePage, serializeBlockNode, type MdNode } from '@core/markdown'
import { buildDocument, buildMarkdownFromDoc } from './document'
import { mdNodeToPm, pmNodeToMdast } from './convert'
import {
  CODE_LANGUAGE_OPTIONS,
  canonicalCodeLanguage,
  createEditorLowlight
} from './codeLanguages'

const PAGE = [
  '# Код',
  '',
  '```bash',
  'echo "привет"',
  '```',
  '',
  '```python',
  'print("hi")',
  '```',
  '',
  '```javascript',
  'const x = 1',
  '```',
  ''
].join('\n')

describe('языки кода в lowlight', () => {
  it('зарегистрированы bash/powershell/python/c/cpp/javascript', () => {
    const lowlight = createEditorLowlight()
    const languages = lowlight.listLanguages()
    for (const language of ['bash', 'powershell', 'python', 'c', 'cpp', 'javascript']) {
      expect(languages).toContain(language)
    }
  })

  it('подсветка работает, включая powershell и алиасы', () => {
    const lowlight = createEditorLowlight()
    for (const [language, source] of [
      ['bash', 'echo "$HOME"'],
      ['powershell', 'Get-Process | Where-Object { $_.Id -gt 0 }'],
      ['ps1', 'Write-Host "hi"'],
      ['python', 'def f(x): return x + 1'],
      ['c', 'int main(void) { return 0; }'],
      ['cpp', 'std::cout << "hi";'],
      ['c++', 'std::vector<int> v;'],
      ['javascript', 'const x = () => 1']
    ] as const) {
      expect(() => lowlight.highlight(language, source)).not.toThrow()
    }
  })

  it('канонизация алиасов для select', () => {
    expect(canonicalCodeLanguage(null)).toBeNull()
    expect(canonicalCodeLanguage('')).toBeNull()
    expect(canonicalCodeLanguage('c++')).toBe('cpp')
    expect(canonicalCodeLanguage('C++')).toBe('cpp')
    expect(canonicalCodeLanguage('ps1')).toBe('powershell')
    expect(canonicalCodeLanguage('js')).toBe('javascript')
    expect(canonicalCodeLanguage('sh')).toBe('bash')
    expect(canonicalCodeLanguage('rust')).toBe('rust')
    expect(CODE_LANGUAGE_OPTIONS.map((option) => option.value)).toEqual([
      null,
      'bash',
      'powershell',
      'python',
      'c',
      'cpp',
      'javascript'
    ])
  })
})

describe('конвертация языка codeBlock ↔ mdast code.lang', () => {
  it('language сохраняется в обе стороны', () => {
    const parsed = parsePage(PAGE)
    const codeBlocks = parsed.blocks.filter((block) => block.node.type === 'code')
    expect(codeBlocks.map((block) => block.node.lang)).toEqual(['bash', 'python', 'javascript'])
    for (const block of codeBlocks) {
      const pm = mdNodeToPm(block.node as MdNode)
      expect(pm?.type).toBe('codeBlock')
      expect(pm?.attrs?.language).toBe(block.node.lang)
      const back = pmNodeToMdast(pm!, { fenceChar: '`', fenceLength: 3 } as never)
      expect(back?.lang).toBe(block.node.lang)
      const markdown = serializeBlockNode(back!, { fenceChar: '`', fenceLength: 3 }, 'lf')
      expect(markdown.startsWith(`\`\`\`${String(block.node.lang)}`)).toBe(true)
    }
  })

  it('нетронутая страница с разными языками сохраняется байт-в-байт', () => {
    const built = buildDocument(PAGE)
    expect(built.doc.content?.filter((node) => node.type === 'codeBlock')).toHaveLength(3)
    expect(buildMarkdownFromDoc(built, built.doc, 'lf')).toBe(PAGE)
  })

  it('смена языка в PM даёт корректный fence, а не просто меняет attrs', () => {
    const built = buildDocument('```bash\necho hi\n```\n')
    const doc = structuredClone(built.doc)
    const codeBlock = doc.content?.find((node) => node.type === 'codeBlock')
    expect(codeBlock).toBeTruthy()
    codeBlock!.attrs = { ...(codeBlock!.attrs ?? {}), language: 'powershell' }
    const text = buildMarkdownFromDoc(built, doc, 'lf')
    expect(text).toBe('```powershell\necho hi\n```\n')
  })

  it('смена языка на «без языка» убирает info-строку', () => {
    const built = buildDocument('```python\nprint(1)\n```\n')
    const doc = structuredClone(built.doc)
    const codeBlock = doc.content?.find((node) => node.type === 'codeBlock')!
    codeBlock.attrs = { ...(codeBlock.attrs ?? {}), language: null }
    const text = buildMarkdownFromDoc(built, doc, 'lf')
    expect(text).toBe('```\nprint(1)\n```\n')
  })
})
