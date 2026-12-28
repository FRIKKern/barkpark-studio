import type {Field} from './data'
import {pastedRef} from './refs'
import {hasList, listValues} from './list-options'
import {toast} from '../components/Toasts'
import {t, type Vars} from './i18n'
import {fromBase64, toBase64} from './clipboard-base64'
import {insertItems} from './array-paste'
import {slugText, slugWrite} from './slug-shape'

// Sanity's copy/paste (J29): "Copy field" / "Paste field" on a field's "…" menu,
// "Copy document" / "Paste document" on the document's, through the system clipboard
// in Sanity's format (below). A paste only lands where the schema types match, as in
// Sanity ("Invalid clipboard item").

/** `append`: an array item, copied as Sanity does: a one-item list under its array's type, which a paste adds to the end. */
export type ClipField = {name: string; sig: string; value: unknown; append?: boolean}
export type Clip = {kind: 'field'; field: ClipField} | {kind: 'document'; docType: string; fields: ClipField[]}

const KEY = 'studio.clipboard'

/** A field's type, reduced to what decides whether a value fits it. */
export function signature(f: Field): string {
  switch (f.type) {
    case 'string':
    case 'text':
    case 'url':
    case 'email':
    case 'select':
    case 'markdown':
      return 'string'
    // A tags field stores a list of strings (lib/broken.ts), so it pastes as one.
    case 'tags':
      return 'array:string'
    // Every type its `to` accepts, sorted, so a paste can check each one (transfer, fits).
    case 'reference':
      return `reference:${f.to?.length ? f.to.map((x) => x.type).sort().join(',') : f.refType}`
    case 'arrayOf':
      return `array:${f.of ? signature(f.of) : '?'}`
    case 'composite':
      return `object:${(f.fields ?? []).map((s) => `${s.name}=${signature(s)}`).sort().join(',')}`
    default:
      return f.type
  }
}

const NUMBERS = ['number', 'integer', 'float']
// A copied row, a paste beside a row, or a single value going into a string list.
export const appends = (item: ClipField, target: string, at?: number) =>
  item.append || (at !== undefined && Array.isArray(item.value)) || (target === 'array:string' && (item.sig === 'string' || NUMBERS.includes(item.sig)))

type TransferResult<Why> = {value: unknown} | {why: Why}
type Explain<Why> = (key: string, vars?: Vars) => Why

/**
 * What a copied `item` pastes as in field `f` (now holding `current`), as Sanity's transferValue,
 * or why it can't, in Sanity's words. A number goes into text as its digits (Count 3 -> Title '3'),
 * and a number or text into a list of strings as one more item; a field with a list takes only its values.
 * `at`: a row's Paste item before/after (lib/array-paste.ts): the copied items go in at that index.
 */
export function transfer(item: ClipField, f: Field, current: unknown, at?: number): TransferResult<string>
export function transfer<Why>(item: ClipField, f: Field, current: unknown, at: number | undefined, explain: Explain<Why>): TransferResult<Why>
export function transfer(item: ClipField, f: Field, current: unknown, at?: number, explain: Explain<unknown> = t): TransferResult<unknown> {
  const target = signature(f)
  let {sig, value} = item
  if (NUMBERS.includes(sig) && (target === 'string' || target === 'array:string')) (sig = 'string'), (value = String(value))
  // Sanity has one number type: number, integer and float paste into each other; an integer takes only a whole one.
  if (NUMBERS.includes(sig) && NUMBERS.includes(target)) {
    if (target === 'integer' && !Number.isInteger(value)) return {why: explain('Must be an integer')}
    sig = target
  }
  if (sig === 'string' && target === 'array:string') (sig = target), (value = [value])
  if (fits(sig, target)) sig = target
  if (sig !== target) return {why: mismatch(sig, value, target, explain)}
  // A field with a list (a select, or a number's options.list) takes only its values, as they are.
  const allowed = hasList(f) ? listValues(f) : []
  if (hasList(f) && value != null && !allowed.includes(value)) return {why: explain('Value "{value}" is not allowed in "{list}"', {value: String(value), list: allowed.join(',')})}
  // A copied plain slug keeps the destination's wrapper when it has one.
  if (f.type === 'slug' && typeof value === 'string') value = slugWrite(current, value)
  // Sanity's: a reference takes the strength of the field it lands in (lib/refs.ts pastedRef).
  if (f.type === 'reference') value = pastedRef(value, f.weak)
  // A bare id made an object in a list gets a key, as every list item has one.
  if (f.type === 'arrayOf' && f.of?.type === 'reference' && Array.isArray(value))
    value = value.map((v) => (typeof v === 'string' && f.of!.weak ? {_key: crypto.randomUUID().replace(/-/g, '').slice(0, 12), ...(pastedRef(v, true) as object)} : pastedRef(v, f.of!.weak)))
  return {value: appends(item, target, at) ? insertItems(current, rekeyed(value as unknown[]), at) : value}
}

