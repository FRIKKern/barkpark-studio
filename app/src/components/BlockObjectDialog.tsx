import {useCallback, useContext, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref} from 'react'
import {flushSync} from 'react-dom'
import {DialogBox, PaneOverlay} from './FocusScopes'
import {EditPathContext, FieldConfigPathContext, FieldView, OpenedByHandContext, OpenObjectsContext, ParentContext, UrlPathContext, type OpenRef} from './Fields'
import {Close as CloseIcon} from './icons'
import {unsavedElsewhere} from '../lib/edits'
import {useT} from '../lib/i18n'
import {messageText, type LocalizedMessage} from '../lib/localized-message'
import type {Field} from '../lib/data'
import {changeAt, within} from '../lib/paths'
import {HeldValueContext, type Change} from './late-change'
import {foldsOnTheWay} from '../lib/item-fields'

/** What the canvas asks (editBlockObject, Barkpark EMBED-CONTRACT 1.5). */
export type BlockObjectRequest = {
  type: string
  title: string
  inline: boolean
  fields: Field[]
  value: {type: string} & Record<string, unknown>
  error: {field: string | null; message: LocalizedMessage} | null
}

// J11: Sanity edits a block object in a modal over the pane, with the same inputs as
// any object; ours too (the canvas's own popover was a small form beside the block).
// Edits apply as you make them in Sanity; here they go to the canvas when the dialog
// closes, as one change. Nothing changed answers null: nothing is inserted or edited.
// The Portable Text input (S4b) edits a markDef here too, with Remove for its annotation.
type ObjectValue = Record<string, unknown> | null
export function BlockObjectDialog({request, path, dialogId, configPath = path, readOnly, openRef, onDone, onRemove, removeLabel, saveBeforeJump}: {
  request: BlockObjectRequest
  path: string
  dialogId?: string
  configPath?: string
  readOnly?: boolean
  openRef: OpenRef
  onDone: (value: ObjectValue) => void
  onRemove?: () => void
  removeLabel?: string
  saveBeforeJump?: {ref: Ref<() => boolean>; save: (value: ObjectValue) => boolean}
}) {
  const t = useT()
  const [value, setValue] = useState(request.value)
  const change = useCallback((field: string, make: Change) => setValue((s) => changeAt(s, field.slice(path.length + 1), make)), [path])
  const parentConfigPath = useContext(FieldConfigPathContext)
  const configPathOf = useCallback((field: string) => parentConfigPath(within(field, path) ? configPath + field.slice(path.length) : field), [parentConfigPath, path, configPath])
  const urlPath = useContext(UrlPathContext)
  const fromLink = !!(dialogId && urlPath && urlPath !== dialogId && within(urlPath, dialogId))
  const openedByHand = useContext(OpenedByHandContext)
  const opened = useContext(OpenObjectsContext)
  const openFolds = useEffectEvent((id: string, target: string) => {
    foldsOnTheWay(request.fields, target.slice(id.length + 1), id).forEach((key) => opened?.toggle(key, true))
  })
  useLayoutEffect(() => {
    if (dialogId && urlPath?.startsWith(`${dialogId}.`)) openFolds(dialogId, urlPath)
  }, [dialogId, urlPath])
  // Focus on the first field (the one an error names, when asked again), as Sanity's
  // modal does: once the body is in the pane (a portal, a render later), and two
  // frames on, after the dialog's own focus and the canvas taking focus back.
  const body = useCallback(
    (el: HTMLDivElement | null) => {
      if (!el || (fromLink && !request.error)) return
      let afterFocus = 0
      const frame = requestAnimationFrame(() => {
        afterFocus = requestAnimationFrame(() => {
          // A field's input carries its path as id (FieldView).
          const named = request.error?.field ? el.querySelector<HTMLElement>(`#${CSS.escape(`${path}.${request.error.field}`)}`) : null
          ;(named ?? el.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea'))?.focus()
        })
      })
      return () => { cancelAnimationFrame(frame); cancelAnimationFrame(afterFocus) }
    },
    [request, path, fromLink],
  )
  const changes = JSON.stringify(value) !== JSON.stringify(request.value) ? value : null
  const dirty = changes !== null
  useLayoutEffect(() => {
    if (!dirty) return
    const pending = () => true
    unsavedElsewhere.add(pending)
    return () => void unsavedElsewhere.delete(pending)
  }, [dirty])
  useImperativeHandle(saveBeforeJump?.ref, () => () => saveBeforeJump?.save(changes) ?? true)
  const close = () => onDone(changes)
  const latestClose = useRef(close)
  latestClose.current = close
  // The press comes before the browser moves focus. So the field is left here first, which commits what
  // is typed in it, and drawn, as Escape does (useTypedText): the close then has the new value.
  const pressOutside = () => {
    flushSync(() => (document.activeElement as HTMLElement | null)?.blur())
    latestClose.current()
  }
  const problem = request.error && (request.fields.find((f) => f.name === request.error!.field)?.title ?? request.error.field)
  return (
    <PaneOverlay>
      <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && pressOutside()}>
        <DialogBox id={dialogId} className="dialog item-dialog" aria-modal="true" aria-label={request.title} onClose={close} data-block-object={request.type}>
          <header>
            <h2>{request.title}</h2>
            <button type="button" className="icon-btn" aria-label={t('Close dialog')} onClick={close}>
              <CloseIcon />
            </button>
          </header>
          <div className="dialog-body item-fields" ref={body}>
            {request.error && (
              <p className="pd-conflict" role="alert">
                {problem ? `${problem}: ` : ''}
                {request.error.message === 'Required' ? t('Required') : messageText(request.error.message, t)}
              </p>
            )}
            <fieldset className="form-fields" disabled={readOnly}>
              {/* The dialog's value goes back as one change when it closes: no subfield writes its own path to the document. */}
              <EditPathContext.Provider value={null}>
              <HeldValueContext.Provider value={change}>
                <FieldConfigPathContext.Provider value={configPathOf}>
                  <OpenedByHandContext.Provider value={openedByHand && !fromLink}>
                    <ParentContext.Provider value={value}>
                      {request.fields.map((f) => (
                        <FieldView key={f.name} field={f} path={`${path}.${f.name}`} value={value[f.name]} openRef={openRef} readOnly={readOnly} onChange={(v) => setValue((s) => ({...s, [f.name]: v}))} />
                      ))}
                    </ParentContext.Provider>
                  </OpenedByHandContext.Provider>
                </FieldConfigPathContext.Provider>
              </HeldValueContext.Provider>
              </EditPathContext.Provider>
            </fieldset>
            {!request.fields.length && <p className="muted">{t('This type has no fields to edit.')}</p>}
          </div>
          {onRemove && (
            <footer>
              <button type="button" className="btn danger" onClick={onRemove}>
                {removeLabel ?? t('Remove')}
              </button>
            </footer>
          )}
        </DialogBox>
      </div>
    </PaneOverlay>
  )
}
