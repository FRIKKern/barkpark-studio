// B03: publish or unpublish several list rows at once, after Barkpark's LiveView Studio
// (studio_live/shared.ex `bulk_action/2`): one doc at a time, then one summary that
// counts what happened and, when the publish wall stopped one, says which rule.

import {METADATA_TYPE} from './translation-group.ts'

/** LiveView's cap: a selection never grows past this. */
export const MAX_SELECTED = 500

/**
 * `held`: a draft its own Publish would not publish (its form has an error, lib/publish-check.ts), named.
 * I6014: `stale`, a draft or published version that moved after its review (409/412); `unconfirmed`,
 * a confirmation Barkpark did not take (428). Neither is published nor retried; each stays ticked.
 */
export type Outcome =
  | {kind: 'done'}
  | {kind: 'skipped'}
  | {kind: 'walled'; reason: string; /** The document the wall stopped, when known. */ doc?: string}
  | {kind: 'failed'; reason: string; /** The document, when the failure is about one (Publish selected). */ doc?: string}
  | {kind: 'held'; doc: string; reason: string}
  | {kind: 'stale'; doc: string; reason: string}
  | {kind: 'unconfirmed'; doc: string; reason: string}

/** Outcomes whose draft stays ticked after Publish selected, to review and publish again. */
export const reviewAgain = (o: Outcome | undefined) => o?.kind === 'stale' || o?.kind === 'unconfirmed'

/** The wall's refusals (label spine, unknown tag, near-duplicate) are not plain failures. */
export const isWall = (message: string) => /"code":"(label_spine|unknown_tag|duplicate_of)"/.test(message)

type Translate = (en: string, vars?: Record<string, string | number>) => string
/** English, filled in: the default when no translation is passed (unit tests). */
const english: Translate = (en, vars) => (vars ? en.replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all)) : en)

/**
 * "Published 3 of 4. 1 blocked by the publish wall — …" (LiveView's words), plus what
 * was left alone. `t`: the Studio's translate (B01); this file stays importable by node's tests.
 */
export function bulkSummary(action: 'publish' | 'unpublish', outcomes: Outcome[], t: Translate = english): {tone: 'positive' | 'critical'; title: string; description?: string} {
  const n = (k: Outcome['kind']) => outcomes.filter((o) => o.kind === k).length
  const [done, skipped, walled, failed] = [n('done'), n('skipped'), n('walled'), n('failed')]
  const held = outcomes.filter((o): o is Extract<Outcome, {kind: 'held'}> => o.kind === 'held')
  const stale = outcomes.filter((o): o is Extract<Outcome, {kind: 'stale'}> => o.kind === 'stale')
  const unconfirmed = outcomes.filter((o): o is Extract<Outcome, {kind: 'unconfirmed'}> => o.kind === 'unconfirmed')
  const title = action === 'publish' ? t('Published {done} of {total}', {done, total: outcomes.length}) : t('Unpublished {done} of {total}', {done, total: outcomes.length})
  const wall = outcomes.filter((o): o is Extract<Outcome, {kind: 'walled'}> => o.kind === 'walled')
  const fail = outcomes.filter((o): o is Extract<Outcome, {kind: 'failed'}> => o.kind === 'failed')
  const parts = [
    skipped ? (action === 'publish' ? t('{n} had no changes to publish.', {n: skipped}) : skipped === 1 ? t('{n} was not published.', {n: skipped}) : t('{n} were not published.', {n: skipped})) : '',
    // Every one, by name where known: a run of many says which documents to open.
    walled ? t('{n} blocked by the publish wall — {reason}', {n: walled, reason: everyOne(wall)}) : '',
    failed ? t('{n} failed: {reason}', {n: failed, reason: everyOne(fail)}) : '',
    // The first few held drafts by name, with why; the dialog's own rows list every one.
    held.length ? t('{n} held back by errors — {list}', {n: held.length, list: heldList(held, t)}) : '',
    // I6014: changed after the review, so not published; each draft is kept for a new review.
    stale.length ? t('{n} changed after review and were not published; their drafts are kept — {list}', {n: stale.length, list: heldList(stale, t)}) : '',
    // A confirmation Barkpark did not take (428): nothing changed, a new review is needed.
    unconfirmed.length ? t('{n} were not published: Barkpark needs a new confirmation; their drafts are kept — {list}', {n: unconfirmed.length, list: heldList(unconfirmed, t)}) : '',
  ].filter(Boolean)
  return {tone: walled || failed || held.length || stale.length || unconfirmed.length ? 'critical' : 'positive', title, description: parts.join(' ') || undefined}
}

/**
 * Each refusal, "Name (reason)" or its reason alone when no document is known. Every named one
 * is said, even two documents of the same title refused alike (two "Untitled"); only the same
 * reason with no document known is said once.
 */
const everyOne = (refused: {doc?: string; reason: string}[]) => {
  const named = refused.filter((o) => o.doc).map((o) => `${o.doc} (${o.reason})`)
  const unnamed = [...new Set(refused.filter((o) => !o.doc).map((o) => o.reason))]
  return [...named, ...unnamed].join('; ')
}

/** A toast names this many held drafts; a 500-row selection would otherwise name hundreds. */
const HELD_NAMED = 5
const heldList = (held: {doc: string; reason: string}[], t: Translate) => {
  const list = held.slice(0, HELD_NAMED).map((o) => `${o.doc} (${o.reason})`).join('; ')
  return held.length > HELD_NAMED ? `${list} ${t('and {count} more', {count: held.length - HELD_NAMED})}` : list
}

