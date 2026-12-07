import {textDiff, type Segment} from './changes.ts'
import {isTable, type TableRow} from './pt-table.ts'
import {imageRef} from './image.ts'

// Review changes for a Portable Text field: what changed block by block, by key, as words.
// A text block's words (added, removed or changed in place) split where their decorators
// change, its style and list, and what changed in its formatting and annotations (a link and
// its address), as Sanity's Portable Text diff; a table cell by cell, each
// named by its row and column; any other block (a callout, a code block, an image) by its
// type, the fields that changed in it and, for an image, the asset before and after, as
// Sanity's object diff. Pure: the page draws it (components/PtChanges.tsx).

type Obj = Record<string, unknown>
/** A changed field of an object block: its name, then before → after. */
export type PtField = {name: string; before: unknown; after: unknown}
/** A run of a text block's words with the decorators they carry (strong, em …); none: left out. */
export type PtSegment = Segment & {marks?: string[]}
/** An annotation (a link) added, removed or changed in a text block: the words it covers, a link's address before and after. */
export type PtAnnotation = {key: string; type: string; change: 'added' | 'removed' | 'changed'; text: string; href?: {before?: string; after?: string}}
export type PtPart = {row: number; column?: number; change: 'added' | 'removed' | 'changed'; segments: Segment[]}
export type PtChange =
  | {
      kind: 'text'
      key: string
      change: 'added' | 'removed' | 'changed'
      segments: PtSegment[]
      // Left out when plain: a normal paragraph, no list, its formatting and annotations as they were.
      style?: string
      listItem?: string
      styleChange?: {before: string; after: string}
      listChange?: {before?: string; after?: string}
      formatting?: true
      annotations?: PtAnnotation[]
    }
  | {kind: 'table'; key: string; change: 'added' | 'removed' | 'changed'; parts: PtPart[]}
  | {kind: 'object'; key: string; change: 'added' | 'removed' | 'changed'; type: string; fields: PtField[]; image?: {before?: string; after?: string}}

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const isText = (b: unknown): boolean => isObj(b) && b._type === 'block' && Array.isArray(b.children)
const text = (b: unknown) => (isText(b) ? ((b as Obj).children as unknown[]).map((c) => (isObj(c) && typeof c.text === 'string' ? c.text : '')).join('') : '')
const cellText = (c: Obj | undefined) => (Array.isArray(c?.value) ? c.value.map(text).join(' ') : '')
const rowText = (r: TableRow) => r.cells.map(cellText).join(' | ')
const all = (kind: 'added' | 'removed', t: string): Segment[] => (t ? [{kind, text: t}] : [])
// What an object block's fields leave out: its keys, and an image's asset (shown as thumbnails).
const NOT_FIELDS = new Set(['_key', '_type', 'asset', 'assetId', 'url'])

/** An object block's fields that changed, by name; an added or removed block lists none. */
function objectFields(a: Obj | undefined, b: Obj | undefined): PtField[] {
  if (!a || !b) return []
  const names = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !NOT_FIELDS.has(k)).sort()
  return names.flatMap((name) => (same(a[name], b[name]) ? [] : [{name, before: a[name], after: b[name]}]))
}
const byKey = <T extends Obj>(list: T[]) => new Map(list.filter((x) => typeof x?._key === 'string').map((x) => [x._key as string, x]))

const spans = (b: Obj | undefined): Obj[] => (b && isText(b) ? (b.children as unknown[]).filter(isObj) : [])
const defs = (b: Obj | undefined): Obj[] => (Array.isArray(b?.markDefs) ? b.markDefs.filter(isObj) : [])
const styleOf = (b: Obj | undefined) => (typeof b?.style === 'string' ? b.style : 'normal')
const listOf = (b: Obj | undefined) => (typeof b?.listItem === 'string' ? b.listItem : undefined)
const href = (d: Obj | undefined) => (typeof d?.href === 'string' ? d.href : undefined)

/** Each character's decorators (a span's marks that name no markDef), sorted and joined, one entry a character. */
function charMarks(b: Obj | undefined): string[] {
  const keys = new Set(defs(b).map((d) => d._key))
  return spans(b).flatMap((s) => {
    const marks = (Array.isArray(s.marks) ? s.marks : []).filter((m): m is string => typeof m === 'string' && !keys.has(m)).sort().join(' ')
    return Array.from({length: typeof s.text === 'string' ? s.text.length : 0}, () => marks)
  })
}

/** The word diff split where decorators change (kept and added words as they are now, removed as they were), and whether kept words changed decorators. */
function marked(segments: Segment[], a: Obj | undefined, b: Obj | undefined): {segments: PtSegment[]; formatting: boolean} {
  const [was, now] = [charMarks(a), charMarks(b)]
  const out: PtSegment[] = []
  let i = 0
  let j = 0
  let formatting = false
  for (const s of segments) {
    const from = s.kind === 'removed' ? was : now
    const at = s.kind === 'removed' ? i : j
    if (s.kind === 'same') for (let k = 0; k < s.text.length; k++) formatting ||= was[i + k] !== now[j + k]
    for (let start = 0, k = 1; k <= s.text.length; k++) {
      if (k < s.text.length && from[at + k] === from[at + start]) continue
      const m = from[at + start] ?? ''
      out.push({kind: s.kind, text: s.text.slice(start, k), ...(m ? {marks: m.split(' ')} : {})})
      start = k
    }
    if (s.kind !== 'added') i += s.text.length
    if (s.kind !== 'removed') j += s.text.length
  }
  return {segments: out, formatting}
}

