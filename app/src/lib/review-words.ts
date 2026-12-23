import type {Codelist} from './codelists'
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
// document's title and its id, a picked option by its title, lists and objects row by row. Rich text is
// shown as it is stored: its text alone would hide a changed link or mark. Pure: no server, no React.
//
// Words leave things out. So `alsoChanged` compares what is stored, place by place, and names every
// difference no word shows. A new kind of value needs no case of its own: what its words leave out is there.

/** What is known about a reference's target. Only a read made for this review counts. `draft`: its title is from a draft. */
export type Target = {state: 'loading' | 'missing' | 'refused' | 'failed'} | {state: 'found'; doc: Doc; draft: boolean; deref: (id: string) => unknown}
/** An asset's file name; `null`: it could not be read. */
export type FileName = {state: 'loading'} | {state: 'read'; name: string | null}
/** A code list; `null`: there is none, or it could not be read. */
export type Codes = {state: 'loading'} | {state: 'read'; list: Codelist | null}

/** `stored`: the value these words stand for. `shown`: the keys of it they show. */
type Node = {stored: unknown; shown: string[]}
export type Words =
  /** `id`: shown after the text, small. `raw`: the text is the whole stored value. */
  | (Node & {kind: 'text'; text: string; id?: string; muted?: boolean; waiting?: boolean; raw?: boolean})
  | (Node & {kind: 'list'; items: {head?: string; words: Words}[]})
  | (Node & {kind: 'rows'; rows: {key: string; name: string; words: Words}[]})
  | (Node & {kind: 'asset'; id: string; isFile: boolean; alt?: string; name: string | null; waiting: boolean; rest?: Words})

export type WordsContext = {
  t: T
  schemas: Pick<Schema, 'name' | 'fields' | 'listPreview'>[]
  target: (id: string, field: Field | undefined) => Target
  file: (ref: string) => FileName
  codes: (id: string) => Codes
}

/** What a version without the field holds: no value at all, which is not null. */
const ABSENT = Symbol('absent')
type Rec = Record<string, unknown>
const isRecord = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v)
const isEmpty = (v: unknown) => v === null || v === '' || (typeof v === 'object' && !Object.keys(v as object).length)

/** One version of a field in words. */
export const slotWords = (slot: Slot, field: Field | undefined, c: WordsContext): Words => (slot.present ? wordsOf(slot.value, field, c) : {kind: 'text', stored: ABSENT, shown: [], text: showSlot(slot, c.t)})

function wordsOf(value: unknown, field: Field | undefined, c: WordsContext): Words {
  const {t} = c
  const text = (words: string, more: Partial<Extract<Words, {kind: 'text'}>> = {}): Words => ({kind: 'text', stored: value, shown: [], text: words, ...more})
  if (isEmpty(value) || isPortableText(value) || (isRecord(value) && Array.isArray(value.blocks))) return text(showSlot({present: true, value}, t), {raw: true})
  if (typeof value === 'boolean') return text(value ? t('On') : t('Off'))
  if (Array.isArray(value)) {
    const members = field ? membersOf(field) : []
    const refs = isReferenceMembers(members)
    return {
      kind: 'list',
      stored: value,
      shown: [],
      items: value.map((item) => {
        const of = refs ? mergedReference(members) : memberFor(members, item)
        // A list of choices has them on the list itself.
        const choices = of && !of.options && !isRecord(item) && field?.options ? {...of, options: field.options} : of
        return {head: !refs && members.length > 1 ? of?.title : undefined, words: wordsOf(item, choices, c)}
      }),
    }
  }
  const asset = isRecord(value) ? imageRef(value) : undefined
  if (asset && isRecord(value)) {
    const {asset: _asset, assetId: _id, url: _url, ...rest} = value
    const file = c.file(asset)
    const others = Object.keys(rest).some((k) => !k.startsWith('_')) ? rows(rest, field, c) : undefined
    return {
      kind: 'asset',
      stored: value,
      shown: others?.shown ?? [],
      id: asset,
      isFile: field?.type === 'file' || value._type === 'file',
      alt: typeof value.alt === 'string' && value.alt ? value.alt : undefined,
      name: file.state === 'loading' ? t('Loading…') : file.name,
      waiting: file.state === 'loading',
      rest: others,
    }
  }
  const id = field?.type === 'reference' || isRecord(value) ? refId(value) : undefined
  if (id) {
    const target = c.target(id, field)
    const ref = (words: string, more = {}) => text(words, {id, shown: ['_ref'], ...more})
    if (target.state === 'found') {
      const title = previewTitle(target.doc, c.schemas.find((s) => s.name === target.doc._type), t, target.deref)
      return ref(target.draft ? t('{title} (draft)', {title}) : title)
    }
    if (target.state === 'loading') return ref(t('Loading…'), {muted: true, waiting: true})
    // Barkpark answers the same for a document that is not there and for one it hides.
    if (target.state === 'missing') return ref(t('Not found, or you do not have access'), {muted: true})
    return ref(target.state === 'refused' ? t('You do not have access') : t('Could not load the document'), {muted: true})
  }
  if (isRecord(value)) return rows(value, field, c)
  if (field?.type === 'codelist' && field.codelistId && typeof value === 'string') {
    const codes = c.codes(field.codelistId)
    if (codes.state === 'loading') return text(t('Loading…'), {id: value, muted: true, waiting: true})
    const path = codes.list && codePath(codes.list.values, value)
    return text(path ? `${value} — ${path.join(' › ')}` : codes.list ? t('{code} (not in the list)', {code: value}) : value)
  }
  return text((field && reviewText(field, value)) ?? String(value))
}

