import type {Codelist} from './codelists'
import type {Doc, Field, Schema} from './data'
import {isReferenceMembers, memberChoices, memberFor, memberName, membersOf, mergedReference} from './array-members.ts'
import {previewTitle} from './doc-preview.ts'
import type {T} from './i18n'
import {imageRef} from './image.ts'
import {isPortableText} from './pt-diff.ts'
import {showSlot, stable, type Slot} from './publish-review.ts'
import {refId} from './refs.ts'
import {reviewReadsBack, reviewText} from './review-value.ts'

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

/**
 * `stored`: the value these words stand for. `shown`: the keys of it they show. `head`: its type, before
 * its words, in a list of several. `given`: its keys that say nothing new, since the content model or an
 * ordinary pick gives them. `ref`: a reference, `draft`: whose words say that its document is a draft.
 */
type Node = {stored: unknown; shown: string[]; head?: string; given?: string[]; ref?: boolean; draft?: boolean}
export type Words =
  /** `id`: shown after the text, small. `raw`: the text is the whole stored value. `rest`: a reference's other fields. */
  | (Node & {kind: 'text'; text: string; id?: string; muted?: boolean; waiting?: boolean; raw?: boolean; rest?: Words})
  | (Node & {kind: 'list'; items: Words[]})
  | (Node & {kind: 'rows'; rows: {key: string; name: string; words: Words}[]})
  | (Node & {kind: 'asset'; id: string; isFile: boolean; alt?: string; name: string | null; waiting: boolean; rest?: Words})