// ── Delete, duplicate and discard several rows (task-22ce73ad72423b85) ────────────────
// Beyond LiveView's bar: each runs one row at a time through the single document's own
// action (components/BulkDialog.tsx). This part decides, per row, whether it may go: once
// for the confirm (from the list and its "used in" lookups), and again right before the row
// runs, from a fresh read, since another editor may publish, delete or refer to it meanwhile.

export type BulkAction = 'delete' | 'duplicate' | 'discard'
/** A ticked row as far as a bulk action cares: which versions it has. */
export type BulkRow = {id: string; type: string; draft: boolean; published: boolean}
/** A document that refers to a row (Barkpark's backlinks, lib/data.ts Backlink). */
export type Referrer = {from_doc_id: string; type: string; title: string; via_field: string}
/**
 * Why a row is left alone: other documents refer to it (a delete would leave them pointing
 * at nothing; Barkpark refuses it too), its "used in" could not be read (never read as
 * "nobody"), the role may not, nothing to discard, never published (a discard would delete
 * it), gone already, or the editor stopped the run before it.
 */
export type Hold = 'referenced' | 'unchecked' | 'role' | 'no-changes' | 'never-published' | 'gone' | 'stopped'
export type Step = {row: BulkRow; go: true} | {row: BulkRow; go: false; why: Hold; refs?: Referrer[]}
export type Perms = {canWrite: boolean; canPublish: boolean}

/**
 * One row's verdict. `row` null: it is gone. `refs` undefined: not known (the lookup is
 * still running or failed), which holds a delete back. A Contributor deletes drafts only
 * (deleting a published document unpublishes it), as the document footer's Delete.
 */
export function planRow(action: BulkAction, row: BulkRow | null, refs: Referrer[] | undefined, {canWrite, canPublish}: Perms, id = row?.id ?? ''): Step {
  const stay = (why: Hold, r?: Referrer[]): Step => ({row: row ?? {id, type: '', draft: false, published: false}, go: false, why, ...(r && {refs: r})})
  if (!row) return stay('gone')
  if (!canWrite) return stay('role')
  if (action === 'duplicate') return {row, go: true}
  if (action === 'discard') return !row.draft ? stay('no-changes') : !row.published ? stay('never-published') : {row, go: true}
  if (row.published && !canPublish) return stay('role')
  if (!refs) return stay('unchecked')
  return refs.length ? stay('referenced', refs) : {row, go: true}
}

/** What a copy starts with: the document's own fields, Barkpark's `_` ones left out (the footer's Duplicate too). */
export const copyFields = (from: Record<string, unknown>, rank: Record<string, unknown> = {}): Record<string, unknown> => ({...Object.fromEntries(Object.entries(from).filter(([k]) => !k.startsWith('_'))), ...rank})

/** The confirm's plan: every ticked row, in the list's order, and whether it goes. */
export const planBulk = (action: BulkAction, rows: BulkRow[], perms: Perms, refsOf: (id: string) => Referrer[] | undefined = () => undefined): Step[] =>
  rows.map((row) => planRow(action, row, action === 'delete' ? refsOf(row.id) : [], perms))

/** A row's state in the run: what the result list shows, and what a retry runs again. */
export type RowResult = {state: 'waiting'} | {state: 'running'} | {state: 'done'; copy?: string} | {state: 'skipped'; why: Hold; refs?: Referrer[]} | {state: 'failed'; reason: string}

/** The rows a retry runs: those that failed or were stopped before their turn. Done or held rows never go twice. */
export const retryIds = (results: Map<string, RowResult>): string[] =>
  [...results].filter(([, r]) => r.state === 'failed' || (r.state === 'skipped' && r.why === 'stopped')).map(([id]) => id)

/**
 * Who Barkpark named when it refused a delete as referenced (409 `document_referenced`,
 * `details.referrers`); null when the answer can't be read (cut short, or another error).
 */
export function refusedReferrers(message: string): {id: string; type: string}[] | null {
  try {
    const body = JSON.parse(message.slice(message.indexOf('{'))) as {error?: {code?: string; details?: {referrers?: {id: string; type: string}[]}}}
    return body.error?.code === 'document_referenced' && Array.isArray(body.error.details?.referrers) ? body.error.details.referrers : null
  } catch {
    return null
  }
}

/** Only the row's translation group refers to it: unlinking it lets the delete through (lib/translations.ts). */
export const onlyGroupLink = (referrers: {type: string}[] | null): boolean => !!referrers?.length && referrers.every((r) => r.type === METADATA_TYPE)

/** "Deleted 3 of 5. 1 left alone. 1 not run. 1 failed." on the dialog's result and the toast after. */
export function bulkResultSummary(action: BulkAction, results: RowResult[], t: Translate = english): {tone: 'positive' | 'critical' | 'caution'; title: string; description?: string} {
  const done = results.filter((r) => r.state === 'done').length
  const stopped = results.filter((r) => r.state === 'skipped' && r.why === 'stopped').length
  const held = results.filter((r) => r.state === 'skipped').length - stopped
  const failed = results.filter((r) => r.state === 'failed').length
  const total = results.length
  const title = action === 'delete' ? t('Deleted {done} of {total}', {done, total}) : action === 'duplicate' ? t('Duplicated {done} of {total}', {done, total}) : t('Discarded changes in {done} of {total}', {done, total})
  const parts = [held ? t('{n} left alone.', {n: held}) : '', stopped ? t('{n} not run.', {n: stopped}) : '', failed ? t('{n} failed.', {n: failed}) : ''].filter(Boolean)
  return {tone: failed ? 'critical' : held || stopped ? 'caution' : 'positive', title, description: parts.join(' ') || undefined}
}
