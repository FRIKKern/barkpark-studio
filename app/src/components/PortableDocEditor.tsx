import {useZone} from '../lib/now'
import {useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {anyDocQuery, docQuery, previewTitle, schemaOf, searchAllDocs, type Doc, type Schema} from '../lib/data'
import {canvasAtLeast, loadCanvas} from '../lib/canvas-bundle'
import {applyBlockOps, readBlocks, type Block, type BlockOp, type Blocks, type BlockVersion, type OpsResult, type Rev} from '../lib/blocks'
import {canvasLocked, checksCanvasBatch, docLocked} from '../lib/doc-lock'
import {paceMs, paced} from '../lib/write-pace'

import {toast} from './Toasts'
import {bodyHistory, canvasMemoryDrafts, isNetworkError, OFFLINE_RETRY_MS, registerBody, setCanvasOffline, setCanvasProblem, setCanvasStalled, STALL_MS, unsavedElsewhere} from '../lib/edits'
import {usePersonNamer} from '../lib/person'
import {existingAsset} from '../lib/upload'
import {assetUrl} from '../lib/image'
import {AssetPicker} from './ImageInput'
import {previewSubtitle} from './Preview'
import {BlockObjectDialog, type BlockObjectRequest} from './BlockObjectDialog'
import {fleetQuery, paintFleet, type FleetBlocks} from '../lib/fleet'
import {useLive} from '../lib/live'
import {reportSelection, usePresences, type CaretSelection} from '../lib/presence'
import {detachMaster, insertMaster, mastersQuery, pinMaster, saveMaster, type Master, type MasterResult} from '../lib/paper-masters'
import {ago, t as translate, useCanvasStrings, useT, useLocale} from '../lib/i18n'
import {messageText, type LocalizedMessage} from '../lib/localized-message'
import {meQuery} from '../lib/session'
import {finishKept, keep, keptKey, keptText, missingKeptTarget, putBackOps, readKept, restoreOps, sameOffer, type Kept} from '../lib/kept-words'
import {editedBy} from '../lib/history'
import {useRouter} from '@tanstack/react-router'
import {FindBar, findKey, type FindCanvas} from './FindBar'
import {InlineComments} from './InlineComments'
import {CanvasChrome} from './CanvasChrome'
import {focusCanvas} from '../lib/canvas-focus'


// Freeform (decision 0004): Barkpark's own <bp-paper-canvas>, hosted by its
// EMBED-CONTRACT "HTTP host" recipe (paper-editor/EMBED-CONTRACT.md @cad5a11f7).
// Blocks in; `bp-canvas-ops` batches out, each saved fenced on the doc's rev; the saved
// doc goes back in as the canvas's own echo, then the batch is acknowledged. A refused
// batch keeps the edit on screen with Retry / Discard.

// The canvas's one write (a batch, Put the words back, Undo of another's edit), past the lock where
// edits are written (lib/doc-lock.ts): refused for a doc every pane shows locked, and for a field
// this person may not change (a field canvas's field; any field of the whole-document canvas), as
// Barkpark refuses a batch, so its words stay kept on this computer with the reason.
class CanvasSaveError extends Error {
  constructor(readonly reason: LocalizedMessage) {
    super(messageText(reason, translate))
  }
}
const canvasErrorMessage = (error: unknown) => error instanceof CanvasSaveError ? error.reason : (error as Error).message

const differentPaper: LocalizedMessage = (t) => t('The paper version changed. Reload before editing.')
const sameVersion = (a: BlockVersion, b: BlockVersion) => a.paperId === b.paperId && a.rev === b.rev && a.bpmlView === b.bpmlView

type OpsArgs = Parameters<typeof applyBlockOps>[0]
const refusal = (key: string): OpsResult<LocalizedMessage> => ({ok: false, status: 423, message: (t) => t(key), rev: ''})
const sendOps = async (args: OpsArgs): Promise<OpsResult<LocalizedMessage>> => {
  const {type, id, field, ifRev, ops} = args.data
  if (docLocked(id)) return refusal('This document is read-only here: nothing was saved.')
  if (canvasLocked(id, field)) return refusal('Part of this document is read-only for you: nothing was saved.')
  const strictRev = !!field && checksCanvasBatch(id, field)
  if (field && strictRev) {
    const {doc, rev} = await readBlocks(type, id, field, true)
    if (rev !== ifRev) return {ok: false, status: 412, message: (t) => t('Someone else changed this document'), rev: ifRev, actual: rev}
    if (!doc || !checksCanvasBatch(id, field) || docLocked(id) || canvasLocked(id, field, {doc, ops: ops as BlockOp[]})) {
      return refusal('Part of this document is read-only for you: nothing was saved.')
    }
  }
  return (await applyBlockOps({data: {...args.data, strictRev}})) as unknown as OpsResult
}

/** The element's host-facing surface (barkpark api/assets/paper-editor/src/canvas/index.js). */
type Canvas = HTMLElement & {
  blocks: Block[]
  acknowledgedSaves: boolean
  acknowledgeOps(seq: number, saved: boolean): boolean
  identifyOpsRequest(seq: number, requestId: string, previousRequestId?: string | null): boolean
  /** `refusal.reason`: the server's "path: why"; a refused inline-object save reopens its dialog on that field. */
  discardInflightOps(seq: number, refusal?: {reason: string}): boolean
  resendPendingOps(): boolean
  flushPendingChanges?(): boolean
  applyServerBlocks(blocks: Block[], echo: {mode: 'own-stale'; requestId: string}): void
  applyServerBlocksIfIdle(blocks: Block[]): boolean
  resolveConflictWithServerBlocks(blocks: Block[]): void
  linkPreviewSource: ((t: LinkTarget) => Promise<{title?: string; excerpt?: string; href?: string; subtitle?: string; badge?: string} | null>) | null
  wikilinkSource: ((query: string) => Promise<{title: string; id: string; type: string; doc?: Doc}[]>) | null
  /** Barkpark canvas 1.10.0: one step of its own history (with `bp-canvas-history`). */
  undo?: () => boolean
  redo?: () => boolean
  mediaUploader: ((file: File) => Promise<{src?: string; url?: string; alt?: string}>) | null
  /** J11: the studio's own image dialog for the canvas's Image insert and an image's Select (Barkpark contract 1.4). */
  mediaPicker?: ((request: {kind: 'insert' | 'replace'; current: {src: string; alt: string | null} | null}) => Promise<{src: string; alt?: string} | null>) | null
  /** J11: the studio's own modal for a declared block or inline object (Barkpark contract 1.5). */
  editBlockObject?: ((request: BlockObjectRequest) => Promise<Record<string, unknown> | null>) | null
  hasPendingChanges(): boolean
  focusBlock(id: string): boolean
  focusSelection?: () => boolean
  /** D11: the other editors' carets (decorations only). */
  setRemoteSelections(list: ({id: string; name: string; color: string} & CaretSelection)[]): void
  /** What the author has now, saved or not (D21). */
  recoverySnapshot?(): {blocks?: Block[]} | null
}

type LinkTarget = {kind: 'link' | 'wikilink'; href: string | null; target: string | null; docId: string | null; alias: string | null}


/**
 * Two block lists say the same thing: block ids aside (a paste mints new ids), keys in
 * any order, a block's plain `text` the same as one text run, and an empty label the same
 * as none (the canvas writes one for the other). Every label with words counts.
 */
const sameContent = (a: Block[], b: Block[]) => {
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(strip)
    if (!v || typeof v !== 'object') return v
    const o = {...(v as Record<string, unknown>)}
    if (typeof o.text === 'string' && !('content' in o) && 'type' in o && o.type !== 'text') (o.content = [{type: 'text', value: o.text}]), delete o.text
    return Object.fromEntries(Object.keys(o).filter((k) => k !== 'id' && (k !== 'label' || o[k])).sort().map((k) => [k, strip(o[k])]))
  }
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b))
}

