import type {Doc, Field, Schema} from './data'
import {isReferenceMembers, memberFor, membersOf, mergedReference} from './array-members.ts'
import {previewTitle} from './doc-preview.ts'
import type {T} from './i18n'
import {imageRef} from './image.ts'
import {isPortableText} from './pt-diff.ts'
import {showSlot, stable, type Slot} from './publish-review.ts'
import {refId} from './refs.ts'
import {reviewText} from './review-value.ts'

// Publish's review in an editor's words (components/ReviewValue.tsx draws them): a reference by its
// document's title, a picked option by its title, lists and objects row by row. Rich text is shown as
// it is stored: its text alone would hide a changed link or mark. Pure: no server, no React.
//
// THE RULE: two versions that differ in storage never read the same (`tellApart`). It compares the
// finished words, at every level, and where they hide a difference it adds what tells the two apart.
// So a new kind of value needs no case of its own.

/** What is known about a reference's target. Only a read made for this review counts. */
export type Target = {state: 'loading' | 'missing' | 'refused' | 'failed'} | {state: 'found'; doc: Doc; deref: (id: string) => unknown}
/** An asset's file name; `null`: it could not be read. */
export type FileName = {state: 'loading'} | {state: 'read'; name: string | null}

type Node = {stored: unknown; more?: string}
export type Words =
  | (Node & {kind: 'text'; text: string; muted?: boolean; waiting?: boolean; id?: string})
  | (Node & {kind: 'list'; items: {head?: string; words: Words}[]})
  | (Node & {kind: 'rows'; rows: {key: string; name: string; words: Words}[]})
  | (Node & {kind: 'asset'; id: string; isFile: boolean; alt?: string; name: string; waiting: boolean; rest?: Words})

export type WordsContext = {
  t: T
  schemas: Pick<Schema, 'name' | 'fields' | 'listPreview'>[]
  target: (id: string, field: Field | undefined) => Target
  file: (ref: string) => FileName
}

/** What a version without the field holds: no value at all, which is not null. */
const ABSENT = Symbol('absent')
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const isEmpty = (v: unknown) => v === null || v === '' || (typeof v === 'object' && !Object.keys(v as object).length)

/** One version of a field in words. */
export const slotWords = (slot: Slot, field: Field | undefined, c: WordsContext): Words => (slot.present ? wordsOf(slot.value, field, c) : {kind: 'text', stored: ABSENT, text: showSlot(slot, c.t)})

function wordsOf(value: unknown, field: Field | undefined, c: WordsContext): Words {
  const {t} = c
  const text = (words: string, more: Partial<Extract<Words, {kind: 'text'}>> = {}): Words => ({kind: 'text', stored: value, text: words, ...more})
  if (isEmpty(value) || isPortableText(value) || (isRecord(value) && Array.isArray(value.blocks))) return text(showSlot({present: true, value}, t))
  if (typeof value === 'boolean') return text(value ? t('On') : t('Off'))
  if (Array.isArray(value)) {
    const members = field ? membersOf(field) : []
    const refs = isReferenceMembers(members)
    return {
      kind: 'list',
      stored: value,
      items: value.map((item) => {
        const of = refs ? mergedReference(members) : memberFor(members, item)
        return {head: !refs && members.length > 1 ? of?.title : undefined, words: wordsOf(item, of, c)}
      }),
    }
  }
  const asset = isRecord(value) ? imageRef(value) : undefined
  if (asset && isRecord(value)) {
    const {asset: _asset, assetId: _id, url: _url, ...rest} = value
    const file = c.file(asset)
    return {
      kind: 'asset',
      stored: value,
      id: asset,
      isFile: field?.type === 'file' || value._type === 'file',
      alt: typeof value.alt === 'string' && value.alt ? value.alt : undefined,
      name: file.state === 'loading' ? t('Loading…') : (file.name ?? asset),
      waiting: file.state === 'loading',
      rest: Object.keys(rest).some((k) => !k.startsWith('_')) ? rows(rest, field?.fields, c) : undefined,
    }
  }
  const id = field?.type === 'reference' || isRecord(value) ? refId(value) : undefined
  if (id) {
    const target = c.target(id, field)
    if (target.state === 'found') {
      const {doc, deref} = target
      const title = previewTitle(doc, c.schemas.find((s) => s.name === doc._type), t, deref)
      return text(doc._draft ? t('{title} (draft)', {title}) : title, {id})
    }
    if (target.state === 'loading') return text(t('Loading…'), {muted: true, waiting: true})
    if (target.state === 'missing') return text(t('The document does not exist'), {muted: true, id})
    if (target.state === 'refused') return text(t('You do not have access'), {muted: true, id})
    // The read failed, so its title is not known: the value as it is stored, and why.
    return text(`${id} (${t('Could not load the document')})`, {muted: true, id})
  }
  if (isRecord(value)) return rows(value, field?.fields, c)
  return text((field && reviewText(field, value)) ?? String(value))
}

/** An object's fields, each by its title. Barkpark's own keys (_key, _type) are not content. */
function rows(value: Record<string, unknown>, fields: Field[] | undefined, c: WordsContext): Words {
  const {t} = c
  const names: Record<string, string> = {alt: t('Alternative text'), caption: t('Caption'), hotspot: t('Hotspot'), crop: t('Crop')}
  return {
    kind: 'rows',
    stored: value,
    rows: Object.keys(value)
      .filter((k) => !k.startsWith('_'))
      .map((key) => {
        const field = fields?.find((f) => f.name === key)
        return {key, name: field?.title ?? names[key] ?? key, words: wordsOf(value[key], field, c)}
      }),
  }
}

