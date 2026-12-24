// Общая оболочка модальных окон: затемнение, карточка, заголовок, футер, Esc.
import { useEffect, type ReactNode } from 'react'
import { X } from 'lucide-react'

export interface ModalProps {
  title: string
  subtitle?: string
  icon?: ReactNode
  children: ReactNode
  footer?: ReactNode
  onClose?: () => void
  closeDisabled?: boolean
  wide?: boolean
}

export function Modal({
  title,
  subtitle,
  icon,
  children,
  footer,
  onClose,
  closeDisabled = false,
  wide = false
}: ModalProps) {
  useEffect(() => {
    if (!onClose) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !closeDisabled) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, closeDisabled])

  return (
    <div className="modal-overlay" role="presentation">
      <div
        className={wide ? 'modal modal--wide' : 'modal'}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header className="modal__header">
          <div className="modal__heading-wrap">
            {icon ? <span className="modal__icon">{icon}</span> : null}
            <div>
              <h2 className="modal__heading">{title}</h2>
              {subtitle ? <p className="modal__subtitle">{subtitle}</p> : null}
            </div>
          </div>
          {onClose ? (
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              disabled={closeDisabled}
              title="Закрыть (Esc)"
              aria-label="Закрыть"
            >
              <X size={18} />
            </button>
          ) : null}
        </header>
        <div className="modal__body">{children}</div>
        {footer ? <footer className="modal__footer">{footer}</footer> : null}
      </div>
    </div>
  )
}