export type WordsContext = {
  t: T
  schemas: Pick<Schema, 'name' | 'title' | 'fields' | 'listPreview'>[]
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

/** The `_type`s the content model gives a value of this field. */
const givenTypes = (field: Field | undefined): unknown[] => (field ? [undefined, memberName(field), field.namedType, field.type, ...(field.type === 'reference' ? ['reference'] : [])] : [undefined, 'reference', 'image', 'file', 'slug', 'geopoint', 'sanity.imageCrop', 'sanity.imageHotspot'])

function wordsOf(value: unknown, field: Field | undefined, c: WordsContext): Words {
  const words = valueWords(value, field, c)
  if (isRecord(value) || words.ref) words.given = [...(isRecord(value) && givenTypes(field).includes(value._type) ? ['_type'] : []), ...(words.ref ? givenByPick(isRecord(value) ? value : {}, field, !!words.draft) : [])]
  return words
}

/** The strength a reference has after an ordinary pick (lib/refs.ts pickedRef): weak where the field says so, or until a draft is published. Also when that is no key at all. */
function givenByPick(value: Rec, field: Field | undefined, draft: boolean): string[] {
  const waits = draft && isRecord(value._strengthenOnPublish)
  const asField = (value._weak ?? false) === !!field?.weak
  return [...(asField || (waits && value._weak === true) ? ['_weak'] : []), ...(waits || (asField && !('_strengthenOnPublish' in value)) ? ['_strengthenOnPublish'] : [])]
}

/** An item's type as the form names it: its title, else its name; also one the list does not know. */
function headOf(item: unknown, members: Field[], c: WordsContext): string | undefined {
  const type = isRecord(item) && typeof item._type === 'string' ? item._type : undefined
  const of = memberFor(members, item)
  if (type && !(of && givenTypes(of).includes(type))) return type
  if (members.length < 2 || !of) return undefined
  const titles = memberChoices(members, c.schemas)
  const {title} = memberChoices([of], c.schemas)[0]!
  return titles.filter((x) => x.title === title).length > 1 ? `${title} (${memberName(of)})` : title
}

function valueWords(value: unknown, field: Field | undefined, c: WordsContext): Words {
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
        const words = wordsOf(item, choices, c)
        const head = refs ? undefined : headOf(item, members, c)
        if (!head) return words
        // Its type is said before it, not once more after "(empty object)".
        return {...words, head, shown: [...words.shown, '_type'], ...(words.kind === 'text' && !words.shown.length && isRecord(item) ? {id: undefined} : {})}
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
    const {_ref, ...others} = isRecord(value) ? value : ({} as Rec)
    const rest = Object.keys(others).some((k) => !k.startsWith('_')) ? rows(others, field, c) : undefined
    const ref = (words: string, more = {}) => text(words, {id, ref: true, shown: ['_ref', ...(rest?.shown ?? [])], rest, ...more})
    if (target.state === 'found') {
      const title = previewTitle(target.doc, c.schemas.find((s) => s.name === target.doc._type), t, target.deref)
      return target.draft ? ref(t('{title} (draft)', {title}), {draft: true}) : ref(title)
    }
    if (target.state === 'loading') return ref(t('Loading…'), {muted: true, waiting: true})
    // Barkpark answers the same for a document that is not there and for one it hides.
    if (target.state === 'missing') return ref(t('Not found, or you do not have access'), {muted: true})
    return ref(target.state === 'refused' ? t('You do not have access') : t('Could not load the document'), {muted: true})
  }
  if (isRecord(value) && typeof value.current === 'string' && (field?.type === 'slug' || value._type === 'slug') && Object.keys(value).every((k) => k === 'current' || k.startsWith('_'))) return text(value.current, {shown: ['current']})
  if (isRecord(value)) return rows(value, field, c)
  if (field?.type === 'codelist' && field.codelistId && typeof value === 'string') {
    const codes = c.codes(field.codelistId)
    if (codes.state === 'loading') return text(t('Loading…'), {id: value, muted: true, waiting: true})
    const path = codes.list && codePath(codes.list.values, value)
    return text(path ? `${value} — ${path.join(' › ')}` : codes.list ? t('{code} (not in the list)', {code: value}) : value)
  }
  const words = field && reviewText(field, value)
  if (words === undefined) return text(String(value))
  // What the words leave out (a year, seconds, which of two options) is shown beside them, as stored.
  return text(words, reviewReadsBack(field!, value, words) ? {} : {id: String(value)})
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

const CROP = ['top', 'bottom', 'left', 'right']
const HOTSPOT = ['x', 'y', 'width', 'height']
const percent = (v: number): Words => {
  const n = Number((v * 100).toFixed(2))
  return {kind: 'text', stored: v, shown: [], text: `${n} %`, id: n / 100 === v ? undefined : String(v)}
}
/** An image's crop or hotspot: parts of the picture, and nothing else. */
const partOf = (key: string, value: unknown): Field | undefined => {
  const names = key === 'crop' ? CROP : key === 'hotspot' ? HOTSPOT : []
  const own = isRecord(value) ? Object.entries(value).filter(([k]) => !k.startsWith('_')) : []
  return own.length && own.every(([k, v]) => names.includes(k) && typeof v === 'number') ? {name: `sanity.image${key === 'crop' ? 'Crop' : 'Hotspot'}`, title: '', type: key} : undefined
}

/** An object's fields, each by its title. Barkpark's own keys (_key, _type) are not content. */
function rows(value: Rec, field: Field | undefined, c: WordsContext): Words {
  const {t} = c
  const part = field?.name.startsWith('sanity.image') ? field.type : undefined
  const names: Record<string, string> =
    field?.type === 'geopoint' || value._type === 'geopoint'
      ? {lat: t('Latitude'), lng: t('Longitude'), alt: t('Altitude')}
      : part === 'crop'
        ? {top: t('Top'), bottom: t('Bottom'), left: t('Left'), right: t('Right')}
        : part === 'hotspot'
          ? {x: t('From the left'), y: t('From the top'), width: t('Width'), height: t('Height')}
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
      const name = of?.title ?? names[key] ?? key
      return {key, name: (field?.fields ?? []).filter((f) => f.title === name).length > 1 ? `${name} (${key})` : name, words: part ? percent(value[key] as number) : wordsOf(value[key], of ?? partOf(key, value[key]), c)}
    }),
  }
}

/** The words as they are read, structure and all. */
export const plain = (w: Words): string => (w.head ? `${w.head} ` : '') + plainWords(w)
function plainWords(w: Words): string {
  if (w.kind === 'text') return `${w.id ? `${w.text} · ${w.id}` : w.text}${w.rest ? `\n${plain(w.rest)}` : ''}`
  if (w.kind === 'list') return w.items.map(plain).join('\n')
  if (w.kind === 'rows') return w.rows.map((r) => `${r.name} ${plain(r.words)}`).join('\n')
  return `${w.name ? `${w.name} · ` : ''}${w.id}${w.rest ? `\n${plain(w.rest)}` : ''}`
}

/** Still being read, itself or anything in it. */
export function waiting(w: Words): boolean {
  if (w.kind === 'text') return !!w.waiting || (!!w.rest && waiting(w.rest))
  if (w.kind === 'list') return w.items.some(waiting)
  if (w.kind === 'rows') return w.rows.some((r) => waiting(r.words))
  return w.waiting || (!!w.rest && waiting(w.rest))
}