/** The words as they are read, structure and all. */
export function plain(w: Words): string {
  const more = w.more ? ` (${w.more})` : ''
  if (w.kind === 'text') return w.text + more
  if (w.kind === 'list') return w.items.map((i) => `${i.head ? `${i.head} ` : ''}${plain(i.words)}`).join('\n') + more
  if (w.kind === 'rows') return w.rows.map((r) => `${r.name} ${plain(r.words)}`).join('\n') + more
  return `${w.name}${more}${w.rest ? `\n${plain(w.rest)}` : ''}`
}

/** Still being read, itself or anything in it. */
export function waiting(w: Words): boolean {
  if (w.kind === 'text') return !!w.waiting
  if (w.kind === 'list') return w.items.some((i) => waiting(i.words))
  if (w.kind === 'rows') return w.rows.some((r) => waiting(r.words))
  return w.waiting || (!!w.rest && waiting(w.rest))
}

const signature = (w: Words) => (w.stored === ABSENT ? '' : stable(w.stored))
/** How a text looks: blanks at its ends or doubled, invisible characters and split accents do not show. */
const looks = (s: string) => s.normalize('NFC').replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim()
/** The stored value with every character that does not show spelled out. */
const spelled = (v: unknown) =>
  stable(v)
    .replace(/[^\S ]|[\p{Cc}\p{Cf}\p{M}]/gu, (ch) => [...Array(ch.length).keys()].map((i) => `\\u${ch.charCodeAt(i).toString(16).padStart(4, '0')}`).join(''))
    .replace(/ {2,}/g, (run) => '\\u0020'.repeat(run.length))

/** What can be added to `w` to tell it apart, the plainest first: its id, its stored value, that value in full. */
const details = (w: Words): string[] => {
  if (w.stored === ABSENT) return ['', '', '']
  return ['id' in w && w.id ? w.id : w.kind === 'rows' ? hiddenKeys(w.stored) : typeof w.stored === 'object' ? stable(w.stored) : String(w.stored), stable(w.stored), spelled(w.stored)]
}
/** The keys an object's rows leave out, which may be all that changed. */
const hiddenKeys = (v: unknown) =>
  Object.entries(v as Record<string, unknown>)
    .filter(([k]) => k.startsWith('_'))
    .map(([k, x]) => `${k}: ${typeof x === 'string' ? x : stable(x)}`)
    .join(', ')

type Place = {depth: number; before: Words[]; after: Words[]}

/** Every part of both versions by where it stands (a list's items stand in one place), so a moved item is met too. */
function places(before: Words, after: Words): Place[] {
  const at = new Map<string, Place>()
  const walk = (w: Words, side: 'before' | 'after', path: string, depth: number) => {
    const place = at.get(path) ?? {depth, before: [], after: []}
    at.set(path, place)
    place[side].push(w)
    if (w.kind === 'list') for (const i of w.items) walk(i.words, side, `${path}[]`, depth + 1)
    if (w.kind === 'rows') for (const r of w.rows) walk(r.words, side, `${path}.${JSON.stringify(r.key)}`, depth + 1)
    // An asset's other fields are the asset's own.
    if (w.kind === 'asset' && w.rest?.kind === 'rows') for (const r of w.rest.rows) walk(r.words, side, `${path}.${JSON.stringify(r.key)}`, depth + 1)
  }
  walk(before, 'before', '', 0)
  walk(after, 'after', '', 0)
  return [...at.values()].sort((a, b) => b.depth - a.depth)
}

/** `few` in `many`, in order: then `many` only has more of them, which their number shows. */
const within = (few: string[], many: string[]) => {
  let i = 0
  for (const x of many) if (i < few.length && few[i] === x) i++
  return i === few.length
}

/**
 * Adds to both versions what tells them apart wherever they read the same and are not. Innermost
 * first, so a list says which item it is before the whole list is doubted. In one place, the parts
 * with the same words are compared as they come: if one version's values are not just the other's
 * with some more (or fewer), something is hidden, and each of them says more: an id, else the stored
 * value, else that value with its invisible characters spelled out.
 */
export function tellApart(before: Words, after: Words): void {
  if (signature(before) === signature(after)) return
  for (const place of places(before, after)) {
    const groups = new Map<string, {before: Words[]; after: Words[]}>()
    for (const side of ['before', 'after'] as const)
      for (const w of place[side]) {
        if (waiting(w)) continue // its words are not in yet
        const key = looks(plain(w))
        const group = groups.get(key) ?? {before: [], after: []}
        groups.set(key, group)
        group[side].push(w)
      }
    for (const g of groups.values()) {
      const b = g.before.map(signature)
      const a = g.after.map(signature)
      if (within(b, a) || within(a, b)) continue
      const all = [...g.before, ...g.after]
      const said = all.map(details)
      const last = said[0]!.length - 1
      const enough = (n: number) => {
        const by = new Map<string, string>()
        return all.every((w, i) => {
          const words = said[i]![n]!
          const shown = n === last ? words : looks(words)
          const other = by.get(shown)
          by.set(shown, signature(w))
          return other === undefined || other === signature(w)
        })
      }
      const level = [...Array(last).keys()].find(enough) ?? last
      all.forEach((w, i) => void (w.more = said[i]![level] || undefined))
    }
  }
}
