// Языки подсветки кода для CodeBlockLowlight и подписи для панели.
//
// lowlight common уже содержит bash, c, cpp, javascript, python; powershell
// приходится регистрировать отдельно. Дополнительно регистрируем алиасы,
// чтобы подсвечивались конструкции вида ```c++, ```js, ```ps1.
import { common, createLowlight } from 'lowlight'
import powershell from 'highlight.js/lib/languages/powershell'

export interface CodeLanguageOption {
  /** Значение attrs.language в codeBlock; null — без языка. */
  value: string | null
  label: string
}

export const CODE_LANGUAGE_OPTIONS: CodeLanguageOption[] = [
  { value: null, label: 'Без языка' },
  { value: 'bash', label: 'Bash' },
  { value: 'powershell', label: 'PowerShell' },
  { value: 'python', label: 'Python' },
  { value: 'c', label: 'C' },
  { value: 'cpp', label: 'C++' },
  { value: 'javascript', label: 'JavaScript' }
]

const ALIASES: Record<string, string> = {
  bash: 'bash',
  sh: 'bash',
  shell: 'bash',
  powershell: 'powershell',
  ps1: 'powershell',
  pwsh: 'powershell',
  ps: 'powershell',
  python: 'python',
  py: 'python',
  c: 'c',
  cpp: 'cpp',
  'c++': 'cpp',
  cxx: 'cpp',
  javascript: 'javascript',
  js: 'javascript',
  node: 'javascript'
}

/** Канонический язык из attrs (алиасы вида c++, ps1, js → cpp/powershell/javascript). */
export function canonicalCodeLanguage(language: string | null | undefined): string | null {
  if (!language) return null
  const normalized = language.trim().toLowerCase()
  if (!normalized) return null
  return ALIASES[normalized] ?? normalized
}

/** Создаёт lowlight с гарантированно зарегистрированными языками и алиасами. */
export function createEditorLowlight() {
  const lowlight = createLowlight(common)
  // powershell отсутствует в common; остальные добавляем идемпотентно.
  lowlight.register({ powershell })
  lowlight.registerAlias({
    bash: ['sh', 'shell'],
    powershell: ['ps1', 'pwsh', 'ps'],
    javascript: ['js', 'node'],
    cpp: ['c++', 'cxx'],
    python: ['py']
  })
  return lowlight
}