// ── what the words leave out ────────────────────────────────────────────────

/** A stored difference no word shows: where it is, and both values as they are stored. */
export type Also = {name: string; before: string; after: string}

export const signature = (v: unknown) => (v === ABSENT ? '' : stable(v))
/** How a text looks: blanks at its ends or doubled, invisible characters and split accents do not show. */
export const looks = (s: string) => s.normalize('NFC').replace(/[\p{Cf}\p{DI}\u2800]|(?!\s)\p{Cc}/gu, '').replace(/\s+/g, ' ').trim()

/** One character or run of a text: as stored (`raw`), as said (`said`), and whether a reader cannot see it. */
type Piece = {raw: string; said: string; unseen: boolean}
// An emoji with the parts that shape it, or the flag of England, Scotland or Wales; then what does not show: a letter in two parts, line breaks at the
// ends, blanks at the ends or doubled, other blanks, invisible characters.
const PIECES = /((?:\p{Extended_Pictographic}|[0-9#*])(?:\p{Emoji_Modifier}|[\uFE0E\uFE0F\u20E3]|\u200D\p{Extended_Pictographic})+|\u{1F3F4}\u{E0067}\u{E0062}(?:\u{E0065}\u{E006E}\u{E0067}|\u{E0073}\u{E0063}\u{E0074}|\u{E0077}\u{E006C}\u{E0073})\u{E007F})|(\P{M}\p{M}+)|(^\n+|\n+$)|(^ +| +$| {2,})|([^\S \n])|((?:[\p{Cf}\p{DI}\u2800]|(?!\s)\p{Cc})+)|[^]/gu

/** The numbers of its characters: U+200B. */
const numbers = (s: string) => [...s].map((c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`).join(' ')

/** `ends`: blanks at the ends count. `emoji`: an emoji's own invisible parts count too. `codes`: with each character's number, where the words alone are the same. */
function pieces(s: string, t: T, {ends = true, emoji = false, codes = false} = {}): Piece[] {
  const extra = (n: number) => `[${n === 1 ? t('an extra space') : t('{n} extra spaces', {n})}]`
  return [...s.matchAll(PIECES)].map((m) => {
    const raw = m[0]
    const seen = {raw, said: raw, unseen: false}
    const at = (said: string) => ({raw, said: codes ? said.replace(']', `, ${numbers(raw)}]`) : said, unseen: true})
    const first = m.index === 0
    const last = m.index + raw.length === s.length
    if (m[1] !== undefined) return emoji && looks(raw) !== raw ? at(`${looks(raw)}[${t('an invisible character')}]`) : seen
    if (m[2] !== undefined) return raw === raw.normalize('NFC') ? seen : at(`${raw.normalize('NFC')}[${t('a letter stored in two parts')}]`)
    if (m[3] !== undefined) return ends ? at(`[${raw.length === 1 ? t('a line break') : t('{n} line breaks', {n: raw.length})}]`) : seen
    if (m[4] !== undefined) {
      if (first || last) return ends ? at(first ? `${extra(raw.length)} ` : ` ${extra(raw.length)}`) : raw.length > 1 ? at(` ${extra(raw.length - 1)} `) : seen
      return at(` ${extra(raw.length - 1)} `)
    }
    if (m[5] !== undefined) return at(raw === '\r' ? `[${t('a line break')}]` : raw === '\t' ? ` [${t('a tab')}] ` : /[\u00a0\u202f]/.test(raw) ? ` [${t('a non-breaking space')}] ` : ` [${t('an unusual space')}] `)
    if (m[6] !== undefined) return at(`[${[...raw].length === 1 ? t('an invisible character') : t('{n} invisible characters', {n: [...raw].length})}]`)
    return seen
  })
}
/** The text of a value: itself, or every text in rich text, one a line. */
const textIn = (v: unknown): string => (typeof v === 'string' ? v : v && typeof v === 'object' ? Object.values(v).map(textIn).filter(Boolean).join('\n') : '')
const LONG = 120

/** Only what changed in a text, with the words around it, and what does not show said in words. `numbered`: every changed character with its number. */
function changedPiece(before: Piece[], after: Piece[], numbered = false): [string, string] {
  let start = 0
  while (start < before.length && start < after.length && before[start]!.raw === after[start]!.raw) start++
  let end = 0
  while (end < before.length - start && end < after.length - start && before.at(-1 - end)!.raw === after.at(-1 - end)!.raw) end++
  const blank = (p: Piece | undefined) => !!p && /^\s+$/.test(p.raw)
  // Out to the ends of the words around it.
  const from = (i: number, side: Piece[]) => {
    while (i > 0 && blank(side[i - 1])) i--
    while (i > 0 && !blank(side[i - 1])) i--
    return i
  }
  const to = (i: number, side: Piece[]) => {
    while (i < side.length && blank(side[i])) i++
    while (i < side.length && !blank(side[i])) i++
    return i
  }
  const cut = (side: Piece[]) => {
    const parts: [number, number][] = side.length - end - start <= LONG ? [[from(start, side), to(side.length - end, side)]] : []
    // A long change: only around what does not show.
    if (!parts.length) for (let i = start; i < side.length - end; i++) if (side[i]!.unseen) parts.push([Math.max(from(i, side), parts.at(-1)?.[1] ?? 0), to(i + 1, side)])
    if (!parts.length) parts.push([from(start, side), to(start + LONG / 2, side)])
    const said = parts.map(([i, j]) => side.slice(i, j).map((p, n) => (numbered && !p.unseen && i + n >= start && i + n < side.length - end ? `${p.raw}[${numbers(p.raw)}]` : p.said)).join('')).join(' … ').replace(/ {2,}/g, ' ').trim()
    return `${parts[0]![0] > 0 ? '…' : ''}${said}${parts.at(-1)![1] < side.length ? '…' : ''}`
  }
  return [cut(before), cut(after)]
}
/** Two texts that differ, by the piece that changed: in words, else with the numbers of what does not show, else of every character that changed. */
function twoTexts(before: string, after: string, t: T, o: {ends?: boolean; emoji?: boolean} = {}): [string, string] | undefined {
  for (const [codes, numbered] of [[false, false], [true, false], [true, true]] as const) {
    const said = changedPiece(pieces(before, t, {...o, codes}), pieces(after, t, {...o, codes}), numbered)
    if (looks(said[0]) !== looks(said[1])) return said
  }
  return undefined
}
const unseen = (all: Piece[]) => all.filter((p) => p.unseen).map((p) => p.raw).join('|')

/** A key no form shows, in words where it has some. */
const keyName = (k: string, t: T) => (({_type: t('Type'), _ref: 'ID', _key: t('Key'), _weak: t('Weak reference'), _strengthenOnPublish: t('Becomes strong when that document is published')}) as Record<string, string>)[k] ?? k
/** A stored value to read. */
function say(v: unknown, t: T): string {
  if (v === ABSENT) return t('(not set)')
  if (typeof v === 'boolean') return v ? t('On') : t('Off')
  if (v === null || v === '' || (typeof v === 'object' && !Object.keys(v as object).length)) return showSlot({present: true, value: v}, t)
  if (Array.isArray(v)) return v.map((x) => say(x, t)).join(', ')
  // Nothing to see in it: what it holds, in words.
  if (typeof v === 'string' && !looks(v)) return pieces(v, t).map((p) => p.said).join('').trim()
  if (isRecord(v)) return Object.entries(v).map(([k, x]) => `${keyName(k, t)}: ${say(x, t)}`).join(', ')
  return String(v)
}
/** As it is stored, every character that does not show by its number: the last resort, never the same for two values. */
const inFull = (v: unknown, t: T) =>
  v === ABSENT
    ? t('(not set)')
    : stable(v).replace(/[^\S ]|[\p{Cc}\p{Cf}\p{DI}\p{M}\u2800]| (?= |"$)/gu, (ch) => [...Array(ch.length).keys()].map((i) => `\\u${ch.charCodeAt(i).toString(16).padStart(4, '0')}`).join(''))
const sortOf = (v: unknown) => (Array.isArray(v) ? 'list' : v === null || v === ABSENT ? 'none' : typeof v)
/** With what kind of value it is: 5 against "5". */
const ofKind = (v: unknown, t: T) => {
  const kind = ({string: t('text'), number: t('number'), boolean: t('yes/no'), list: t('list'), object: t('object')} as Record<string, string>)[sortOf(v)]
  return kind ? `${say(v, t)} (${kind})` : say(v, t)
}

/** One line for two stored values that differ: as read, and where that looks the same, what tells them apart. */
function also(name: string, before: unknown, after: unknown, t: T): Also {
  const [b, a] = [say(before, t), say(after, t)]
  if (looks(b) !== looks(a)) return {name, before: b, after: a}
  if (sortOf(before) !== sortOf(after)) return {name, before: ofKind(before, t), after: ofKind(after, t)}
  if (typeof before === 'string' && typeof after === 'string') {
    const said = twoTexts(before, after, t, {emoji: true})
    if (said) return {name, before: said[0], after: said[1]}
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    const i = before.findIndex((x, n) => signature(x) !== signature(after[n]))
    if (i >= 0 && i < after.length) return also(name, before[i], after[i], t)
  }
  if (isRecord(before) && isRecord(after)) {
    const k = Object.keys(before).find((x) => Object.hasOwn(after, x) && signature(before[x]) !== signature(after[x]))
    if (k) return also(`${name} · ${keyName(k, t)}`, before[k], after[k], t)
  }
  return {name, before: inFull(before, t), after: inFull(after, t)}
}

/** A key no row shows. What a pick waits for says only that it waits, unless that is what changed. */
function keyLine(name: string, k: string, before: unknown, after: unknown, t: T): Also {
  const value = (v: unknown) => (k === '_strengthenOnPublish' && isRecord(v) && [before, after].includes(ABSENT) ? true : v)
  return also(`${name} · ${keyName(k, t)}`, value(before), value(after), t)
}

/**
 * Every stored difference between two versions that their words do not show. `name`: the field's title.
 * Two versions that read the same always have one.
 */
export function alsoChanged(b: Words, a: Words, name: string, t: T): Also[] {
  if (signature(b.stored) === signature(a.stored) || waiting(b) || waiting(a)) return []
  const objects = [b, a].every((w) => w.ref || (isRecord(w.stored) && !isRaw(w)))
  const out =
    a.stored === ABSENT ? []
    : b.stored === ABSENT || isEmpty(b.stored) ? added(a, name, t, b.stored)
    : b.kind === 'list' && a.kind === 'list' ? inList(b.items, a.items, name, t)
    : objects ? inKeys(b, a, name, t)
    : inText(b, a, name, t)
  return out.length ? out : sameLook(b, a, name, t)
}
function sameLook(b: Words, a: Words, name: string, t: T): Also[] {
  if (looks(plain(b)) !== looks(plain(a))) return []
  if (b.ref && a.ref && sortOf(b.stored) !== sortOf(a.stored)) return [b, a].map((w) => (isRecord(w.stored) ? t('stored as a reference') : t('stored as the id alone'))).reduce<Also[]>((_, x, i, [before]) => (i ? [{name, before: before!, after: x}] : []), [])
  const keys = [b, a].every((w) => isRecord(w.stored) && !isRaw(w)) ? changedKeys(b, a) : []
  return keys.length ? keys.map((k) => keyLine(name, k, at(b, k), at(a, k), t)) : [also(name, b.stored, a.stored, t)]
}

export const isRaw = (w: Words) => w.kind === 'text' && !!w.raw
/** What a version holds under a key; a reference stored as its id alone holds only that. */
const at = (w: Words, k: string): unknown => (isRecord(w.stored) ? (Object.hasOwn(w.stored, k) ? w.stored[k] : ABSENT) : k === '_ref' ? w.stored : ABSENT)
const keysOf = (w: Words) => (isRecord(w.stored) ? Object.keys(w.stored) : ['_ref'])
/** The keys that differ in storage. */
const changedKeys = (b: Words, a: Words) => [...new Set([...keysOf(b), ...keysOf(a)])].filter((k) => signature(at(b, k)) !== signature(at(a, k)))

/** Something new: what it holds that its words do not show. Not its `_key`, nor what the content model or a pick gives it. */
function added(w: Words, name: string, t: T, was: unknown = ABSENT): Also[] {
  if (waiting(w)) return []
  if (w.kind === 'list') return merged(w.items.flatMap((i) => added(i, name, t)))
  if (isRecord(w.stored) && !isRaw(w)) {
    const id = ('id' in w && w.id) || ''
    const told = (k: string) => k === '_key' || !!w.given?.includes(k) || (w.kind === 'asset' && isAssetId(k, at(w, k), id))
    return [
      ...keysOf(w).filter((k) => !w.shown.includes(k) && !told(k)).map((k) => keyLine(name, k, ABSENT, at(w, k), t)),
      ...rowsOf(w).flatMap((row) => added(row.words, `${name} · ${row.name}`, t)),
    ]
  }
  const all = pieces(textIn(w.stored), t, {ends: !isRaw(w)})
  return unseen(all) ? [{name, before: say(was, t), after: changedPiece([], all)[1]}] : []
}

function inText(b: Words, a: Words, name: string, t: T): Also[] {
  const [before, after] = [b.stored, a.stored]
  if (after === null) return []
  if (sortOf(before) !== sortOf(after)) return [{name, before: ofKind(before, t), after: ofKind(after, t)}]
  // Rich text ends its runs with blanks of its own.
  const ends = ![b, a].some((w) => isRaw(w) && !isEmpty(w.stored))
  const [x, y] = [textIn(before), textIn(after)]
  if (unseen(pieces(x, t, {ends})) === unseen(pieces(y, t, {ends}))) return []
  const said = twoTexts(x, y, t, {ends}) ?? [inFull(before, t), inFull(after, t)]
  return [{name, before: said[0], after: isEmpty(after) ? say(after, t) : said[1]}]
}

/** The keys of an asset that only hold the id its words show. */
const isAssetId = (k: string, v: unknown, id: string) =>
  (k === 'assetId' && `asset-${String(v)}` === id) || (k === 'asset' && isRecord(v) && v._ref === id && Object.keys(v).every((x) => x === '_ref' || (x === '_type' && v._type === 'reference')))

/** Two objects: the keys no row shows, then each row they share. */
function inKeys(b: Words, a: Words, name: string, t: T): Also[] {
  const id = (w: Words) => ('id' in w && w.id) || ''
  // Both only hold the id the words show, and it changed with it.
  const told = (k: string) => b.kind === 'asset' && a.kind === 'asset' && isAssetId(k, at(b, k), id(b)) && isAssetId(k, at(a, k), id(a))
  // A row is told as gone or new; a type only where both sides say it, and not the same.
  const shown = (k: string) => (k === '_type' ? b.shown.includes(k) && a.shown.includes(k) && b.head !== a.head : b.shown.includes(k) || a.shown.includes(k))
  // What an ordinary edit stores of its own: an item's key, and what the content model or a pick gives.
  const given = (k: string) => k === '_key' || ((k !== '_type' || at(b, k) === ABSENT || at(a, k) === ABSENT) && [b, a].every((w) => (at(w, k) === ABSENT && !(w === a && a.ref && k !== '_type')) || w.given?.includes(k)))
  return [
    ...changedKeys(b, a).filter((k) => !shown(k) && !told(k) && !given(k)).map((k) => keyLine(name, k, at(b, k), at(a, k), t)),
    ...rowsOf(b).flatMap((row) => {
      const other = rowsOf(a).find((r) => r.key === row.key)
      return other ? alsoChanged(row.words, other.words, `${name} · ${row.name}`, t) : []
    }),
    ...rowsOf(a).filter((row) => !rowsOf(b).some((r) => r.key === row.key)).flatMap((row) => added(row.words, `${name} · ${row.name}`, t)),
  ]
}
export const rowsOf = (w: Words) => (w.kind === 'rows' ? w.rows : (w.kind === 'asset' || w.kind === 'text') && w.rest?.kind === 'rows' ? w.rest.rows : [])

/** One line for each place: many items that changed the same way are told together. */
function merged(all: Also[]): Also[] {
  const by = new Map<string, Also[]>()
  for (const x of all) by.set(x.name, [...(by.get(x.name) ?? []), x])
  const alike = (same: Also[]) => same.every((x) => x.before === same[0]!.before && x.after === same[0]!.after)
  return [...by].map(([name, same]) =>
    same.length > 1 && alike(same)
      ? {...same[0]!, after: `${same[0]!.after} (×${same.length})`}
      : {name, before: same.map((x) => x.before).join(' | '), after: same.map((x) => x.after).join(' | ')},
  )
}

const keyOf = (w: Words) => (isRecord(w.stored) && typeof w.stored._key === 'string' ? w.stored._key : undefined)
/** Whether every item of a list has a key of its own: then it is known which item is which. */
export const keyed = (side: Words[]) => side.every(keyOf) && new Set(side.map(keyOf)).size === side.length

/** Which item before is which after, as index pairs: by key, else those stored the same (in order first, then anywhere), else in order. */
export function pairsOf(b: Words[], a: Words[]): [number, number][] {
  if (keyed(b) && keyed(a)) {
    const at = new Map(a.map((w, j) => [keyOf(w), j]))
    return b.flatMap((w, i) => (at.has(keyOf(w)) ? [[i, at.get(keyOf(w))!] as [number, number]] : []))
  }
  const pairs = samePairs(b, a)
  const [usedB, usedA] = [new Set(pairs.map((p) => p[0])), new Set(pairs.map((p) => p[1]))]
  const left = a.map((_, j) => j).filter((j) => !usedA.has(j))
  b.map((_, i) => i).filter((i) => !usedB.has(i)).slice(0, left.length).forEach((i, n) => void pairs.push([i, left[n]!]))
  return pairs
}

/** The items stored the same in both, as index pairs: in order first, then anywhere. */
export function samePairs(b: Words[], a: Words[]): [number, number][] {
  const [was, is] = [b, a].map((side) => side.map((w) => signature(w.stored))) as [string[], string[]]
  const pairs = sameInOrder(was, is)
  const [usedB, usedA] = [new Set(pairs.map((p) => p[0])), new Set(pairs.map((p) => p[1]))]
  const free = new Map<string, number[]>()
  is.forEach((x, j) => void (usedA.has(j) || free.set(x, [...(free.get(x) ?? []), j])))
  was.forEach((x, i) => {
    const j = usedB.has(i) ? undefined : free.get(x)?.shift()
    if (j !== undefined) pairs.push([i, j])
  })
  return pairs
}

/**
 * A list. Items are paired by `pairsOf`; a pair is compared as a value is. Then, for the items that read the same, the words show how many there
 * are but not which: unless it is the same ones in the same order (or all are alike), it is said.
 */
function inList(b: Words[], a: Words[], name: string, t: T): Also[] {
  const pairs = pairsOf(b, a)
  const out = merged([...pairs.flatMap(([i, j]) => alsoChanged(b[i]!, a[j]!, name, t)), ...a.flatMap((w, j) => (pairs.some((p) => p[1] === j) ? [] : added(w, name, t)))])
  const who = [b.map((w) => signature(w.stored)), a.map((w) => signature(w.stored))] as [string[], string[]]
  pairs.forEach(([i, j], n) => void (who[0][i] = who[1][j] = `pair ${n}`))
  const read = [b, a].map((side) => side.map((w) => looks(plain(w)))) as [string[], string[]]
  for (const words of new Set(read[0])) {
    const [was, is] = [0, 1].map((s) => who[s]!.filter((_, i) => read[s]![i] === words)) as [string[], string[]]
    const kept = (side: Words[]) => side.filter((w) => looks(plain(w)) === words).map((w) => signature(w.stored)).join('\n')
    // The same ones and more: the words show how many, and `added` what the new ones hold.
    if (!is.length || within(was, is) || kept(b) === kept(a) || new Set([...b, ...a].filter((w) => looks(plain(w)) === words).map((w) => signature(w.stored))).size === 1) continue
    const alike = (side: Words[]) => side.filter((w) => looks(plain(w)) === words)
    const both = [...alike(b), ...alike(a)]
    // Only what tells them apart: the keys that differ among them, when they have some.
    const apart = both.every((w) => isRecord(w.stored) && !isRaw(w)) ? [...new Set(both.flatMap(keysOf))].filter((k) => new Set(both.map((w) => signature(at(w, k)))).size > 1 && both.every((w) => !w.shown.includes(k))) : []
    const tell = (w: Words) => (apart.length ? apart.map((k) => `${keyName(k, t)}: ${say(at(w, k), t)}`).join(', ') : typeof w.stored === 'string' ? changedPiece([], pieces(w.stored, t, {emoji: true}))[1] : ofKind(w.stored, t))
    const line = {name, before: alike(b).map(tell).join(' | '), after: alike(a).map(tell).join(' | ')}
    const full = (side: Words[]) => alike(side).map((w) => inFull(w.stored, t)).join(' | ')
    out.push(looks(line.before) === looks(line.after) ? {name, before: full(b), after: full(a)} : line)
  }
  return out
}

/** `few` in `many`, in order. */
const within = (few: string[], many: string[]) => {
  let i = 0
  for (const x of many) if (i < few.length && few[i] === x) i++
  return i === few.length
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
