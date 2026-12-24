// Небольшие типы, общие для компонентов UI.

/** Режим рабочей области. */
export type EditorMode = 'visual' | 'source' | 'preview'

/** Состояние индикатора сохранения в верхней панели. */
export type SaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error'

export type ToastKind = 'info' | 'success' | 'warning' | 'error'

export interface ToastMessage {
  id: number
  kind: ToastKind
  text: string
}

/** Вариант выбора родителя в диалоге создания страницы. */
export interface ParentOption {
  /** null — верхний уровень (корень src). */
  relPath: string | null
  label: string
  depth: number
}
