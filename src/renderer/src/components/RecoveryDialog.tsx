// Восстановление несохранённых страниц после сбоя приложения.
import { AlertTriangle, RotateCcw, Trash2 } from 'lucide-react'
import type { RecoveryItem } from '@shared/types'
import { Modal } from './Modal'

export interface RecoveryDialogProps {
  items: RecoveryItem[]
  busy: boolean
  onRestore: (item: RecoveryItem) => void
  onDiscard: (item: RecoveryItem) => void
  onClose: () => void
}

function formatTime(value: number): string {
  try {
    return new Date(value).toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    })
  } catch {
    return ''
  }
}

export function RecoveryDialog({ items, busy, onRestore, onDiscard, onClose }: RecoveryDialogProps) {
  return (
    <Modal
      title="Восстановление после сбоя"
      subtitle="Есть несохранённые правки. Их можно восстановить или удалить."
      icon={<AlertTriangle size={19} />}
      onClose={busy ? undefined : onClose}
      closeDisabled={busy}
      wide
      footer={
        <button type="button" className="btn btn--ghost" onClick={onClose} disabled={busy}>
          Позже
        </button>
      }
    >
      <div className="recovery">
        {items.map((item) => (
          <div key={item.relPath} className="recovery__row">
            <div className="recovery__text">
              <div className="recovery__path" title={item.relPath}>
                {item.relPath}
              </div>
              <div className="recovery__meta">{formatTime(item.savedAt)}</div>
            </div>
            <div className="recovery__actions">
              <button
                type="button"
                className="btn btn--primary btn--sm"
                onClick={() => onRestore(item)}
                disabled={busy}
              >
                <RotateCcw size={14} /> Восстановить
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => onDiscard(item)}
                disabled={busy}
                title="Удалить сохранённую копию"
              >
                <Trash2 size={14} /> Удалить
              </button>
            </div>
          </div>
        ))}
      </div>
    </Modal>
  )
}
