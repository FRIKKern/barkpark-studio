import {useEffect, useState} from 'react'
import {usePaneNavigate} from './PaneLink'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {docQuery, type Doc} from '../lib/data'
import {historyQuery, restoreRevision} from '../lib/history'
import {deletedPoll, deletedState} from '../lib/deleted'
import {applyServer, reapply, reasonOf, unsavedFor, useSaveState} from '../lib/edits'
import {keptAt} from '../lib/kept-words'
import {openAfter, type Pane} from '../lib/panes'
import {heldOnRestore} from '../lib/schedule-read'
import {scheduleQuery} from '../lib/schedules'
import {toast} from './Toasts'
import {ReadOnlyIcon} from './icons'
import {intlTag, t as tt, useLocale, useT} from '../lib/i18n'

// J32, Sanity's document banners for what someone else did to what you have open:
//  - the doc was deleted: "This document has been deleted." + Restore most recent revision;
//  - the reference this pane was opened from now points elsewhere ("has changed" +
//    Reload reference) or nowhere ("has been removed" + Close reference).
// Edits by others to the open doc need no banner: they arrive live (J05).

/**
 * Is this missing doc one that was deleted (its history ends in a delete), rather
 * than a new id? `undefined` while that is being found out. Barkpark keeps a doc's
 * history after a delete, so this holds after a reload too. A doc with history but
 * no delete yet is read again for a few seconds (lib/deleted.ts) before it shows as
 * "not found", which would hide its kept edits.
 */
export function useDeleted(type: string, id: string, missing: boolean): boolean | undefined {
  const qc = useQueryClient()
  const query = historyQuery(type, id)
  const {data: revisions, isError} = useQuery({
    ...query,
    enabled: missing,
    staleTime: 0,
    refetchInterval: (q) => (missing ? deletedPoll(q.state.data, q.state.dataUpdateCount) : false),
  })
  if (!missing) return false
  return deletedState(revisions, qc.getQueryState(query.queryKey)?.dataUpdateCount ?? 0, isError)
}

export function DeletedBanner({type, id}: {type: string; id: string}) {
  const t = useT()
  const qc = useQueryClient()
  const {data: revisions} = useQuery(historyQuery(type, id))
  const locale = useLocale()
  const [busy, setBusy] = useState(false)
  // J32 widen: what was typed as it was deleted (or kept in this browser since) goes
  // back on top of the restored revision; Sanity loses it.
  const [unsaved, setUnsaved] = useState<Awaited<ReturnType<typeof unsavedFor>>>(null)
  // A canvas's words (the body) are kept on their own (D21), and its "Put the words back"
  // offers them once the doc is back (task-89b5c425ca8b4506).
  const [words, setWords] = useState<number | null>(null)
  useEffect(() => {
    let live = true
    void unsavedFor(id).then((u) => live && setUnsaved(u))
    setWords(keptAt(type, id))
    return () => void (live = false)
  }, [type, id])
  const keptSince = Math.max(unsaved?.at ?? 0, words ?? 0)
  // The newest snapshot that is the doc itself, not the delete.
  const last = revisions?.find((r) => r.action !== 'delete')
  const restore = async () => {
    if (!last) return
    setBusy(true)
    try {
      const restored = (await restoreRevision({data: {id: last.id, type}})) as unknown as Doc
      applyServer(qc, restored)
      if (unsaved) {
        // Still scheduled (or its schedule unread): the draft is locked until Pause to edit, so the
        // kept edits stay kept and come back then, not written into it (barkpark#26645).
        // Read fresh, not the 10 s cache: one scheduled moments ago must hold them too.
        await reapply(qc, restored, unsaved.fields, {held: await heldOnRestore(qc, scheduleQuery(id, type))})
      }
      await qc.invalidateQueries({queryKey: ['history', id]})
      await qc.invalidateQueries({queryKey: ['list', type]})
    } catch (e) {
      toast({tone: 'critical', title: tt('Could not restore the document'), description: reasonOf((e as Error).message) ?? (e as Error).message})
    } finally {
      setBusy(false)
    }
  }
  return (
    // Sanity's: neutral, the read-only icon, on top of the pane (DocumentPane's banners).
    <div className="pane-banner" data-tone="neutral" role="alert">
      <span className="pane-banner-text">
        <ReadOnlyIcon />
        {t('This document has been deleted.')}
        {keptSince > 0 && <> {t('Your unsaved edits from {date} are kept in this browser and come back with it.', {date: new Date(keptSince).toLocaleTimeString(intlTag(locale), {hour: 'numeric', minute: '2-digit'})})}</>}
      </span>
      {last && (
        <button type="button" className="btn" disabled={busy} onClick={restore}>
          {busy ? t('Restoring…') : t('Restore most recent revision')}
        </button>
      )}
    </div>
  )
}

/** The doc id a reference value points at: Barkpark's plain id, or Sanity-shaped {_ref}. */
const refId = (v: unknown): string | undefined => (typeof v === 'string' ? v : v && typeof v === 'object' ? ((v as {_ref?: string})._ref ?? undefined) : undefined)

/** The value at a pane's parentRefPath ("author", "seo.image", "links[_key==\"l2\"].target"). */
export function valueAtRefPath(doc: unknown, path: string): unknown {
  let cur = doc
  for (const step of path.split('.')) {
    const m = step.match(/^([^[]+)(?:\[_key=="([^"]+)"\])?$/)
    if (!m || !cur || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[m[1]!]
    if (m[2] !== undefined) cur = Array.isArray(cur) ? cur.find((x) => (x as {_key?: string})?._key === m[2]) : undefined
  }
  return cur
}

/** In a pane opened from a reference: the parent's reference no longer leads here. */
export function ReferenceBanner({panes, index, closeHref}: {panes: Pane[]; index: number; closeHref: string}) {
  const t = useT()
  const navigate = usePaneNavigate()
  const pane = panes[index] as Extract<Pane, {kind: 'doc'}>
  const parent = panes[index - 1]
  const parentDoc = parent?.kind === 'doc' ? parent : undefined
  const {creating, state} = useSaveState(pane.id)
  const {data: doc} = useQuery({...docQuery(parentDoc?.type ?? '', parentDoc?.id ?? ''), enabled: !!parentDoc && !!pane.parentRefPath})
  if (!parentDoc || !pane.parentRefPath || !doc) return null
  if (creating) return (
    <div className="pane-banner" role={state === 'error' ? 'alert' : 'status'}>
      <span>{state === 'error' ? t('Could not create the document. Retrying…') : t('This document has not been created yet. Your edits are kept here.')}</span>
    </div>
  )
  const now = refId(valueAtRefPath(doc, pane.parentRefPath))
  if (now === pane.id) return null
  if (!now)
    return (
      <div className="pane-banner" role="alert">
        <span>{t('This reference has been removed since you opened it.')}</span>
        <button type="button" className="btn" onClick={() => navigate({href: closeHref})}>
          {t('Close reference')}
        </button>
      </div>
    )
  return (
    <div className="pane-banner" role="alert">
      <span>{t('This reference has changed since you opened it.')}</span>
      <button
        type="button"
        className="btn"
        onClick={() => navigate({href: openAfter(panes.slice(0, index), index - 1, {kind: 'doc', id: now, type: pane.type, parentRefPath: pane.parentRefPath})})}
      >
        {t('Reload reference')}
      </button>
    </div>
  )
}
