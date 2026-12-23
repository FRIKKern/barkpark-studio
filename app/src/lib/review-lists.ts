import {isRaw, keyed, looks, pairsOf, plain, rowsOf, signature, waiting, type Words} from './review-words.ts'

// A changed list in Publish's review, item by item: what is gone, new, changed or moved, and how many are
// the same. Two versions side by side made a list with one item gone look replaced from end to end.
// Pure: no server, no React. components/ReviewValue.tsx draws it, and lib/review-words.ts `alsoChanged`
// still tells what no word shows. Every item is in one entry or counted as the same. Where it is not
// known which item is which, there is no difference here, and the two versions stand side by side.

export type Entry =
  /** `place`: from 1, where another item reads the same. */
  | {kind: 'removed'; words: Words; place?: number}
  /** `place`: from 1; none for one that is added last. */
  | {kind: 'added'; words: Words; place?: number}
  /** `name`: empty where nothing names it in both versions. No `diff`: only something no word shows, which "Also changed" tells. */
  | {kind: 'changed'; name: string; place: number; diff?: Difference}
  | {kind: 'moved'; name: string; from: number; to: number}
/** A field that changed; one that is gone has only `before`, a new one only `after`. */
type FieldChange = {key: string; name: string; before?: Words; after?: Words; diff?: Difference}
export type Difference =
  | {kind: 'pair'; before: Words; after: Words}
  | {kind: 'fields'; fields: FieldChange[]}
  | {kind: 'list'; entries: Entry[]; same: number; reordered: boolean}

/** A field's change where it holds a changed list, itself or in one of its own fields; else nothing: the two versions are shown. */
export function listDifference(b: Words, a: Words): Difference | undefined {
  if (waiting(b) || waiting(a)) return undefined
  const diff = difference(b, a)
  return holdsList(diff) ? diff : undefined
}
const holdsList = (d: Difference): boolean => d.kind === 'list' || (d.kind === 'fields' && d.fields.some((f) => !!f.diff && holdsList(f.diff)))

const reads = (w: Words) => looks(plain(w))

function difference(b: Words, a: Words): Difference {
  if (b.kind === 'list' && a.kind === 'list') return inItems(b.items, a.items) ?? {kind: 'pair', before: b, after: a}
  if (b.kind !== 'rows' || a.kind !== 'rows' || b.head !== a.head) return {kind: 'pair', before: b, after: a}
  const [was, is] = [rowsOf(b), rowsOf(a)]
  const fields: FieldChange[] = [
    ...was.flatMap((row): FieldChange[] => {
      const now = is.find((r) => r.key === row.key)
      if (!now) return [{key: row.key, name: row.name, before: row.words}]
      return reads(row.words) === reads(now.words) ? [] : [{key: row.key, name: row.name, diff: difference(row.words, now.words)}]
    }),
    ...is.filter((row) => !was.some((r) => r.key === row.key)).map((row) => ({key: row.key, name: row.name, after: row.words})),
  ]
  return fields.length ? {kind: 'fields', fields} : {kind: 'pair', before: b, after: a}
}

/** Undefined: it cannot be trusted which item is which. */
function inItems(b: Words[], a: Words[]): Difference | undefined {
  const pairs = pairsOf(b, a)
  const alike = (i: number, j: number) => signature(b[i]!.stored) === signature(a[j]!.stored)
  const sure = keyed(b) && keyed(a) ? pairs.length : 2 * pairs.filter(([i, j]) => alike(i, j)).length
  if (sure < (keyed(b) && keyed(a) ? 1 : Math.max(b.length, a.length))) return undefined

  const inOrder = keptOrder(pairs)
  const twice = new Set([b, a].flatMap((side) => side.map(reads).filter((x, i, all) => all.indexOf(x) !== i)))
  const moved = pairs.filter((p) => !inOrder.has(p)).sort((x, y) => x[1] - y[1])
  // Which of two that read the same has moved cannot be known by reading, and a list turned around has not one that moved.
  const unclear = moved.some(([i, j]) => twice.has(reads(b[i]!)) || twice.has(reads(a[j]!))) || moved.length * 2 > pairs.length
  const pairedB = new Set(pairs.map((p) => p[0]))
  const pairedA = new Set(pairs.map((p) => p[1]))
  const lastKept = Math.max(-1, ...pairedA)
  const changed = pairs.filter(([i, j]) => !alike(i, j)).sort((x, y) => x[1] - y[1])
  const entries: Entry[] = [
    ...b.flatMap((words, i): Entry[] => (pairedB.has(i) ? [] : [{kind: 'removed', words, ...(b.some((w, n) => n !== i && reads(w) === reads(words)) && {place: i + 1})}])),
    ...a.flatMap((words, j): Entry[] => (pairedA.has(j) ? [] : [{kind: 'added', words, ...(j < lastKept && {place: j + 1})}])),
    ...changed.map(([i, j]): Entry => ({kind: 'changed', name: changedName(b[i]!, a[j]!), place: j + 1, ...(reads(b[i]!) !== reads(a[j]!) && {diff: difference(b[i]!, a[j]!)})})),
    ...(unclear ? [] : moved.map(([i, j]): Entry => ({kind: 'moved', name: nameOf(a[j]!), from: i + 1, to: j + 1}))),
  ]
  const same = pairs.length - changed.length - (unclear ? 0 : moved.filter(([i, j]) => alike(i, j)).length)
  return {kind: 'list', entries, same, reordered: unclear}
}