type Save =
  | {state: 'idle' | 'saved' | 'saving' | 'pending' | 'stalled' | 'recovering' | 'restoring' | 'undoing' | 'offline'; problem?: never}
  | {state: 'conflict' | 'error'; problem: Problem}
type Current = () => boolean
type MasterAction = (write: (slug: string) => Promise<unknown>, title: string) => Promise<void>
type LiveRender = {kind: 'live'; blocks: Block[]; current: Current; applied: () => void}
type Replacement =
  | LiveRender
  | {kind: 'initial' | 'load' | 'discard' | 'restore' | 'undo'; blocks: Block[]}
  | {kind: 'echo'; blocks?: Block[]; seq: number; requestId: string}
// D20: who wrote the version that won, and when (the card names them, not revision ids).
type Problem = {message: LocalizedMessage; kept?: boolean; conflict?: {server: Blocks | null; who?: string | null}}

/**
 * `field`: edit that richText field's own block list (J10) instead of the document's;
 * `vocabulary`: the field's declared blocks/styles/marks (the schema's `blocks`), which
 * the canvas offers and enforces, as Barkpark's LiveView stamps it (`data-vocabulary`);
 * `labels`: field name → title, shown on the bound field blocks that carry no label;
 * `openDoc`: where a wikilink goes (D06);
 * `label` / `labelledBy`: the editable area's accessible name (F13);
 * `commentsTitle`: a field canvas takes inline comments on its text, named so.
 */
