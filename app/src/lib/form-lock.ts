// A document form that is shown but not to be edited: the Published view, a history revision,
// a deleted document, a scheduled one, or a seat that can't write. The form draws disabled
// (DocumentPane's fieldset and FormDisabledContext), and its one edit function refuses too, so
// nothing reached some other way (a dialog drawn outside the fieldset, a paste key, a canvas)
// writes a draft from a read-only view. Publish, Discard and Restore are document actions, not
// form edits: they don't pass here.
import type {Field, Schema} from './data'
import {previewCanvasOps} from './canvas-ops.ts'
import {canvasObjectsReadOnly, fieldState, hasCanvasObjectRules, pathReadOnly, writeChangesLocked, type FieldConditions, type Person} from './conditions.ts'
import {getPath, setPath} from './paths.ts'
import type {SchemaLike} from './pt-value.ts'
import type {FieldLock} from './doc-lock.ts'

export type FormState = {published: boolean; revision: boolean; gone: boolean; scheduled: boolean; canWrite: boolean}

export const formLocked = (s: FormState) => s.published || s.revision || s.gone || s.scheduled || !s.canWrite

/** What the canvas writes, to judge it by, with the person (lib/conditions.ts Person, handed on its own): the type, the draft, the config's `form.conditions`. */
/** `schemas`: the studio's, for a rich-text object of a named type (conditions.ts pathReadOnly); undefined while not loaded. */
export type CanvasBody = {schema: Schema | undefined; doc: Record<string, unknown> | null | undefined; rules: Record<string, FieldConditions> | undefined; schemas?: SchemaLike[]; zone?: string}

/**
 * The fields the whole-document canvas shows and writes: its layout's, the body regions and
 * the bound field blocks. With no layout (a paper type without one in this workspace) it holds
 * the type's body: its rich-text fields.
 */
export function canvasFields(schema: Schema): Field[] {
  const named = new Set((schema.layout ?? []).map((l) => l.name))
  return schema.fields.filter((f) => (named.size ? named.has(f.name) : f.type === 'richText'))
}

/**
 * The canvas as this person may have it, field by field as the form decides (fieldState):
 * not shown while one of its fields is hidden from them (the canvas cannot leave one out, so
 * the form shows the rest), read-only while one is read-only (it cannot lock one block).
 * Without the type or the draft there is nothing to judge by: read-only.
 */
function canvasAccessDetail(user: Person, {schema, doc, rules}: CanvasBody): 'hidden' | 'editable' | 'field' | 'nested' | 'unavailable' {
  if (!schema || !doc) return 'unavailable'
  const fields = canvasFields(schema)
  const states = fields.map((f) => fieldState(schema.name, f, doc, user, rules))
  if (states.some((s) => s.hidden)) return 'hidden'
  if (states.some((s) => s.readOnly)) return 'field'
  // Whole-document ops project back into the body's blocks. Reserve fields with nested
  // object rules for their field canvas, where we can judge the exact field value.
  const hasObjectRules = schema.fields.some((f) => (f.name === 'body' || fields.includes(f)) && hasCanvasObjectRules(schema.name, f, rules))
  return hasObjectRules ? 'nested' : 'editable'
}

export function canvasAccess(user: Person, body: CanvasBody): 'hidden' | 'readOnly' | 'editable' {
  const detail = canvasAccessDetail(user, body)
  return detail === 'hidden' || detail === 'editable' ? detail : 'readOnly'
}

/** The whole-document Freeform canvas holds the draft. It is not drawn where the pane shows another
 * version (Published, a history revision) or where it would show a field hidden from this person,
 * and is read-only wherever the form is locked or one of its fields is read-only for this person
 * (canvasAccess): "Edit the body in Freeform" opens it, and it must not change what the form may not. */
export function freeformCanvas(s: FormState, user: Person, body: CanvasBody): 'hidden' | 'readOnly' | 'editable' {
  if (s.published || s.revision) return 'hidden'
  const access = canvasAccess(user, body)
  return access === 'hidden' ? 'hidden' : formLocked(s) ? 'readOnly' : access
}

/**
 * Why the Freeform canvas is read-only (`null` when editable or hidden):
 * - `'locked'`: the document is locked (scheduled, deleted, or read-only seat).
 * - `'field'`: a canvas field is read-only for this person.
 * - `'nested'`: a body or canvas field has a block rule that keeps Freeform read-only.
 * - `'unavailable'`: the schema or document has not loaded yet.
 */
export type FreeformReadOnlyReason = 'locked' | 'field' | 'nested' | 'unavailable'

export function freeformReadOnlyReason(s: FormState, user: Person, body: CanvasBody): FreeformReadOnlyReason | null {
  if (s.published || s.revision) return null
  const detail = canvasAccessDetail(user, body)
  if (detail === 'hidden') return null
  if (formLocked(s)) return 'locked'
  return detail === 'editable' ? null : detail
}

/**
 * A pane's FieldLock (lib/doc-lock.ts): judged when a write is made, on what `now()` holds
 * then (the type, the doc, the rules, the canvas as freeformCanvas has it), for `user`: a new
 * person makes a new FieldLock.
 * Without the type or the doc nothing can be judged, and the write is refused.
 */
export const paneFieldLock = (now: () => CanvasBody & {canvas: ReturnType<typeof freeformCanvas>}, user: Person, refused: (path: string) => void): FieldLock => ({
  readOnly: (path, next) => {
    const {schema, doc, rules, schemas, zone} = now()
    if (!schema || !doc || pathReadOnly(schema.name, schema.fields, doc, user, rules, path, schemas)) return true
    if (!next) return false
    const value = typeof next.value === 'function' ? (next.value as (v: unknown, d: unknown) => unknown)(getPath(doc, path), doc) : next.value
    return writeChangesLocked(schema.name, schema.fields, doc, user, rules, path, value, schemas, zone)
  },
  checksCanvasBatch: (path) => {
    const {schema, rules} = now()
    const field = schema?.fields.find((f) => f.name === path)
    return !!(schema && field && hasCanvasObjectRules(schema.name, field, rules))
  },
  canvasBatchReadOnly: (path, {doc, ops}) => {
    const {schema, rules, schemas} = now()
    const field = schema?.fields.find((f) => f.name === path)
    if (!schema || !field) return true
    if (!hasCanvasObjectRules(schema.name, field, rules)) return false
    if (pathReadOnly(schema.name, schema.fields, doc, user, rules, path, schemas)) return true
    if (canvasObjectsReadOnly(schema.name, field, doc, user, rules)) return true
    const blocks = previewCanvasOps(doc[path], ops)
    if (!blocks) return true
    const next = setPath(doc, `${path}.blocks`, blocks)
    return canvasObjectsReadOnly(schema.name, field, next, user, rules)
  },
  get canvas() {
    return now().canvas !== 'editable'
  },
  refused,
})

/** `edit`, refused (false, nothing written) while `locked()` says so when it is called. */
export const unlessLocked =
  <A extends unknown[], R>(locked: () => boolean, edit: (...a: A) => R) =>
  (...a: A): R | false =>
    locked() ? false : edit(...a)
