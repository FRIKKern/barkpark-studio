import {useId, useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {useNavigate} from '@tanstack/react-router'
import {schemaOf, schemasQuery} from '../lib/data'
import {choicesFor, startNew, type Choice} from '../lib/templates'
import {focusFirstField} from '../lib/focus'
import {panesPath} from '../lib/panes'
import {useFocusScope} from '../lib/focus-scope'
import {useCanWrite} from '../lib/session'
import {Add, Close, Search} from './icons'
import {DeskIcon} from './DeskIcon'
import {toast} from './Toasts'
import {collate, t as tBrowser, useT} from '../lib/i18n'
import {acceptsWord} from '../lib/hotkeys'
import {offersNew} from '../lib/creatable'

// J37, Sanity's navbar "+" ("Create new document"): a filterable list of the
// types, A–Z; picking one opens a new document of it as the type's list + the
// doc, created on its first edit like the list's own "+" (J18). Singletons are
// never offered (B13). J18: a type's templates are offered beside it, A–Z by title.
export function NewDocMenu() {
  const t = useT()
  const {data: schemas = []} = useQuery(schemasQuery)
  const qc = useQueryClient()
  const navigate = useNavigate()
  const {canWrite, createReason} = useCanWrite()
  const [open, setOpen] = useState(false)
  return (
    <div className="menu-wrap new-doc">
      <button type="button" className="icon-btn" aria-label={t('Create new document')} data-tip={t('New document…')} title={canWrite ? undefined : createReason} disabled={!canWrite} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Add />
      </button>
      {open && (
        <TypePicker
          choices={schemas.filter((s) => offersNew(s)).flatMap((s) => choicesFor(schemas, s.name)).sort((a, b) => collate(a.title, b.title))}
          onClose={() => setOpen(false)}
          onPick={(choice) => {
            setOpen(false)
            const id = crypto.randomUUID()
            startNew(qc, schemas, choice, id).catch((err) => toast({tone: 'critical', title: tBrowser('Could not create the document'), description: (err as Error).message}))
            void navigate({href: panesPath([{kind: 'types'}, {kind: 'list', type: choice.type}, {kind: 'doc', id, type: choice.type, template: choice.id}])})
            focusFirstField(id)
          }}
        />
      )}
    </div>
  )
}

function TypePicker({choices, onPick, onClose}: {choices: Choice[]; onPick: (choice: Choice) => void; onClose: () => void}) {
  const tr = useT()
  const {data: schemas = []} = useQuery(schemasQuery)
  const scope = useFocusScope<HTMLDivElement>({onDismiss: onClose})
  const [find, setFind] = useState('')
  // As Sanity's, nothing is lit until the arrow keys move (Enter then opens nothing by accident).
  const [active, setActive] = useState(-1)
  const id = useId()
  const shown = choices.filter((t) => t.title.toLowerCase().includes(find.trim().toLowerCase()))
  const at = Math.min(active, shown.length - 1)
  return (
    <>
    {/* Under 600 px Sanity's picker is a dialog: a layer over the window, a title and a close. */}
    <div className="new-doc-backdrop" onMouseDown={onClose} />
    <div ref={scope} className="popover new-doc-popover" onBlur={(e) => !e.currentTarget.parentElement?.contains(e.relatedTarget) && onClose()}>
      <header className="new-doc-head">
        <h2>{tr('Create new document')}</h2>
        <button type="button" className="icon-btn" aria-label={tr('Close dialog')} onClick={onClose}>
          <Close />
        </button>
      </header>
      <div className="command-find">
        <Search />
        <input
          autoFocus
          data-autofocus
          role="combobox"
          aria-label={tr('Search document types')}
          placeholder={tr('Search document types')}
          aria-expanded={shown.length > 0}
          aria-controls={shown.length ? id : undefined}
          aria-activedescendant={at >= 0 ? `${id}-${at}` : undefined}
          value={find}
          onChange={(e) => (setFind(e.target.value), setActive(-1))}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') (e.preventDefault(), setActive(Math.min(at + 1, shown.length - 1)))
            else if (e.key === 'ArrowUp') (e.preventDefault(), setActive(Math.max(at - 1, 0)))
            else if (acceptsWord(e)) e.stopPropagation()
            else if (e.key === 'Enter' && shown[at]) (e.preventDefault(), onPick(shown[at]!))
          }}
        />
      </div>
      {shown.length > 0 ? (
        <div role="listbox" id={id} aria-label={tr('New document')} className="command-list">
          {shown.map((t, i) => (
            <div key={t.id} id={`${id}-${i}`} role="option" aria-selected={i === at} className="command-item" onMouseEnter={() => setActive(i)} onMouseDown={(e) => (e.preventDefault(), onPick(t))}>
              {/* A type that names an icon shows it before its title, as Sanity's (Category's tag); others none. */}
              {(() => {
                const s = schemaOf(schemas, t.type)
                return s?.icon && s.iconSvg ? <DeskIcon name={s.icon} svg={s.iconSvg} /> : null
              })()}
              {t.title}
            </div>
          ))}
        </div>
      ) : (
        <p className="command-empty">
          {tr('No results for')} <strong>{find}</strong>
        </p>
      )}
    </div>
    </>
  )
}