export function PortableDocEditor({type, id, field, deferForWake, vocabulary, labels, openDoc, label, labelledBy, editable = true, commentsTitle}: {
  type: string
  id: string
  field?: string
  deferForWake?: (retry: () => void) => boolean
  vocabulary?: unknown
  labels?: Record<string, string>
  /** D06: open a linked doc (a wikilink) in the next pane. */
  openDoc?: (id: string, type: string) => void
  label?: string
  labelledBy?: string
  editable?: boolean
  commentsTitle?: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const t = useT()
  const locale = useLocale()
  const zone = useZone()
  // The canvas's own words (its chrome: block handle, slash menu, bubble), in the editor's
  // language: Barkpark's map (lib/i18n), read from the nearest data-strings when it mounts.
  const canvasStrings = useCanvasStrings()
  // D14: a paper's task blocks show Barkpark's live previews (lib/fleet.ts).
  const paper = type === 'paper' && !field
  const {data: fleet} = useQuery({...fleetQuery(id), enabled: paper})
  useLive([], paper && fleet && Object.keys(fleet).length ? ['task'] : [])
  const fleetRef = useRef<FleetBlocks | undefined>(undefined)
  fleetRef.current = fleet
  const emptyText = t('Nothing to show yet.')
  useEffect(() => {
    const root = host.current
    if (!paper || !root) return
    // The canvas draws (and redraws) the holes; paint whatever is there, once a frame.
    let frame = 0
    const paint = () => {
      frame = 0
      if (fleetRef.current) paintFleet(root, fleetRef.current, emptyText)
    }
    const watch = new MutationObserver(() => void (frame ||= requestAnimationFrame(paint)))
    watch.observe(root, {childList: true, subtree: true})
    paint()
    return () => (watch.disconnect(), cancelAnimationFrame(frame))
  }, [paper, fleet, emptyText])
  // D13: a Bulldocs paper's own canvas offers its masters (never a field canvas).
  const mastersOn = paper && editable
  const {data: masters} = useQuery({...mastersQuery(id), enabled: mastersOn})
  // Linked master blocks (`master-ref`): the canvas shows a chip; their note and
  // Pin / Unpin / Detach are ours, as LiveView draws them outside its canvas.
  const [linked, setLinked] = useState<LinkedRef[]>([])
  const track = (blocks: Block[]) => mastersOn && setLinked(blocks.filter((b) => b.type === 'master-ref').map((b) => ({id: b.id, master: String(b.master ?? ''), pinned: b.version != null})))
  const masterActions = useRef<MasterAction | null>(null)
  const qc = useQueryClient()
  const openDocRef = useRef(openDoc)
  openDocRef.current = openDoc
  const vocabularyKey = vocabulary ? JSON.stringify(vocabulary) : ''
  const canvas = useRef<Canvas | null>(null)
  // The mounted canvas, for what renders beside it (inline comments).
  const [mounted, setMounted] = useState<Canvas | null>(null)
  // D11, shared carets: everyone else's caret in this document, in their presence color.
  // A caret in another canvas of the same document names blocks this one hasn't, and
  // the canvas drops it.
  const nameOf = usePersonNamer()
  const remote = usePresences()
    .filter((p) => p.documentId === id && p.selection)
    .map((p) => ({id: p.sessionId, name: nameOf(p.name) ?? p.name, color: p.color, ...p.selection!}))
  const remoteRef = useRef(remote)
  remoteRef.current = remote
  const remoteKey = JSON.stringify(remote)
  useEffect(() => canvas.current?.setRemoteSelections(remoteRef.current), [remoteKey])
  // The canvas emits synchronously, including inside discard and acknowledge.
  // Publish each transition to its event handlers before asking React to paint.
  const loop = useRef({version: {rev: ''} as BlockVersion, sequence: 0, lastSent: 0, save: {state: 'idle'} as Save})
  // Keep the logical pane id for permissions. The exact row selected by
  // the canvas read travels with its proof, including through a save receipt.
  const paperRow = ({paperId}: BlockVersion) => {
    const selected = qc.getQueryData<Doc>(['doc', id])?._id
    if (!paperId || (selected && selected !== paperId) || (canvas.current && paperId !== loop.current.version.paperId)) {
      throw new CanvasSaveError(differentPaper)
    }
    return paperId
  }
  const fence = (version: BlockVersion) => ({
    ifRev: version.rev,
    ...(paper && {paperId: paperRow(version)}),
    ...(version.bpmlView && {bpmlView: version.bpmlView}),
  })
  const [save, renderSave] = useState<Save>(loop.current.save)
  const problem = save.problem
  const setSave = (next: Save) => {
    const previous = loop.current.save.state
    loop.current.save = next
    if (previous === 'offline' || next.state === 'offline') setCanvasOffline(id, field ?? '', next.state === 'offline')
    setCanvasStalled(id, field ?? '', next.state === 'stalled' || next.state === 'recovering' ? next.state : null)
    renderSave(next)
  }
  const [deferred, setDeferred] = useState<LiveRender | null>(null)
  const begin = (): Current => {
    setDeferred(null)
    const sequence = ++loop.current.sequence
    return () => sequence === loop.current.sequence
  }
  const busy = () => ['saving', 'recovering', 'stalled', 'restoring', 'undoing'].includes(loop.current.save.state)
  const blocked = () => !!loop.current.save.problem || loop.current.save.state === 'offline'
  // D22: the server's blocks as this canvas last read them, and the other writer's
  // edit those became (Barkdown's agent-edit row): Undo puts `before` back.
  const base = useRef<Blocks | null>(null)
  const readBase = async (current: Current) => {
    const result = await readBlocks(type, id, field)
    if (current()) base.current = result
    return result
  }
  const [otherEdit, setOtherEdit] = useState<{before: Block[]; after: BlockVersion; who: string | null} | null>(null)
  // B11: closing the tab asks first while this canvas holds a batch not yet saved or refused.
  const hasUnsavedWords = () => blocked() || !!canvas.current?.hasPendingChanges()
  // The document's footer says it too (lib/edits.ts setCanvasProblem).
  useEffect(() => {
    setCanvasProblem(id, field ?? '', problem ? problem.message : null)
    return () => setCanvasProblem(id, field ?? '', null)
  }, [id, field, problem?.message])
  useEffect(() => {
    unsavedElsewhere.add(hasUnsavedWords)
    return () => void unsavedElsewhere.delete(hasUnsavedWords)
  }, [])
  const [failed, setFailed] = useState<string>()
  const [mountTry, setMountTry] = useState(0)
  // D21: a failed save's words, kept on this computer (lib/kept-words.ts).
  const scope = (useRouter().options.context as {scope?: {current?: unknown}}).scope?.current
  const keyRef = useRef('')
  const editor = useQuery(meQuery).data?.editorKey ?? null
  keyRef.current = keptKey(scope ? JSON.stringify(scope) : '-', editor, type, id, field)
  const [offer, setOffer] = useState<Kept | null>(null)
  const [armed, setArmed] = useState(false)
  // J11: the canvas asks for a picture (its Image insert, an image's Select); the
  // library dialog answers with the picked asset's address, or null when closed.
  const [picking, setPicking] = useState<((picked: {src: string} | null) => void) | null>(null)
  // J11: the canvas asks the studio to edit a declared object (a block or an inline
  // object): our modal with our fields answers, or null when nothing changed.
  const [objectEdit, setObjectEdit] = useState<{request: BlockObjectRequest; done: (value: Record<string, unknown> | null) => void} | null>(null)
  // Storage can fill up. Keep failed snapshots available in this editor,
  // but never claim they were persisted on this computer.
  const latestOffer = () => {
    const local = canvasMemoryDrafts.get(keyRef.current)?.at(-1)
    const stored = readKept(keyRef.current)
    return local && (!stored || local.at > stored.at) ? local : stored
  }
  // Ordinary document retries can clear only the refusal this editor kept.
  const documentDraft = useRef<Kept | null>(null)
  const keepNow = (blocks = canvas.current?.recoverySnapshot?.()?.blocks, retainAfterSave = paper) => {
    if (!Array.isArray(blocks)) return false
    const {rev, paperId} = loop.current.version
    const latest = latestOffer()
    // Discard can synchronously re-emit a batch. Deduplicate identical
    // words without giving a document retry ownership of an older offer.
    const ownRefusal = documentDraft.current && sameOffer(latest, documentDraft.current)
    if (latest && latest.paperId === paperId && (retainAfterSave || ownRefusal) && JSON.stringify(latest.blocks) === JSON.stringify(blocks)) {
      setOffer(latest)
      return latest !== canvasMemoryDrafts.get(keyRef.current)?.at(-1)
    }
    const at = Math.max(Date.now(), (latest?.at ?? 0) + 1)
    const draft = {at, rev, paperId, blocks, id: crypto.randomUUID()}
    if (!retainAfterSave) documentDraft.current = draft
    const stored = keep(keyRef.current, draft)
    if (!stored) {
      const stack = canvasMemoryDrafts.get(keyRef.current) ?? []
      stack.push(draft)
      canvasMemoryDrafts.set(keyRef.current, stack)
    }
    setArmed(false)
    setOffer(draft)
    return stored
  }
  // Core dc5a02a3 canvas-ops.js commits node controls with this event
  // before checking the canvas debounce. Use just that step here so a
  // code textarea's private timer reaches recovery without sending ops.
  const flushNodeInputs = (el: Canvas) => {
    el.querySelectorAll('[data-bp-type]').forEach((node) => node.dispatchEvent(new CustomEvent('bp-flush-node')))
  }
  // A refused paper is already kept. Capture any newer typing before
  // disconnecting the node views, including their private input timers.
  const keepOnLeave = () => {
    const el = canvas.current
    if (!el) return
    flushNodeInputs(el)
    if (el.hasPendingChanges()) keepNow(undefined, true)
    else if (!paper && hasUnsavedWords()) keepNow()
  }
  const finishOffer = (draft: Kept | null) => {
    if (draft) {
      const stack = canvasMemoryDrafts.get(keyRef.current)
      const index = stack?.indexOf(draft) ?? -1
      if (stack && index >= 0) {
        stack.splice(index, 1)
        if (!stack.length) canvasMemoryDrafts.delete(keyRef.current)
      } else finishKept(keyRef.current, draft)
    }
    setOffer(latestOffer())
    setArmed(false)
  }
  const finishDocumentDraft = () => {
    if (documentDraft.current) finishOffer(documentDraft.current)
    documentDraft.current = null
  }
  // The failure card's buttons, bound to the save loop below.
  const resolveRef = useRef<{retry: () => void; discard: (draft: Kept | null) => Promise<void>; theirs: (server: Blocks | null) => void; mine: (rev: Rev) => void} | null>(null)
  // D01: a bound field block shows its field's title (the server's projection carries none).
  const decorate = useRef((blocks: Block[]) => blocks)
  decorate.current = (blocks) => (labels ? blocks.map((b) => (typeof b.fieldName === 'string' && !b.label && labels[b.fieldName] ? {...b, label: labels[b.fieldName]} : b)) : blocks)

  // Only Studio may defer a server render. Core's own queue can replay on
  // blur or acknowledgement without first flushing a code node's timer.
  function replaceCanvas(el: Canvas, next: Replacement) {
    if (next.kind === 'initial') {
      el.blocks = next.blocks
      return true
    }
    // For an echo or a guarded paper conflict, Core can also emit the
    // batch. Otherwise commit just the node inputs into the live snapshot.
    if ((next.kind === 'echo' || (paper && next.kind === 'load')) && el.flushPendingChanges) el.flushPendingChanges()
    else flushNodeInputs(el)
    if (next.kind === 'echo') {
      // Core's own-stale mode confirms an exact in-flight echo but never
      // queues a divergent payload. Inspect the acknowledged baseline below.
      if (next.blocks) el.applyServerBlocks(next.blocks, {mode: 'own-stale', requestId: next.requestId})
      el.acknowledgeOps(next.seq, true)
      return true
    }
    if (el.hasPendingChanges()) {
      const snapshot = el.recoverySnapshot?.()?.blocks
      if (!snapshot) return false
      // A pending recovery may finish an older offer immediately after
      // this replacement, including for documents and rich-text fields.
      keepNow(snapshot, true)
    }
    if (next.kind === 'live') {
      if (!next.current() || blocked()) return false
      // J10: a waking field owns keys that Core cannot see until caret
      // placement finishes. Let it replay them before testing for idle.
      if (deferForWake?.(() => retryLive(el, next))) return false
      if (!el.applyServerBlocksIfIdle(next.blocks)) {
        setDeferred(next)
        return false
      }
      setDeferred(null)
      next.applied()
      return true
    }
    el.resolveConflictWithServerBlocks(next.blocks)
    return true
  }

  function retryLive(el: Canvas, next: LiveRender) {
    if (next.current() && !blocked() && !busy()) replaceCanvas(el, next)
  }

  // Wait for settled focus (including the toolbar outside the canvas),
  // composition end, or a debounce that finishes without emitting a batch.
  useEffect(() => {
    if (!mounted || !deferred) return
    const retry = () => retryLive(mounted, deferred)
    // A blur can precede a zero-op debounce. Keep the idle check armed
    // even if the immediate focus-release attempt finds pending input.
    let release: ReturnType<typeof setTimeout>
    let idle = setTimeout(retry, 350)
    const schedule = (event: Event) => {
      clearTimeout(idle)
      idle = setTimeout(retry, 350)
      if (event.type !== 'input') {
        clearTimeout(release)
        release = setTimeout(retry, 0)
      }
    }
    const doc = mounted.ownerDocument
    doc.addEventListener('focusout', schedule)
    mounted.addEventListener('compositionend', schedule)
    mounted.addEventListener('input', schedule)
    return () => {
      clearTimeout(release)
      clearTimeout(idle)
      doc.removeEventListener('focusout', schedule)
      mounted.removeEventListener('compositionend', schedule)
      mounted.removeEventListener('input', schedule)
    }
  }, [mounted, deferred])

  // Own the element through layout cleanup so we can read its live draft before React detaches it.
  useLayoutEffect(() => {
    let gone = false
    let caret: CaretSelection | null = null
    let unregisterBody: (() => void) | undefined
    const l = loop.current
    const read = async (current: Current) => {
      const result = await readBase(current)
      if (current()) track(result.blocks)
      return {...result, blocks: decorate.current(result.blocks)}
    }
    const updateProblem = (update: (p: Problem) => Problem) => {
      const save = l.save
      if (save.problem) setSave({...save, problem: update(save.problem)})
    }
    const whoWrote = (server: Blocks, current: Current) =>
      server.docRev && void editedBy({data: {type, id, rev: server.docRev}}).then((who) => {
        if (current()) updateProblem((p) => p.conflict?.server === server ? {...p, conflict: {...p.conflict, who}} : p)
      })
    async function applyOps(ops: BlockOp[], seq: number) {
      const el = canvas.current
      if (!el || !ops.length) return
      const current = begin()
      const requestId = `http-${l.sequence}`
      el.identifyOpsRequest(seq, requestId)
      setSave({state: l.save.state === 'offline' ? 'recovering' : 'saving'})
      let stall: ReturnType<typeof setTimeout> | undefined
      try {
        // While Barkpark's write budget runs out, a batch waits its turn (lib/write-pace.ts);
        // the canvas gathers what is typed meanwhile into its next one.
        const hold = l.lastSent + paceMs() - Date.now()
        if (hold > 0) await new Promise((done) => setTimeout(done, hold))
        if (!current()) return
        l.lastSent = Date.now()
        // No answer within STALL_MS (a bad connection): both here and the footer say so.
        stall = setTimeout(() => {
          if (current() && (l.save.state === 'saving' || l.save.state === 'recovering')) setSave({state: 'stalled'})
        }, STALL_MS)
        // A missing receipt and failed echo leave no proof. Never borrow
        // proof from blocks that the canvas has not taken.
        if (paper && l.version.bpmlView === undefined) {
          const fresh = await read(current)
          if (!current()) return
          paperRow(fresh)
          if (fresh.rev === l.version.rev && JSON.stringify(fresh.blocks) === JSON.stringify(el.blocks)) l.version = fresh
        }
        const send = () => sendOps({data: {type, id, field, ops: ops as never, ...fence(l.version)}})
        let r = await send()
        if (!current()) return
        paced(!!r.throttled || (!r.ok && r.status === 429))
        // Barkpark's write budget ran out (429) on a batch that never landed: it waits its turn
        // and goes again, instead of "Could not save" (five editors on one document,
        // task-86f75846c256e3b4).
        for (let tries = 0; !paper && !r.ok && r.status === 429 && tries < 6; tries++) {
          await new Promise((done) => setTimeout(done, Math.max(paceMs(), 500) * (0.5 + Math.random())))
          if (!current()) return
          l.lastSent = Date.now()
          r = await send()
          if (!current()) return
          paced(!!r.throttled || (!r.ok && r.status === 429))
        }
        // Collaboration hour: the other writer changed a block this batch rewrites (both typed
        // in one paragraph). Resending on their rev would silently put ours over theirs, so ask
        // instead (D20), with both versions kept. Separate blocks still resend (D05).
        // Barkpark answers a batch that races the doc's first draft (a field's save making it
        // at the same moment, as both go out after a reconnect) with 422 invalid_op, not 412,
        // and one aimed at a draft a publish just removed with 404 (five editors on one post,
        // task-86f75846c256e3b4). Same race, same way: on the server's rev, unless the blocks
        // it names changed. A document really gone reads as gone, and the batch is refused.
        const raced = !r.ok && (r.code === 'invalid_op' || r.status === 404)
        if (!paper && !r.ok && (r.status === 412 || raced) && base.current) {
          const was = new Map(base.current.blocks.map((b) => [b.id, JSON.stringify(b)]))
          const touched = new Set(ops.flatMap((o) => [o.id, (o.block as Block | undefined)?.id].filter((x): x is string => typeof x === 'string')))
          const server = await readBase(current).catch(() => null)
          if (!current()) return
          if (raced && server) r = {...r, status: 412, actual: server.rev}
          if (server && server.blocks.some((b) => touched.has(b.id) && was.has(b.id) && was.get(b.id) !== JSON.stringify(b))) {
            const latest = {...server, blocks: decorate.current(server.blocks)}
            setSave({state: 'conflict', problem: {message: (t) => t('Someone else changed the same block'), kept: keepNow(), conflict: {server: latest}}})
            whoWrote(latest, current)
            el.discardInflightOps(seq)
            return
          }
        }
        for (let tries = 0; !paper && !r.ok && r.status === 412 && r.actual !== undefined && r.actual !== null && tries < 3; tries++) {
          l.version = {rev: r.actual}
          r = await send()
          if (!current()) return
        }
        // D20: immediately for a paper, after retries for a document.
        if (!r.ok && r.status === 412) {
          const message: LocalizedMessage = (t) => t('Someone else changed this document')
          if (paper) {
            setSave({state: 'conflict', problem: {message, kept: keepNow(), conflict: {server: null}}})
            el.discardInflightOps(seq)
          }
          const server = await read(current).catch(() => null)
          if (!current()) return
          if (paper) updateProblem((p) => ({...p, conflict: {server}}))
          else {
            if (!server) throw new CanvasSaveError((t) => t('Conflict, and the server copy could not be fetched'))
            setSave({state: 'conflict', problem: {message, kept: keepNow(), conflict: {server}}})
            el.discardInflightOps(seq)
          }
          if (server && current()) whoWrote(server, current)
          return
        }
        if (!r.ok) throw new CanvasSaveError(r.message)
        l.version = {rev: r.rev, paperId: l.version.paperId, bpmlView: r.bpmlView || undefined}
        const echo = await readBlocks(type, id, field).catch(() => null)
        if (!current()) return
        if (paper && echo) paperRow(echo)
        const blocks = echo && decorate.current(echo.blocks)
        setOtherEdit(null)
        if (paper) void qc.invalidateQueries({queryKey: ['fleet', id]})
        if (echo) base.current = echo
        replaceCanvas(el, {kind: 'echo', blocks: blocks ?? undefined, requestId, seq})
        if (!current()) return // acknowledge can start the next save
        if (echo && blocks) {
          const applied = () => {
            base.current = echo
            track(echo.blocks)
            if (!paper) l.version = echo
          }
          if (JSON.stringify(el.blocks) === JSON.stringify(blocks)) applied()
          else replaceCanvas(el, {kind: 'live', blocks, current, applied})
        }
        if (!paper && !el.hasPendingChanges()) finishDocumentDraft()
        setSave({state: el.hasPendingChanges() ? 'pending' : 'saved'})
      } catch (e) {
        if (!current()) return
        const kept = keepNow()
        if (e instanceof CanvasSaveError && e.reason === differentPaper) {
          setSave({state: 'conflict', problem: {message: differentPaper, kept, conflict: {server: null}}})
          el.discardInflightOps(seq)
          return
        }
        if (isNetworkError(e)) {
          setSave({state: 'offline'})
          el.discardInflightOps(seq)
          if (current()) waitForNetwork(current)
          return
        }
        setSave({state: 'error', problem: {message: canvasErrorMessage(e), kept}})
        el.discardInflightOps(seq, {reason: (e as Error).message.replace(/^not allowed in this field: /, '')})
      } finally {
        clearTimeout(stall)
      }
    }
    let offlineRetry: ReturnType<typeof setTimeout> | undefined
    let sendAgain: () => void = () => {}
    const waitForNetwork = (current: Current) => {
      clearTimeout(offlineRetry)
      removeEventListener('online', sendAgain)
      sendAgain = () => {
        clearTimeout(offlineRetry)
        removeEventListener('online', sendAgain)
        if (!current() || l.save.state !== 'offline') return
        if (!canvas.current?.resendPendingOps()) setSave({state: 'saved'})
      }
      addEventListener('online', sendAgain)
      offlineRetry = setTimeout(() => {
        if (current()) navigator.onLine ? sendAgain() : waitForNetwork(current)
      }, OFFLINE_RETRY_MS)
    }
    resolveRef.current = {
      // D20: only documents offer Re-apply. Loading a paper leaves its draft on offer.
      theirs: async (server) => {
        if (l.save.state !== 'conflict') return
        const current = begin()
        const latest = server ?? (await read(current).catch(() => null))
        if (!current() || !canvas.current || l.save.state !== 'conflict') return
        if (!latest) return toast({tone: 'critical', title: t('Conflict, and the server copy could not be fetched')})
        if (!replaceCanvas(canvas.current, {kind: 'load', blocks: latest.blocks})) return
        l.version = latest
        setOtherEdit(null)
        if (!paper) finishDocumentDraft()
        setSave({state: 'saved'})
      },
      mine: (rev: Rev) => {
        if (l.save.state !== 'conflict') return
        begin()
        l.version = {rev}
        setSave({state: 'saving'})
        if (!canvas.current?.resendPendingOps()) setSave({state: 'saved'})
      },
      retry: () => {
        if (l.save.state !== 'error') return
        begin()
        setSave({state: 'saving'})
        if (!canvas.current?.resendPendingOps()) setSave({state: 'saved'})
      },
      discard: async (draft) => {
        if (l.save.state !== 'error') return
        const current = begin()
        const fresh = await read(current).catch(() => null)
        if (!current() || !canvas.current || !fresh) return
        if (!replaceCanvas(canvas.current, {kind: 'discard', blocks: fresh.blocks})) return
        l.version = fresh
        if (paper) finishOffer(draft)
        else finishDocumentDraft()
        setSave({state: 'saved'})
      },
    }

    const opening = begin()
    setSave({state: 'idle'})
    void (async () => {
      try {
        // Seeded from the server's read and nothing else: a projected doc's block ids
        // (synth-f-title-0, …) are the only ones its ops may name.
        const [first] = await Promise.all([read(opening), loadCanvas()])
        if (!opening() || !host.current) return
        if (paper && editable) paperRow(first)
        const el = document.createElement('bp-paper-canvas') as Canvas
        el.acknowledgedSaves = true
        replaceCanvas(el, {kind: 'initial', blocks: first.blocks})
        el.setAttribute('editable', String(editable))
        if (vocabulary) el.setAttribute('data-vocabulary', JSON.stringify(vocabulary))
        // A field's image is a card, as Sanity's block object: its file name and a "…" with Edit
        // and Remove (Barkpark canvas 1.11.0; an older canvas ignores it).
        if (field) el.setAttribute('block-cards', '')
        // A Freeform document's bound field blocks show their n/max badge and an unbind ×, as
        // LiveView Beta's Properties row (Barkpark canvas 1.13.0; D01 keeps them Classic inputs).
        const layout = field ? undefined : schemaOf(qc.getQueryData<Schema[]>(['schemas']) ?? [], type)?.layout
        const caps = (layout ?? []).filter((l) => l.kind === 'field').map((l) => [l.name, l.max ?? null] as const)
        if (caps.length) el.setAttribute('data-field-caps', JSON.stringify(Object.fromEntries(caps)))
        el.setRemoteSelections(remoteRef.current)
        // D11: our caret goes out with our presence focus (lib/presence.ts).
        el.addEventListener('bp-canvas-selection', (e) => {
          caret = (e as CustomEvent<CaretSelection | null>).detail
          reportSelection(id, caret)
        })
        el.addEventListener('bp-canvas-ops', (e) => {
          const {ops, seq} = (e as CustomEvent<{ops: BlockOp[]; seq: number}>).detail
          if (paper && l.save.state === 'conflict') {
            const kept = keepNow()
            el.discardInflightOps(seq)
            updateProblem((p) => ({...p, kept}))
            return
          }
          void applyOps(ops, seq)
        })
        // F7, as Sanity's: a field's body takes part in the document's undo (Mod+Z from the
        // form walks back into it). Its steps stay the canvas's; the document's undo follows
        // them by the canvas's history report. A canvas without one (before 1.10.0) keeps
        // its undo to itself, as before.
        if (field && typeof el.undo === 'function' && typeof el.redo === 'function') {
          el.addEventListener('bp-canvas-history', (e) => {
            const {kind, count} = (e as CustomEvent<{kind: 'step' | 'undo' | 'redo' | 'clear'; count: number}>).detail
            bodyHistory(id, type, field, kind, count)
          })
          unregisterBody = registerBody(id, field, {undo: () => el.undo!(), redo: () => el.redo!(), focus: () => focusCanvas(el)})
        }
        // A block the canvas could not draw says so (never a silent gap: F8).
        el.addEventListener('bp-canvas-node-failed', (e) => {
          const d = (e as CustomEvent<{type?: string; message?: string; error?: string}>).detail ?? {}
          console.error('[canvas] node failed', d)
          toast({tone: 'critical', title: t('A {type} could not be shown', {type: d.type ?? t('block')}), description: d.message ?? d.error})
        })
        // D13: paper masters. The canvas asks, we write, then hand it the blocks back.
        if (mastersOn) {
          // A write here is outside the save loop (no rev fence): it waits for the loop
          // to settle, and the loop's next batch picks up the new rev from the read.
          const idle = async () => {
            for (let i = 0; i < 50 && (busy() || canvas.current?.hasPendingChanges()); i++) await new Promise((r) => setTimeout(r, 100))
          }
          const refused = (r: MasterResult, title: string) => !r.ok && (toast({key: JSON.stringify([title, r.message]), tone: 'critical', title: (t) => t(title), description: r.message}), true)
          const changeMaster: MasterAction = async (write, title) => {
            await idle()
            if (gone || busy() || blocked()) return
            const current = begin()
            setSave({state: 'saving'})
            try {
              const result = await write(paperRow(l.version)) as MasterResult
              if (!current() || refused(result, title)) return
              const fresh = await readBlocks(type, id, field)
              if (!current()) return
              const applied = () => {
                base.current = fresh
                l.version = fresh
                track(fresh.blocks)
              }
              replaceCanvas(el, {kind: 'live', blocks: decorate.current(fresh.blocks), current, applied})
            } catch (e) {
              if (current()) toast({tone: 'critical', title: (t) => t(title), description: canvasErrorMessage(e)})
            } finally {
              if (current()) setSave({state: 'saved'})
            }
          }
          masterActions.current = changeMaster
          el.addEventListener('bp-save-master', (e) => {
            const {block_id} = (e as CustomEvent<{block_id: string}>).detail
            void (async () => {
              await idle()
              if (gone || busy() || blocked()) return
              const current = begin()
              let slug: string
              try {
                slug = paperRow(l.version)
              } catch (e) {
                return toast({tone: 'critical', title: canvasErrorMessage(e)})
              }
              const r = (await saveMaster({data: {slug, blockId: block_id}})) as MasterResult
              if (!current() || refused(r, 'Could not save the block as a master')) return
              void qc.invalidateQueries({queryKey: ['paper-masters', id]})
              toast({tone: 'positive', title: translate('Saved as master'), description: r.ok ? r.master?.title : undefined})
            })()
          })
          el.addEventListener('bp-master-insert', (e) => {
            const {master_id, after_id, mode} = (e as CustomEvent<{master_id: string; after_id: string | null; mode?: 'linked'}>).detail
            void changeMaster(
              (slug) => insertMaster({data: {slug, masterId: master_id, afterId: after_id, mode: mode ?? 'detached', requestId: crypto.randomUUID()}}),
              'Could not insert the master',
            )
          })
        }
        // D06: a wikilink opens its doc in the next pane; a plain link a new tab.
        el.addEventListener('bp-canvas-open-link', (e) => {
          const {kind, docId} = (e as CustomEvent<LinkTarget>).detail
          if (kind !== 'wikilink') return // the canvas opens it in a new window itself
          e.preventDefault()
          if (docId && openDocRef.current)
            void qc.fetchQuery(anyDocQuery(docId)).then((doc) =>
              doc ? openDocRef.current?.(docId, doc._type) : toast({tone: 'critical', title: t('This link points to a document that does not exist'), description: docId}),
            )
        })
        // The hover card: a wikilink shows its doc as Sanity's preview does: the title, its
        // subtitle in place of the [[target]] markup, and the type (canvas 1.9's `subtitle`,
        // `badge`). Not the excerpt too: under them it said the subtitle, or the type, twice
        // ("Ada Lovelace · Author / Author"). An older canvas has only the title and excerpt.
        el.linkPreviewSource = async ({kind, docId}) => {
          if (kind !== 'wikilink' || !docId) return null
          const doc = await qc.fetchQuery(anyDocQuery(docId))
          if (!doc) return {title: t('Document not found'), excerpt: docId}
          const schema = schemaOf(qc.getQueryData<Schema[]>(['schemas']) ?? [], doc._type)
          // As the list's row: the schema's subtitle (a post's author's name), else Barkpark's.
          const subtitle = (await previewSubtitle(qc, doc, schema)) || doc.preview?.description
          const title = previewTitle(doc, schema, t)
          return canvasAtLeast(1, 9) ? {title, subtitle: subtitle ?? '', badge: schema?.title ?? doc._type} : {title, excerpt: subtitle ?? schema?.title}
        }
        // D07: a dropped or pasted picture uploads to Barkpark's media; the block stores the
        // file's Barkpark path. The canvas shows "uploading" and any failure on the block.
        el.mediaUploader = async (file) => {
          const known = await existingAsset(file)
          if (known?.url) return {src: known.url}
          const body = new FormData()
          body.append('file', file)
          const res = await fetch('/api/media/upload', {method: 'POST', body})
          if (!res.ok) throw new Error(t('upload failed ({status})', {status: res.status}))
          const {url} = (await res.json()) as {url?: string}
          if (!url) throw new Error(t('upload failed (no file url)'))
          return {src: url}
        }
        // Sanity's Image opens its asset dialog: so does the canvas's, with ours (Barkpark 1.4+;
        // an older canvas never asks).
        el.mediaPicker = () => new Promise((resolve) => setPicking(() => resolve))
        // Sanity edits a block object in a modal with its inputs: so does ours (1.5+).
        el.editBlockObject = (request) => new Promise((done) => setObjectEdit({request, done}))
        // The `[[` menu: documents of any type.
        el.wikilinkSource = async (query) => {
          const schemas = qc.getQueryData<Schema[]>(['schemas']) ?? []
          return (await searchAllDocs(query)).map((d) => ({title: previewTitle(d, schemaOf(schemas, d._type), t), id: d._publishedId, type: d._type, doc: d}))
        }
        // The canvas's ProseMirror area carries no name of its own (axe aria-input-field-name).
        el.addEventListener(
          'bp-ready',
          () => {
            const pm = el.querySelector('.ProseMirror')
            if (labelledBy) pm?.setAttribute('aria-labelledby', labelledBy)
            else pm?.setAttribute('aria-label', label ?? t('Document body'))
          },
          {once: true},
        )
        l.version = first
        host.current.replaceChildren(el)
        canvas.current = el
        setMounted(el)
        setSave({state: 'saved'})
        // Paper drafts remain on offer until explicit discard or restoration.
        const kept = latestOffer()
        if (kept && (paper || missingKeptTarget(first.blocks, kept.blocks) || putBackOps(first.blocks, kept.blocks).length)) setOffer(kept)
        else if (kept) finishKept(keyRef.current, kept)
      } catch (e) {
        if (!opening()) return
        setFailed((e as Error).message)
        // Opened offline: read again once the network is back (the body stays as drawn).
        if (isNetworkError(e)) waitToMount()
      }
    })()
    let mountRetry: ReturnType<typeof setTimeout> | undefined
    function mountAgain() {
      clearTimeout(mountRetry)
      removeEventListener('online', mountAgain)
      if (!gone) (setFailed(undefined), setMountTry((n) => n + 1))
    }
    function waitToMount() {
      addEventListener('online', mountAgain)
      mountRetry = setTimeout(() => (navigator.onLine ? mountAgain() : waitToMount()), OFFLINE_RETRY_MS)
    }
    return () => {
      gone = true
      l.sequence++ // invalidate all responses from the old canvas
      masterActions.current = null
      // D21: hiding a layout field unmounts Freeform. Its editor can release the live
      // draft on disconnect, so snapshot unsaved words while it is still attached.
      keepOnLeave()
      documentDraft.current = null
      clearTimeout(offlineRetry)
      clearTimeout(mountRetry)
      removeEventListener('online', sendAgain)
      removeEventListener('online', mountAgain)
      setCanvasOffline(id, field ?? '', false)
      setCanvasStalled(id, field ?? '', null)
      if (caret) reportSelection(id, null)
      unregisterBody?.()
      if (field) bodyHistory(id, type, field, 'clear')
      canvas.current?.remove()
      canvas.current = null
      setMounted(null)
    }
  }, [type, id, field, editable, vocabularyKey, mountTry])

  // D16: after a refused batch the author may put the words back by hand (a vetoed
  // cut, then paste): the canvas then has no diff to send, and Barkdown's tab keeps
  // saying "Not saved". Here, once nothing is pending and the canvas says what the
  // server holds, the card goes and the state is Saved.
  useEffect(() => {
    if (paper || !problem || problem.conflict) return
    const sequence = loop.current.sequence
    const current = () => sequence === loop.current.sequence && loop.current.save.problem === problem
    let checking = false
    const timer = setInterval(async () => {
      const el = canvas.current
      if (!current() || checking || !el || el.hasPendingChanges()) return
      checking = true
      try {
        const mine = el.recoverySnapshot?.()?.blocks
        const server = await readBase(current)
        if (current() && !el.hasPendingChanges() && mine && sameContent(mine, decorate.current(server.blocks))) {
          loop.current.version = server
          finishDocumentDraft()
          setSave({state: 'saved'})
        }
      } catch {
      } finally {
        checking = false
      }
    }, 700)
    return () => clearInterval(timer)
  }, [problem, type, id, field])

  // D21: leaving with a refused or unsent batch keeps the words as they are now.
  useEffect(() => {
    addEventListener('pagehide', keepOnLeave)
    return () => (removeEventListener('pagehide', keepOnLeave), keepOnLeave())
  }, [])

  // Recovery and Undo have the same boundary: read the fence, write once,
  // then take the result only if no newer operation owns the editor.
  const recover = async (action: {kind: 'restore'; draft: Kept} | {kind: 'undo'; edit: NonNullable<typeof otherEdit>}) => {
    const l = loop.current
    const el = canvas.current
    if (!el || !editable || blocked()) return
    const waiting = l.sequence
    let current: Current = () => waiting === l.sequence
    const superseded = () => {
      if (!current() || blocked()) return true
      if (paper && action.kind === 'restore') {
        const latest = latestOffer()
        if (!sameOffer(latest, action.draft)) {
          setOffer(latest)
          setArmed(false)
          return true
        }
      }
      return false
    }
    try {
      if (action.kind === 'restore') {
        // A retry may still be on its way when the author confirms.
        for (const end = Date.now() + 5000; current() && (busy() || el.hasPendingChanges()) && Date.now() < end; ) await new Promise((r) => setTimeout(r, 100))
      }
      if (superseded()) return
      if (busy() || el.hasPendingChanges()) throw new CanvasSaveError((t) => action.kind === 'undo' ? t('Finish saving your edit before Undo.') : t('Finish saving your edit first.'))
      current = begin()
      setSave({state: action.kind === 'undo' ? 'undoing' : 'restoring'})
      const fresh = await readBase(current)
      if (superseded()) return
      if (paper) paperRow(fresh)
      if (action.kind === 'restore') {
        if (paper && action.draft.paperId !== fresh.paperId) throw new CanvasSaveError((t) => t('The kept words cannot be matched to this paper version. They are still kept.'))
        if (missingKeptTarget(fresh.blocks, action.draft.blocks)) throw new CanvasSaveError((t) => t('The title or field is missing. Your words are still kept.'))
      }
      const changed: LocalizedMessage = (t) => t('The document changed again. Undo was not applied.')
      if (action.kind === 'undo' && !sameVersion(fresh, action.edit.after)) throw new CanvasSaveError(changed)
      const ops = action.kind === 'undo' ? restoreOps(fresh.blocks, action.edit.before) : putBackOps(fresh.blocks, action.draft.blocks)
      if (ops.length) {
        const r = await sendOps({data: {type, id, field, ops: ops as never, ...fence(fresh)}})
        if (!current()) return
        if (!r.ok && paper && r.status === 412) await readBase(current).catch(() => null)
        if (!r.ok) throw new CanvasSaveError(action.kind === 'undo' && r.status === 412 ? changed : r.message)
        if (paper) l.version = {rev: l.version.rev, paperId: l.version.paperId}
      }
      // With no write, use the exact read we checked for all retained words.
      const now = action.kind === 'restore' && !ops.length ? fresh : await readBase(current)
      if (!current()) return
      if (paper) paperRow(now)
      if (!replaceCanvas(el, {kind: action.kind, blocks: decorate.current(now.blocks)})) return
      l.version = now
      setOtherEdit(null)
      if (action.kind === 'restore') {
        finishOffer(action.draft)
        toast({tone: 'positive', title: t('The kept words are back in the document.'), description: t('The text they replaced is in its history.')})
      }
    } catch (e) {
      if (!current()) return
      if (action.kind === 'restore') {
        setArmed(false)
        toast({key: `canvas-put-back-${id}-${field ?? ''}`, tone: 'critical', title: (t) => t('Could not put the words back'), description: canvasErrorMessage(e)})
      } else toast({key: `canvas-undo-${id}-${field ?? ''}`, tone: 'critical', title: (t) => t('Could not undo the edit'), description: canvasErrorMessage(e)})
    } finally {
      if (current() && l.sequence !== waiting) setSave({state: 'saved'})
    }
  }

  // Someone else saved (the live stream refreshed the doc): take their blocks, now or
  // when the author leaves the block they are in. Saving, the next save's rev decides.
  // Known canvas bug: after it takes a changed block, the next keystroke can replace
  // the first block (task-f24549dea0618da2).
  const {data: doc} = useQuery(docQuery(type, id))
  const seenRev = doc?._rev
  // A body that could not load because its document was gone (deleted under it: the held
  // save's re-read got 404) loads again when the document comes back with a new rev
  // (Restore), so the words kept at the delete are offered then (D21). Not a loop: a
  // failure with the document unchanged waits for the next rev.
  useEffect(() => {
    if (seenRev && failed) (setFailed(undefined), setMountTry((n) => n + 1))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seenRev])
  useEffect(() => {
    const l = loop.current
    const el = canvas.current
    // A refused batch (or one waiting for the network) leaves the author's words on screen
    // with nothing pending in the canvas (discardInflightOps): taking the server's blocks now would type over them, and
    // the D16 check would then call it Saved. They wait for Retry or the conflict card.
    if (!el || !seenRev || seenRev === l.version.rev || busy() || blocked() || el.hasPendingChanges()) return
    let gone = false
    const current = begin()
    const before = base.current
    void readBlocks(type, id, field).then((fresh) => {
      if (gone || !current() || sameVersion(fresh, l.version)) return
      // Keep the old baseline, fence and Undo target until the view lands.
      const applied = () => {
        track(fresh.blocks)
        if (before && before.paperId === fresh.paperId && sameVersion(before, l.version)) {
          setOtherEdit({before: before.blocks, after: fresh, who: null})
          if (fresh.docRev) void editedBy({data: {type, id, rev: fresh.docRev}}).then((who) => !gone && current() && setOtherEdit((e) => (e?.after === fresh ? {...e, who} : e)))
        } else setOtherEdit(null)
        base.current = fresh
        l.version = fresh
      }
      replaceCanvas(el, {kind: 'live', blocks: decorate.current(fresh.blocks), current: () => !gone && current(), applied})
    })
    return () => {
      gone = true
    }
  }, [seenRev, type, id, field])

  // D19: find and replace, from inside the editor (Barkdown: inside the paper pane).
  const [finding, setFinding] = useState<{focus: 'find' | 'replace'; at: number} | null>(null)
  const findCanvas = () => canvas.current as unknown as FindCanvas | null
  const closeFind = () => {
    findCanvas()?.findClear()
    setFinding(null)
    focusCanvas(canvas.current)
  }
  const onKeyDownCapture = (e: KeyboardEvent<HTMLDivElement>) => {
    const want = findKey(e)
    if (want && canvas.current) {
      e.preventDefault()
      e.stopPropagation()
      setFinding({focus: want, at: Date.now()})
    } else if (e.key === 'Escape' && finding && host.current?.contains(e.target as Node)) {
      e.preventDefault()
      e.stopPropagation()
      closeFind()
    }
  }

  const memoryOnly = !!canvasMemoryDrafts.get(keyRef.current)?.length
  return (
    <div className="pd-editor" onKeyDownCapture={onKeyDownCapture}>
      {finding && <FindBar canvas={findCanvas} opened={finding} onClose={closeFind} editable={editable} />}
      {picking && (
        <AssetPicker
          title={t('Image')}
          path={field ?? 'body'}
          openRef={(docType, docId) => ({href: `/structure/${docType};${docId}`, selected: false, active: false})}
          onPick={(ref) => {
            const done = picking
            setPicking(null)
            // The asset's own address, as an upload answers it; the studio path if Barkpark has none.
            void fetch(`${assetUrl(ref)}/info`)
              .then((r) => (r.ok ? (r.json() as Promise<{url?: string}>) : null))
              .catch(() => null)
              .then((info) => done({src: info?.url || assetUrl(ref)}))
          }}
          onClose={() => {
            const done = picking
            setPicking(null)
            done(null)
          }}
        />
      )}
      {objectEdit && (
        <BlockObjectDialog
          key={JSON.stringify(objectEdit.request)}
          request={objectEdit.request}
          path={`${field ?? 'body'}.${objectEdit.request.type}`}
          openRef={(docType, docId) => ({href: `/structure/${docType};${docId}`, selected: false, active: false})}
          onDone={(value) => {
            const {done} = objectEdit
            setObjectEdit(null)
            done(value)
          }}
        />
      )}
      <div className="pd-status" role="status">
        {['saving', 'pending', 'restoring', 'undoing'].includes(save.state) ? t('Saving…') : save.state === 'stalled' ? t('Saving is taking longer than usual…') : save.state === 'recovering' ? t('Back online — saving your edits…') : save.state === 'saved' ? t('Saved') : save.state === 'offline' ? t('Offline — not saving. Your edits are kept here.') : save.state === 'conflict' ? t('Conflict') : save.state === 'error' ? t('Not saved') : ''}
      </div>
      {memoryOnly && (
        <div className="pd-conflict" role="alert" data-memory-only>
          {t('A draft is not saved to this browser. Keep this editor open until you restore or copy your words.')}
        </div>
      )}
      {/* A read-only canvas (a locked view) offers no write: the words stay kept for when it is editable. */}
      {otherEdit && !problem && editable && (
        <div className="pd-other-edit" role="status" data-other-edit>
          <span>{otherEdit.who ? t('Edited by {who}', {who: otherEdit.who}) : t('Edited elsewhere')}</span>
          <button type="button" className="btn-text" disabled={save.state === 'undoing'} onClick={() => void recover({kind: 'undo', edit: otherEdit})}>
            {t('Undo')}
          </button>
        </div>
      )}
      {problem?.conflict && (
        <div className="pd-conflict" role="alert" data-conflict>
          <strong>{problem.conflict.who ? t('{who} changed this document', {who: problem.conflict.who}) : paper ? messageText(problem.message, t) : t('Someone else changed this document')}</strong>
          {problem.conflict.server?.updatedAt && <> {ago(problem.conflict.server.updatedAt, locale, undefined, zone)}.</>} {!paper && t('Your unsaved edits are still on screen.')}
          {problem.kept && <> {t('Your words are kept on this computer.')}</>}
          <div>
            <button type="button" className="btn-text" onClick={() => resolveRef.current?.theirs(problem.conflict!.server)}>
              {t('Load the server version')}
            </button>
            {!paper && problem.conflict.server && (
              <button type="button" className="btn-text" onClick={() => resolveRef.current?.mine(problem.conflict!.server!.rev)}>
                {t('Re-apply my edit on top')}
              </button>
            )}
          </div>
        </div>
      )}
      {problem && !problem.conflict && (
        <div className="pd-conflict" role="alert">
          <strong>{t('Could not save:')}</strong> {messageText(problem.message, t)}. {t('Your edit is still on screen.')}
          {problem.kept && <> {t('Your words are kept on this computer.')}</>}
          <div>
            <button type="button" className="btn-text" onClick={() => resolveRef.current?.retry()}>
              {t('Retry')}
            </button>
            <button type="button" className="btn-text" onClick={() => void resolveRef.current?.discard(offer)}>
              {t('Discard unsaved edits')}
            </button>
          </div>
        </div>
      )}
      {offer && !problem && editable && (
        <div className="pd-conflict" role="alert" data-kept-words>
          <strong>{t('Words were not saved:')}</strong> {!memoryOnly && t('Your unsaved words from {date} are kept in this browser.', {date: new Date(offer.at).toLocaleString(locale)})}
          <label className="pd-kept-preview">
            {t('Select and copy your unsaved text')}
            <textarea className="input" rows={4} readOnly value={keptText(offer.blocks)} />
          </label>
          <div>
            <button type="button" className="btn-text" disabled={save.state === 'restoring'} onClick={() => armed ? void recover({kind: 'restore', draft: offer}) : setArmed(true)}>
              {armed ? t('Confirm: replace this text with the kept words') : t('Put the words back')}
            </button>
            <button type="button" className="btn-text" onClick={() => finishOffer(offer)}>
              {paper ? t('Discard unsaved edits') : t('Dismiss')}
            </button>
          </div>
        </div>
      )}
      {field && commentsTitle && <InlineComments canvas={mounted} field={field} title={commentsTitle} />}
      {failed && <p role="alert">{t('The editor could not load: {reason}', {reason: failed})}</p>}
      {mastersOn ? (
        // The canvas finds its masters on this carrier inside a `.bp-paper-editor`, as
        // Barkpark's LiveView renders it (paper_editor.ex).
        <div className="bp-paper-editor pd-masters">
          <div hidden data-paper-masters={JSON.stringify((masters ?? []).map((m) => ({id: m.docId, title: m.title, tier: m.tier, block_type: m.blockType})))} />
          <div className="pd-canvas" ref={host} data-strings={canvasStrings} />
          {linked.length > 0 && <LinkedMasters linked={linked} masters={masters ?? []} actions={masterActions} />}
        </div>
      ) : (
        <div className="pd-canvas" ref={host} data-strings={canvasStrings} />
      )}
      {/* The document's own canvas (not a field's) carries LiveView's chrome under it. */}
      {!field && editable && <CanvasChrome canvas={mounted} paper={type === 'paper'} />}
    </div>
  )
}

type LinkedRef = {id: string; master: string; pinned: boolean}

/**
 * D13: the paper's linked master blocks, each with Barkpark's note and its Pin / Unpin
 * and Detach (LiveView's paper_editor.ex wording). An action writes, then the canvas
 * takes the paper's blocks again.
 */
function LinkedMasters({linked, masters, actions}: {linked: LinkedRef[]; masters: Master[]; actions: {current: MasterAction | null}}) {
  const t = useT()
  const [busy, setBusy] = useState<string | null>(null)
  const run = async (blockId: string, write: (slug: string) => Promise<unknown>) => {
    setBusy(blockId)
    try {
      await actions.current?.(write, 'Could not change the linked master')
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="pd-linked-masters" role="list" aria-label={t('Linked masters')}>
      {linked.map((l) => (
        <div role="listitem" key={l.id} className="pd-linked" data-testid="linked-master">
          <span className="pd-linked-title">{masters.find((m) => m.docId === l.master)?.title ?? l.master}</span>
          <span className="pd-linked-note">
            {/* The state in a few words; the buttons' tooltips say what each does. */}
            {l.pinned ? t('Pinned · readers see this version') : t('Linked · follows the master')}
          </span>
          <button
            type="button"
            className="btn"
            disabled={busy === l.id}
            title={l.pinned ? t("Unpin: follow the master's latest") : t("Pin to the master's published version")}
            onClick={() => void run(l.id, (slug) => pinMaster({data: {slug, blockId: l.id, pin: !l.pinned, requestId: crypto.randomUUID()}}))}
          >
            {l.pinned ? t('Unpin') : t('Pin')}
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy === l.id}
            title={t('Detach: copy the published version readers see in as plain blocks')}
            onClick={() => void run(l.id, (slug) => detachMaster({data: {slug, blockId: l.id, requestId: crypto.randomUUID()}}))}
          >
            {t('Detach')}
          </button>
        </div>
      ))}
    </div>
  )
}