/** A reference (or list of them) lands where the field accepts every type it was copied as: author into person-or-author. */
function fits(sig: string, target: string): boolean {
  const prefix = /^(array:)?reference:/.exec(sig)?.[0]
  if (!prefix || !target.startsWith(prefix)) return false
  const accepts = target.slice(prefix.length).split(',')
  return sig.slice(prefix.length).split(',').every((type) => accepts.includes(type))
}

function mismatch<Why>(sig: string, value: unknown, target: string, explain: Explain<Why>): Why {
  const [from, to] = [sig.split(':'), target.split(':')]
  if (from[0] === 'reference' && to[0] === 'reference')
    return explain('References of type "{source}" is not allowed in reference field that accepts types "{target}"', {source: from[1]!.split(',').join(', '), target: to[1]!.split(',').join(', ')})
  if (from[0] === 'array' && to[0] === 'array') {
    const first = (value as unknown[])[0]
    const type = first && typeof first === 'object' ? ((first as {_type?: string})._type ?? 'object') : typeof first
    return explain('Value of type "{type}" is not allowed in this array field', {type})
  }
  return explain('Source and target schema types are not compatible')
}

const asText = (v: unknown): string =>
  v == null ? '' : typeof v === 'object' ? (Array.isArray(v) ? v.map(asText).filter(Boolean).join(', ') : Object.entries(v).filter(([k]) => !k.startsWith('_')).map(([, x]) => asText(x)).filter(Boolean).join(', ')) : String(v)

/** Sanity's isEmptyValue, plus cleared slugs. */
export function isEmpty(v: unknown, sig?: string): boolean {
  if (sig === 'slug' || (sig === undefined && (v as {_type?: unknown})?._type === 'slug')) return !slugText(v)
  return v == null || (Array.isArray(v) ? v.length === 0 : typeof v === 'object' && Object.keys(v).join() === '_key')
}

// The system clipboard, in Sanity's format (task-11fcedbfe2d62bc8), so a copy pastes in
// another tab, window or browser and between Sanity and this studio, and copying anything
// else afterwards means "Nothing to paste" (the studio copy used to stay and paste stale).
// Sanity writes its item as JSON under a web custom type, again base64 in text/html (the
// browsers without custom types), and the words as text/plain. Ours rides along in the
// same item under `barkpark` (Sanity reads past keys it doesn't know), typed as ours.
export const SANITY_TYPE = 'web application/vnd.sanity-clipboard-item+json'

type SanityItem = {
  type: 'sanityClipboardItem'
  documentId?: string
  documentType?: string
  isDocument: boolean
  schemaTypeName: string
  valuePath: unknown[]
  value: unknown
  patchType: 'replace'
  barkpark?: Clip
}

/** Sanity's schema type name for one of our signatures (what decides whether its paste lands). */
const sanityTypeOf = (sig: string): string => (sig.startsWith('reference:') ? 'reference' : sig.startsWith('array:') ? 'array' : sig.startsWith('object:') ? 'object' : sig)

/** `doc`: the document it was copied from; Sanity refuses a field item without its type ("Invalid clipboard item"). */
function sanityItem(clip: Clip, doc?: {id?: string; type?: string}): SanityItem {
  const docId = doc?.id
  if (clip.kind === 'document')
    return {type: 'sanityClipboardItem', documentId: docId, documentType: clip.docType, isDocument: true, schemaTypeName: clip.docType, valuePath: [], value: {_type: clip.docType, ...Object.fromEntries(clip.fields.filter((f) => f.value !== undefined).map((f) => [f.name, f.value]))}, patchType: 'replace', barkpark: clip}
  return {type: 'sanityClipboardItem', documentId: docId, documentType: doc?.type, isDocument: false, schemaTypeName: sanityTypeOf(clip.field.sig), valuePath: [clip.field.name], value: clip.field.value, patchType: 'replace', barkpark: clip}
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]!)

/**
 * Copy: the system clipboard (Sanity's three types); this browser keeps it too, only for a
 * browser that can't read it back. An empty value is refused with Sanity's warning and
 * leaves both clipboards as they were, so a later paste can't wipe a field.
 */
