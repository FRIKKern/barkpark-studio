// The write side of the form lock (lib/form-lock.ts). Each document pane says whether its form
// is locked for the doc it shows, and which of its fields this person may not change by hand (the
// one rule, lib/conditions.ts fieldState). A doc is locked when every pane showing it is locked; a
// field likewise. Where an edit by hand is written, this is checked when it is called:
// edits.edit() for the form's fields (the doc and the field written), "Keep mine" on a clash
// (edits.settleClash), and the Freeform/Body canvas's block batch (PortableDocEditor: the doc, its
// field canvas's field, or the whole-document canvas). So a locked pane, or a field read-only for
// this person, refuses there whatever led to the edit: a key, a menu, a replay of kept edits, an
// undo, a card's button. A refused field write is said (the pane names the field); a canvas batch
// keeps its words with the reason.
// A document action's `set` (edits.setByAction) is code the developer wrote, not an edit by hand:
// it keeps the document lock only, and writes a field the form shows read-only, as Sanity's
// patch.execute does. A doc no pane shows (a list's bulk action, the Presentation page) is not
// locked here; those callers judge for themselves. Publish, Discard, Unpublish, Restore, Revert,
// Pause to edit, Duplicate and Delete do not come here. Nor do the server's own frames (another
// editor's write, a rebase onto it): only this person's edits are judged.

import type {BlockOp} from './blocks.ts'
import {mayWrite, type WriteBy} from './conditions.ts'

/** What a pane says of the fields of the doc it shows, for this person, read when a write is made. */
export type FieldLock = {
  /**
   * A write to `path` (a field, or a path into one) this person may not make (conditions.ts
   * pathReadOnly); with `next`, the value written (or a function of the value there), also one
   * that changes a locked value beneath the path (conditions.ts writeChangesLocked).
   */
  readOnly: (path: string, next?: Next) => boolean
  /** The whole-document canvas may not be written: one of its fields is read-only or hidden for this person (form-lock.ts canvasAccess). */
  canvas: boolean
  /** A field canvas with nested rules judges a batch on its exact server revision. */
  checksCanvasBatch?: (path: string) => boolean
  canvasBatchReadOnly?: (path: string, batch: CanvasBatch) => boolean
  /** Told when a write to `path` is refused here, to say so. */
  refused: (path: string) => void
}
/** The value a write puts at its path: as given, or a function of the value there now (edits.ts edit). */
export type Next = {value: unknown}
type CanvasBatch = {doc: Record<string, unknown>; ops: BlockOp[]}
type Shown = {locked: boolean; fields?: FieldLock}

const shown = new Map<string, Map<object, Shown>>()

/** `pane` (any object that stays the same while the pane is mounted) shows `id`, locked or not, and judges its fields with `fields`. */
export function showDoc(id: string, pane: object, locked: boolean, fields?: FieldLock) {
  const panes = shown.get(id) ?? new Map<object, Shown>()
  shown.set(id, panes.set(pane, {locked, fields}))
}

export function hideDoc(id: string, pane: object) {
  const panes = shown.get(id)
  if (panes?.delete(pane) && !panes.size) shown.delete(id)
}

const every = (id: string, refuses: (s: Shown) => boolean) => {
  const panes = shown.get(id)
  return !!panes && [...panes.values()].every(refuses)
}

/** Read when the write is made, not when the function that makes it was. */
export const docLocked = (id: string): boolean => every(id, (s) => s.locked)

/** A write to `path` in `id`: refused while every pane showing the doc is locked or says this person may not make it. */
export const fieldLocked = (id: string, path: string, next?: Next): boolean => every(id, (s) => s.locked || !!s.fields?.readOnly(path, next))

/** A canvas batch on `id`: a field canvas's (`field`) as a write to that field, the whole-document canvas's as its fields say. */
export const canvasLocked = (id: string, field?: string, batch?: CanvasBatch): boolean => every(id, (s) =>
  s.locked || (field ? !!(s.fields?.readOnly(field) || (batch && s.fields?.canvasBatchReadOnly?.(field, batch))) : !!s.fields?.canvas),
)

export const checksCanvasBatch = (id: string, field: string): boolean =>
  [...(shown.get(id)?.values() ?? [])].some((s) => s.fields?.checksCanvasBatch?.(field))

/**
 * Whether a write `by` someone to `path` in `id` may go ahead now: conditions.ts mayWrite, the one
 * decision, asked with what the doc's panes say when it is made. A field write refused by hand or
 * by Keep mine is said by the pane unless the caller is checking a refusal it already reported.
 * A replay's refused fields are named by its caller.
 */
export function writeAllowed(by: WriteBy, id: string, path?: string, next?: Next, {announce = true} = {}): boolean {
  const answer = mayWrite(by, {docLocked: docLocked(id), fieldReadOnly: path !== undefined && fieldLocked(id, path, next)})
  if (answer === 'field read-only' && announce && by !== 'replay') [...(shown.get(id)?.values() ?? [])].find((s) => s.fields)?.fields!.refused(path!)
  return answer === 'ok'
}

/**
 * Kept edits put back, field by field, by `put`: each only where writeAllowed('replay') says so.
 * The others are not sent: returned, for the caller to keep and name.
 */
export function putBackKept(id: string, fields: [string, unknown][], put: (field: string, value: unknown) => unknown): string[] {
  const refused: string[] = []
  for (const [f, v] of fields) {
    // `put` false: its own gate refused what it would write (the value merged with the doc as it is now).
    if (!writeAllowed('replay', id, f, {value: v}) || put(f, v) === false) refused.push(f)
  }
  return refused
}

/**
 * `write`, made only when writeAllowed(`by`, the doc `idOf` its arguments, the field `pathOf`
 * them) says so; refused, it is false and nothing is written. A caller reads the false before it
 * says the write was made.
 */
export const gated =
  <A extends unknown[], R>(by: WriteBy, idOf: (args: NoInfer<A>) => string, write: (...a: A) => R, pathOf: (args: NoInfer<A>) => string, nextOf?: (args: NoInfer<A>) => Next) =>
  (...a: A): R | false =>
    writeAllowed(by, idOf(a), pathOf(a), nextOf?.(a)) ? write(...a) : false

/** `write`, refused (false, nothing written) while the doc it writes (`idOf` its arguments) is locked when it is called. */
export const unlessDocLocked =
  <A extends unknown[], R>(idOf: (args: NoInfer<A>) => string, write: (...a: A) => R) =>
  (...a: A): R | false =>
    docLocked(idOf(a)) ? false : write(...a)