/** A text block's annotations added, removed or changed, by markDef key: now's order, removed last. */
function annotations(a: Obj, b: Obj): PtAnnotation[] {
  const [was, now] = [byKey(defs(a)), byKey(defs(b))]
  const words = (block: Obj, key: string) => spans(block).flatMap((s) => (Array.isArray(s.marks) && s.marks.includes(key) && typeof s.text === 'string' ? [s.text] : [])).join('')
  const one = (key: string, change: PtAnnotation['change'], d?: Obj, e?: Obj): PtAnnotation => {
    const [before, after] = [href(d), href(e)]
    return {key, type: String((e ?? d)!._type ?? ''), change, text: words(e ? b : a, key), ...(before || after ? {href: {before, after}} : {})}
  }
  return [
    ...[...now].flatMap(([key, e]) => (!was.has(key) ? [one(key, 'added', undefined, e)] : same(was.get(key), e) ? [] : [one(key, 'changed', was.get(key), e)])),
    ...[...was].flatMap(([key, d]) => (now.has(key) ? [] : [one(key, 'removed', d)])),
  ]
}

/** A text block's change: its words with their decorators, and (changed in place) its style, list, formatting and annotations. */
function textChange(key: string, change: PtChange['change'], a: Obj | undefined, b: Obj | undefined): PtChange {
  const block = (b ?? a)!
  const words = a && b ? textDiff(text(a), text(b)) : all(change === 'added' ? 'added' : 'removed', text(block))
  const {segments, formatting} = marked(words, a, b)
  const notes = a && b ? annotations(a, b) : []
  return {
    kind: 'text',
    key,
    change,
    segments,
    ...(styleOf(block) !== 'normal' ? {style: styleOf(block)} : {}),
    ...(listOf(block) ? {listItem: listOf(block)} : {}),
    ...(a && b && styleOf(a) !== styleOf(b) ? {styleChange: {before: styleOf(a), after: styleOf(b)}} : {}),
    ...(a && b && listOf(a) !== listOf(b) ? {listChange: {before: listOf(a), after: listOf(b)}} : {}),
    ...(formatting ? {formatting: true as const} : {}),
    ...(notes.length ? {annotations: notes} : {}),
  }
}

/** A value that is Portable Text: a list with a text block or a table in it. */
export const isPortableText = (v: unknown): v is Obj[] => Array.isArray(v) && v.every(isObj) && v.some((b) => isText(b) || isTable(b))

/** A table's rows and cells that changed, rows and columns counted from 1 (a removed one by where it was). */
function tableParts(before: unknown, after: unknown): PtPart[] {
  const was = isTable(before) ? before.rows : []
  const now = isTable(after) ? after.rows : []
  const old = byKey(was)
  const kept = byKey(now)
  const out: PtPart[] = []
  now.forEach((row, i) => {
    const prev = old.get(row._key ?? '')
    if (!prev) return void out.push({row: i + 1, change: 'added', segments: all('added', rowText(row))})
    const cells = byKey(prev.cells)
    const stay = byKey(row.cells)
    row.cells.forEach((cell, j) => {
      const c = cells.get(cell._key ?? '')
      if (!c) out.push({row: i + 1, column: j + 1, change: 'added', segments: all('added', cellText(cell))})
      else if (cellText(c) !== cellText(cell)) out.push({row: i + 1, column: j + 1, change: 'changed', segments: textDiff(cellText(c), cellText(cell))})
    })
    prev.cells.forEach((cell, j) => stay.has(cell._key ?? '') || out.push({row: i + 1, column: j + 1, change: 'removed', segments: all('removed', cellText(cell))}))
  })
  was.forEach((row, i) => kept.has(row._key ?? '') || out.push({row: i + 1, change: 'removed', segments: all('removed', rowText(row))}))
  return out
}

/** What changed from `before` to `after` (a Portable Text field's two values), in the order it reads now, removed blocks last. */
export function ptChanges(before: unknown, after: unknown): PtChange[] {
  const was = Array.isArray(before) ? before.filter(isObj) : []
  const now = Array.isArray(after) ? after.filter(isObj) : []
  const old = byKey(was)
  const kept = byKey(now)
  const one = (key: string, a: Obj | undefined, b: Obj | undefined): PtChange | null => {
    const change = !a ? 'added' : !b ? 'removed' : 'changed'
    const block = (b ?? a)!
    if (isTable(block)) return {kind: 'table', key, change, parts: tableParts(a, b)}
    if (isText(block)) return textChange(key, change, a, b)
    const [was, now] = [imageRef(a), imageRef(b)]
    return {kind: 'object', key, change, type: String(block._type ?? ''), fields: objectFields(a, b), ...(was !== now ? {image: {before: was, after: now}} : {})}
  }
  return [
    ...now.flatMap((b, i) => {
      const key = typeof b._key === 'string' ? b._key : `#${i}`
      const a = old.get(key)
      return a && same(a, b) ? [] : [one(key, a, b)!]
    }),
    ...was.flatMap((a, i) => (typeof a._key === 'string' && kept.has(a._key) ? [] : typeof a._key === 'string' ? [one(a._key, a, undefined)!] : [one(`-${i}`, a, undefined)!])),
  ]
}
