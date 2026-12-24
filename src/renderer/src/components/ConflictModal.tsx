// Диалог конфликта: файл изменили вне приложения, пока в редакторе есть правки.
// Пользователь обязан выбрать один из двух вариантов — так автосохранение
// не может случайно затереть чужую версию файла.
import { HardDriveDownload, ShieldAlert, UserRoundPen } from 'lucide-react'
import { Spinner } from './Spinner'
import { Modal } from './Modal'

export interface ConflictModalProps {
  pagePath: string
  busy: boolean
  onReload: () => void
  onKeepMine: () => void
}

export function ConflictModal({ pagePath, busy, onReload, onKeepMine }: ConflictModalProps) {
  return (
    <Modal
      title="Файл изменён вне приложения"
      subtitle={pagePath}
      icon={<ShieldAlert size={20} />}
      closeDisabled
      footer={
        <>
          <button type="button" className="btn btn--secondary" onClick={onReload} disabled={busy}>
            <HardDriveDownload size={16} />
            Загрузить с диска
          </button>
          <button type="button" className="btn btn--primary" onClick={onKeepMine} disabled={busy}>
            {busy ? <Spinner size={15} /> : <UserRoundPen size={16} />}
            Оставить мои изменения
          </button>
        </>
      }
    >
      <p className="conflict__text">
        Файл этой страницы был сохранён другой программой (редактор, git, синхронизация) после
        того, как вы начали правку. Чтобы не потерять чужие изменения, автосохранение остановлено.
      </p>
      <p className="conflict__text">
        <strong>Загрузить с диска</strong> — показать версию файла с диска, ваши правки будут
        отброшены.
        <br />
        <strong>Оставить мои изменения</strong> — записать текст из редактора поверх версии с диска.
      </p>
    </Modal>
  )
}