/** A code's labels, its ancestors' first, as the form's list shows it. */
function codePath(codes: Codelist['values'], value: string): string[] | undefined {
  for (const code of codes) {
    if (code.value === value) return [code.label]
    const below = codePath(code.children, value)
    if (below) return [code.label, ...below]
  }
  return undefined
}

/** An object's fields, each by its title. Barkpark's own keys (_key, _type) are not content. */
function rows(value: Rec, field: Field | undefined, c: WordsContext): Words {
  const {t} = c
  const names: Record<string, string> =
    field?.type === 'geopoint' || value._type === 'geopoint'
      ? {lat: t('Latitude'), lng: t('Longitude'), alt: t('Altitude')}
      : {alt: t('Alternative text'), caption: t('Caption'), hotspot: t('Hotspot'), crop: t('Crop')}
  const keys = Object.keys(value).filter((k) => !k.startsWith('_'))
  // Nothing in it but its type and key: say so, and what it is.
  if (!keys.length) return {kind: 'text', stored: value, shown: [], text: t('(empty object)'), id: typeof value._type === 'string' ? value._type : undefined}
  return {
    kind: 'rows',
    stored: value,
    shown: keys,
    rows: keys.map((key) => {
      const of = field?.fields?.find((f) => f.name === key)
      return {key, name: of?.title ?? names[key] ?? key, words: wordsOf(value[key], of, c)}
    }),
  }
}

/** The words as they are read, structure and all. */
export function plain(w: Words): string {
  if (w.kind === 'text') return w.id ? `${w.text} · ${w.id}` : w.text
  if (w.kind === 'list') return w.items.map((i) => `${i.head ? `${i.head} ` : ''}${plain(i.words)}`).join('\n')
  if (w.kind === 'rows') return w.rows.map((r) => `${r.name} ${plain(r.words)}`).join('\n')
  return `${w.name ? `${w.name} · ` : ''}${w.id}${w.rest ? `\n${plain(w.rest)}` : ''}`
}

/** Still being read, itself or anything in it. */
export function waiting(w: Words): boolean {
  if (w.kind === 'text') return !!w.waiting
  if (w.kind === 'list') return w.items.some((i) => waiting(i.words))
  if (w.kind === 'rows') return w.rows.some((r) => waiting(r.words))
  return w.waiting || (!!w.rest && waiting(w.rest))
}

// ── what the words leave out ────────────────────────────────────────────────

/** A stored difference no word shows: where it is, and both values as they are stored. */
export type Also = {name: string; before: string; after: string}

