// Всплывающие уведомления (ошибки и подсказки), автоматически исчезают.
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react'
import type { ToastMessage } from '../lib/types'

export interface ToastsProps {
  toasts: ToastMessage[]
  onDismiss: (id: number) => void
}

export function Toasts({ toasts, onDismiss }: ToastsProps) {
  if (toasts.length === 0) return null
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((toast) => {
        const Icon =
          toast.kind === 'error'
            ? CircleAlert
            : toast.kind === 'warning'
              ? TriangleAlert
              : toast.kind === 'success'
                ? CircleCheck
                : Info
        return (
          <div key={toast.id} className={`toast toast--${toast.kind}`} role="status">
            <Icon size={17} className="toast__icon" />
            <span className="toast__text">{toast.text}</span>
            <button
              type="button"
              className="toast__close"
              onClick={() => onDismiss(toast.id)}
              aria-label="Скрыть уведомление"
            >
              <X size={14} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