/** The largest number of pairs that stand in the same order in both: the others have moved. */
function keptOrder(pairs: [number, number][]): Set<[number, number]> {
  const sorted = [...pairs].sort((x, y) => x[0] - y[0])
  // ends[n]: the last pair of the best run of n + 1; before: the pair it follows.
  const ends: [number, number][] = []
  const before = new Map<[number, number], [number, number] | undefined>()
  for (const p of sorted) {
    let lo = 0
    for (let hi = ends.length; lo < hi; ) {
      const mid = (lo + hi) >> 1
      if (ends[mid]![1] < p[1]) lo = mid + 1
      else hi = mid
    }
    before.set(p, ends[lo - 1])
    ends[lo] = p
  }
  const kept = new Set<[number, number]>()
  for (let p = ends.at(-1); p; p = before.get(p)) kept.add(p)
  return kept
}

// ── an item by its first words ───────────────────────────────────────────────

// Two lines on a phone, with "Removed:" before it; a name stands in a sentence.
const SHORT = 80
const NAME = 60
const cut = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max).replace(/\s+\S*$/, '')}…`)
/** The words in rich text, without what it is stored as. */
const richText = (v: unknown): string[] =>
  Array.isArray(v) ? v.flatMap(richText) : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => (typeof x === 'string' ? (k === 'text' || k === 'value' ? [x] : []) : richText(x))) : []

/** The texts an item holds, in order. */
function texts(w: Words): string[] {
  if (w.kind === 'text') return isRaw(w) && w.stored && typeof w.stored === 'object' ? [richText(w.stored).join('')] : [w.text, ...(w.rest ? texts(w.rest) : [])]
  if (w.kind === 'list') return w.items.flatMap(texts)
  if (w.kind === 'rows') return w.rows.flatMap((r) => texts(r.words))
  return [w.name ?? w.id, ...(w.rest ? texts(w.rest) : [])]
}
const words = (w: Words) => texts(w).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean)

/** What to call an item: its type and its first words. */
const nameOf = (w: Words): string => cut([w.head, words(w)[0]].filter(Boolean).join(' · '), NAME)

/** A changed item's: its type where that is the same, and its first words where they are; what changed is said after it. */
const changedName = (b: Words, a: Words): string => {
  const [was, is] = [words(b)[0], words(a)[0]]
  return cut([b.head === a.head && a.head, was === is && is].filter(Boolean).join(' · '), NAME)
}

/** Whether an item's texts, one after another, are all there is to see of it: no id, no rich text, no picture. */
const isPlain = (w: Words): boolean =>
  w.kind === 'text' ? !w.id && !w.rest && !(isRaw(w) && !!w.stored && typeof w.stored === 'object') : w.kind === 'list' ? w.items.every(isPlain) : w.kind === 'rows' && w.rows.every((r) => isPlain(r.words))

/** An item in at most two lines, and whether that is all of it; undefined where it is short enough to stand as it is. */
export function shortOf(w: Words): {text: string; all: boolean} | undefined {
  if ((w.kind === 'text' && !w.rest && !(isRaw(w) && w.stored && typeof w.stored === 'object') && w.text.length <= SHORT) || (w.kind === 'asset' && !w.rest)) return undefined
  const all = [w.head, ...words(w)].filter(Boolean).join(' · ')
  return {text: cut(all, SHORT), all: all.length <= SHORT && isPlain(w)}
}