const signature = (v: unknown) => (v === ABSENT ? '' : stable(v))
/** How a text looks: blanks at its ends or doubled, invisible characters and split accents do not show. */
const looks = (s: string) => s.normalize('NFC').replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim()
/** What of a stored text does not show: those characters, and a time's seconds and zone. */
const unseen = (v: unknown, words: string) => {
  if (typeof v !== 'string') return ''
  if (v !== words) return /T\d\d:\d\d(.*)$/.exec(v)?.[1]?.replace(/^:00(\.0+)?(?=Z|[+-]|$)/, '') ?? ''
  return [...(v.match(/^\s+|\s+$|\p{Cf}| {2,}/gu) ?? []), ...(v === v.normalize('NFC') ? [] : ['split'])].map((x) => JSON.stringify(x)).join()
}
/** A stored value to read, and with every character that does not show spelled out. */
const say = (v: unknown, t: T): string => (v === ABSENT ? t('(not set)') : typeof v === 'string' ? v : isRecord(v) ? Object.entries(v).map(([k, x]) => `${k}: ${say(x, t)}`).join(', ') : stable(v))
const spelled = (v: unknown, t: T) =>
  v === ABSENT
    ? t('(not set)')
    : stable(v).replace(/[^\S ]|[\p{Cc}\p{Cf}\p{M}]| (?= |"$)/gu, (ch) => [...Array(ch.length).keys()].map((i) => `\\u${ch.charCodeAt(i).toString(16).padStart(4, '0')}`).join(''))
const also = (name: string, before: unknown, after: unknown, t: T): Also => {
  const [b, a] = [say(before, t), say(after, t)]
  return looks(b) === looks(a) ? {name, before: spelled(before, t), after: spelled(after, t)} : {name, before: b, after: a}
}

/**
 * Every stored difference between two versions that their words do not show. `name`: the field's title.
 * Two versions that read the same always have one.
 */
export function alsoChanged(b: Words, a: Words, name: string, t: T): Also[] {
  if (signature(b.stored) === signature(a.stored) || waiting(b) || waiting(a)) return []
  const out = b.kind === 'list' && a.kind === 'list' ? inList(b.items, a.items, name, t) : isRecord(b.stored) && isRecord(a.stored) && !isRaw(b) && !isRaw(a) ? inKeys(b, a, name, t) : inText(b, a, name, t)
  return out.length || looks(plain(b)) !== looks(plain(a)) ? out : [also(name, b.stored, a.stored, t)]
}

const isRaw = (w: Words) => w.kind === 'text' && !!w.raw

function inText(b: Words, a: Words, name: string, t: T): Also[] {
  const [before, after] = [b.stored, a.stored]
  if ([before, after].some((v) => v === null || v === ABSENT)) return []
  const sort = (v: unknown) => (Array.isArray(v) ? 'list' : typeof v)
  const inFull = {name, before: spelled(before, t), after: spelled(after, t)}
  if (sort(before) !== sort(after)) return [typeof before === 'object' || typeof after === 'object' ? also(name, before, after, t) : inFull]
  const words = (w: Words) => (w.kind === 'text' ? w.text : '')
  if (unseen(before, words(b)) === unseen(after, words(a))) return []
  return [before === words(b) || after === words(a) ? inFull : also(name, before, after, t)]
}

/** Two objects: the keys no row shows, then each row they share. */
function inKeys(b: Words, a: Words, name: string, t: T): Also[] {
  const at = (w: Words, k: string) => (Object.hasOwn(w.stored as Rec, k) ? (w.stored as Rec)[k] : ABSENT)
  // A key that only holds the id the words show has changed with it.
  const hidden = (w: Words, k: string) => {
    const id = ('id' in w && w.id) || ''
    return id ? [id, id.replace(/^asset-/, '')].reduce((s, x) => s.split(JSON.stringify(x)).join('id'), signature(at(w, k))) : signature(at(w, k))
  }
  const keys = [...new Set([...Object.keys(b.stored as Rec), ...Object.keys(a.stored as Rec)])]
  return [
    ...keys.filter((k) => !b.shown.includes(k) && !a.shown.includes(k) && hidden(b, k) !== hidden(a, k)).map((k) => also(`${name} · ${k}`, at(b, k), at(a, k), t)),
    ...rowsOf(b).flatMap((row) => {
      const other = rowsOf(a).find((r) => r.key === row.key)
      return other ? alsoChanged(row.words, other.words, `${name} · ${row.name}`, t) : []
    }),
  ]
}
const rowsOf = (w: Words) => (w.kind === 'rows' ? w.rows : w.kind === 'asset' && w.rest?.kind === 'rows' ? w.rest.rows : [])

/**
 * A list. Items are paired by `_key` when all have one, else those stored the same, else in order; a
 * pair is compared as a value is. Then, for the items that read the same, the words show how many there
 * are but not which: unless it is the same ones in the same order (or all are alike), it is said.
 */
function inList(before: {words: Words}[], after: {words: Words}[], name: string, t: T): Also[] {
  const b = before.map((i) => i.words)
  const a = after.map((i) => i.words)
  const key = (w: Words) => (isRecord(w.stored) && typeof w.stored._key === 'string' ? w.stored._key : undefined)
  const keyed = [b, a].every((side) => side.every(key) && new Set(side.map(key)).size === side.length)
  const pairs: [number, number][] = keyed ? b.flatMap((w, i) => (a.some((x) => key(x) === key(w)) ? [[i, a.findIndex((x) => key(x) === key(w))] as [number, number]] : [])) : sameInOrder(b.map((w) => signature(w.stored)), a.map((w) => signature(w.stored)))
  if (!keyed) {
    const left = [b, a].map((side, s) => side.map((_, i) => i).filter((i) => !pairs.some((p) => p[s] === i))) as [number[], number[]]
    left[0].slice(0, left[1].length).forEach((i, n) => pairs.push([i, left[1][n]!]))
  }
  const out = pairs.flatMap(([i, j]) => alsoChanged(b[i]!, a[j]!, name, t))
  const who = [b.map((w) => signature(w.stored)), a.map((w) => signature(w.stored))] as [string[], string[]]
  pairs.forEach(([i, j], n) => void (who[0][i] = who[1][j] = `pair ${n}`))
  const read = [b, a].map((side) => side.map((w) => looks(plain(w)))) as [string[], string[]]
  for (const words of new Set(read[0])) {
    const [was, is] = [0, 1].map((s) => who[s]!.filter((_, i) => read[s]![i] === words)) as [string[], string[]]
    if (!is.length || was.join('\n') === is.join('\n') || new Set([...b, ...a].filter((w) => looks(plain(w)) === words).map((w) => signature(w.stored))).size === 1) continue
    // Only what tells them apart: their own keys, when they have some.
    const part = (w: Words) => (isRecord(w.stored) && !(w.kind === 'text' && w.raw) ? Object.fromEntries(Object.entries(w.stored).filter(([k]) => !w.shown.includes(k))) : w.stored)
    const all = (side: Words[]) => side.filter((w) => looks(plain(w)) === words)
    const said = (of: (w: Words) => string) => ({name, before: all(b).map(of).join(' | '), after: all(a).map(of).join(' | ')})
    const differ = (x: Also) => looks(x.before) !== looks(x.after)
    const short = said((w) => say(part(w), t))
    out.push(differ(short) ? short : said((w) => spelled(w.stored, t)))
  }
  return out
}

/** The longest run of equal values in both, in order, as index pairs. A very long list is paired by place. */
function sameInOrder(b: string[], a: string[]): [number, number][] {
  if (b.length * a.length > 1_000_000) return b.flatMap((x, i) => (a[i] === x ? [[i, i] as [number, number]] : []))
  const n = Array.from({length: b.length + 1}, () => new Uint32Array(a.length + 1))
  for (let i = b.length - 1; i >= 0; i--) for (let j = a.length - 1; j >= 0; j--) n[i]![j] = b[i] === a[j] ? n[i + 1]![j + 1]! + 1 : Math.max(n[i + 1]![j]!, n[i]![j + 1]!)
  const out: [number, number][] = []
  for (let i = 0, j = 0; i < b.length && j < a.length; )
    if (b[i] === a[j]) out.push([i++, j++])
    else if (n[i + 1]![j]! >= n[i]![j + 1]!) i++
    else j++
  return out
}
