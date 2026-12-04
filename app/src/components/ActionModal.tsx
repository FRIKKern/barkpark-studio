import type {ReactNode} from 'react'
import {DialogBox} from './FocusScopes'
import {Close as CloseIcon} from './icons'
import {useT} from '../lib/i18n'

// J65: a plugin action's own dialog (Sanity's `dialog` and `popover` kinds): its header, its
// content and its footer. Escape, the backdrop or the close button close it (`onClose`).
export function ActionModal({title, header, content, footer, onClose}: {title: string; header?: ReactNode; content: ReactNode; footer?: ReactNode; onClose: () => void}) {
  const t = useT()
  return (
    <div className="dialog-backdrop pane-confirm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <DialogBox className="dialog pane-confirm" aria-modal="true" aria-label={typeof header === 'string' ? header : title} onClose={onClose}>
        <header>
          <h2>{header ?? title}</h2>
          <button type="button" className="icon-btn" aria-label={t('Close dialog')} onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        <div className="dialog-body">{content}</div>
        {footer != null && <footer>{footer}</footer>}
      </DialogBox>
    </div>
  )
}