export async function copy(clip: Clip, doc?: {id?: string; type?: string}) {
  const empty = clip.kind === 'field'
    ? isEmpty(clip.field.append ? (clip.field.value as unknown[])[0] : clip.field.value, clip.field.sig)
    : clip.fields.every((f) => isEmpty(f.value, f.sig))
  if (empty) return void toast({tone: 'caution', title: t('Empty value, nothing to copy')})
  // Omit cleared slugs from both the native document payload and the browser's fallback.
  if (clip.kind === 'document') clip = {...clip, fields: clip.fields.filter((f) => f.sig !== 'slug' || !isEmpty(f.value, f.sig))}
  try {
    localStorage.setItem(KEY, JSON.stringify(clip))
  } catch {
    /* private mode: the system clipboard still has it */
  }
  const text = clip.kind === 'field' ? asText(clip.field.value) : clip.fields.map((f) => asText(f.value)).filter(Boolean).join(', ')
  const json = JSON.stringify(sanityItem(clip, doc))
  const html = `<div data-sanity-clipboard-base64="${toBase64(json)}"><p>${escapeHtml(text)}</p></div>`
  const blob = (type: string, body: string) => new Blob([body], {type: type.replace(/^web /, '')})
  try {
    await navigator.clipboard.write([new ClipboardItem({[SANITY_TYPE]: blob(SANITY_TYPE, json), 'text/html': blob('text/html', html), 'text/plain': blob('text/plain', text)})])
  } catch {
    // A browser without web custom types: the item rides in text/html, as Sanity's does.
    await navigator.clipboard?.write?.([new ClipboardItem({'text/html': blob('text/html', html), 'text/plain': blob('text/plain', text)})]).catch(() => navigator.clipboard?.writeText(text).catch(() => {}))
  }
}

/** Copy item `i` of array `arrayId` (signature `sig`). */
export const copyItem = (arrayId: string, i: number, sig: string, item: unknown) => copy({kind: 'field', field: {name: `${arrayId}[${i}]`, sig, value: [item], append: true}})

/** An appended copy's items with fresh keys, so a paste into the array it came from adds a new row. */
export const rekeyed = (items: unknown[]) =>
  items.map((it) => (it && typeof it === 'object' && '_key' in it ? {...it, _key: crypto.randomUUID().replace(/-/g, '').slice(0, 12)} : it))

/** A Sanity item as one of ours: its own copy if it is ours, else what its value says. */
function fromSanity(item: SanityItem): Clip | null {
  if (item.barkpark && (item.barkpark.kind === 'field' || item.barkpark.kind === 'document')) return item.barkpark
  const sigOf = (type: string, value: unknown) =>
    ['string', 'text', 'url', 'email'].includes(type) ? 'string' : ['number', 'boolean', 'date', 'datetime'].includes(type) ? type : typeof value === 'string' && type === '' ? 'string' : `sanity:${type}`
  if (item.isDocument) {
    const value = (item.value ?? {}) as Record<string, unknown>
    const kind = (v: unknown) => (typeof v === 'string' ? 'string' : typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'boolean' : 'sanity:object')
    return {kind: 'document', docType: item.documentType ?? item.schemaTypeName, fields: Object.entries(value).filter(([k]) => !k.startsWith('_')).map(([name, v]) => ({name, sig: kind(v), value: v}))}
  }
  const last = [...item.valuePath].reverse().find((p) => typeof p === 'string')
  return {kind: 'field', field: {name: typeof last === 'string' ? last : '', sig: sigOf(item.schemaTypeName, item.value), value: item.value}}
}

const parse = (json: string): SanityItem | null => {
  try {
    const item = JSON.parse(json) as SanityItem
    return item?.type === 'sanityClipboardItem' ? item : null
  } catch {
    return null
  }
}

/**
 * Paste: what the system clipboard holds now, ours or Sanity's; anything else is nothing
 * to paste. Only a browser that can't read the clipboard falls back to this browser's copy.
 */
export async function read(): Promise<Clip | null> {
  let items: ClipboardItems
  try {
    items = await navigator.clipboard.read()
  } catch (e) {
    // Refused outright (no clipboard API, or reading not allowed here): this browser's copy.
    if (!(e instanceof DOMException) || e.name === 'NotAllowedError' || !navigator.clipboard?.read) return readKept()
    return null
  }
  for (const it of items) {
    if (it.types.includes(SANITY_TYPE)) {
      const item = parse(await (await it.getType(SANITY_TYPE)).text())
      if (item) return fromSanity(item)
    }
    if (it.types.includes('text/html')) {
      const b64 = /data-sanity-clipboard-base64="([^"]+)"/.exec(await (await it.getType('text/html')).text())?.[1]
      const item = b64 ? parse(fromBase64(b64)) : null
      if (item) return fromSanity(item)
    }
  }
  return null
}

function readKept(): Clip | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as Clip) : null
  } catch {
    return null
  }
}
