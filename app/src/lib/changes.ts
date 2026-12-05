import {cleanupSemantic, makeDiff, DIFF_DELETE, DIFF_INSERT} from '@sanity/diff-match-patch'
import type {Field, Schema} from './data'
import type {Revision} from './history'
import {getPath} from './paths.ts'
import {equal} from './pt-value.ts'

// Review changes (J15): what the draft changed since it was last published, per
// field, and who changed it. Barkpark keeps snapshots only, so everything here is
// computed in the browser from the published version, the draft, and the
// revisions in between.

export type FieldChange = {field: Field; before: unknown; after: unknown; authors: string[]}

// Structural, as Sanity's diff: the editor writes keys in its own order, so key order is not a change.
const same = (a: unknown, b: unknown) => equal(a ?? null, b ?? null)

/** Top-level fields whose draft value differs from the published one, in schema order. */
export function changedFields(schema: Schema, published: Record<string, unknown> | null | undefined, draft: Record<string, unknown>): FieldChange[] {
  return schema.fields.filter((f) => !same(published?.[f.name], draft[f.name])).map((f) => ({field: f, before: published?.[f.name], after: draft[f.name], authors: []}))
}

/**
 * J68: the published value at a field path ("seo.metaTitle", or into an array item by
 * key) and whether `value` differs from it, so Inline changes marks text at any depth,
 * as Sanity's does. A missing parent reads as no value; with nothing published,
 * nothing is marked.
 */
export function inlineDiffAt(published: Record<string, unknown> | null | undefined, path: string, value: unknown): {changed: boolean; before: unknown} {
  if (!published) return {changed: false, before: undefined}
  const before = getPath(published, path)
  return {changed: !same(before, value), before}
}

/**
 * Who changed each field: walk the snapshots since the last publish, newest
 * first, and credit a field to the author of every snapshot where it differs from
 * the one before it. `snapshots` are [revision, content] pairs, newest first,
 * ending with the published state the draft started from.
 */
export function authorsByField(snapshots: [Revision, Record<string, unknown>][]): Map<string, string[]> {
  const out = new Map<string, Set<string>>()
  for (let i = 0; i < snapshots.length - 1; i++) {
    const [rev, now] = snapshots[i]!
    const before = snapshots[i + 1]![1]
    for (const k of new Set([...Object.keys(now), ...Object.keys(before)]))
      if (!k.startsWith('_') && !same(now[k], before[k])) (out.get(k) ?? out.set(k, new Set()).get(k)!).add(rev.author)
  }
  return new Map([...out].map(([k, v]) => [k, [...v]]))
}

/** The revisions that make up the current draft: newest first, up to (not including) the last publish. */
export function sinceLastPublish(revisions: Revision[]): {draft: Revision[]; publish?: Revision} {
  const i = revisions.findIndex((r) => r.action === 'publish')
  return i < 0 ? {draft: revisions} : {draft: revisions.slice(0, i), publish: revisions[i]}
}

export type Segment = {kind: 'same' | 'removed' | 'added'; text: string}
/** A word-level text diff, as Sanity shows it: removed struck through, added highlighted. */
export function textDiff(before: string, after: string): Segment[] {
  return cleanupSemantic(makeDiff(before, after)).map(([op, text]) => ({kind: op === DIFF_DELETE ? 'removed' : op === DIFF_INSERT ? 'added' : 'same', text}))
}

// An inline object (J11, post-11's chip) carries its words in `text`.
type Inline = {type: string; value?: string; text?: string; children?: Inline[]}
type Block = {id?: string; content?: Inline[]; items?: {content?: Inline[]}[]; text?: string}
const inlineText = (nodes: Inline[] = []): string => nodes.map((n) => n.value ?? n.text ?? inlineText(n.children)).join('')
/** Plain text of a value, for diffing: strings as is, rich text block by block. */
export function asText(v: unknown): string | undefined {
  if (v == null) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  const blocks = (v as {blocks?: Block[]})?.blocks
  if (Array.isArray(blocks)) return blocks.map((b) => b.text ?? (b.content ? inlineText(b.content) : (b.items ?? []).map((i) => inlineText(i.content)).join('\n'))).join('\n')
  if (Array.isArray(v) && v.every((x) => typeof x === 'string' || typeof x === 'number')) return v.join(', ')
  // Portable Text: one line per block, its spans' text run together.
  if (Array.isArray(v) && v.length && v.every((x) => (x as {_type?: unknown})?._type === 'block'))
    return v.map((b) => ((b as {children?: {text?: unknown}[]}).children ?? []).map((c) => (typeof c?.text === 'string' ? c.text : '')).join('')).join('\n')
  return undefined
}

/**
 * A field's value with one sub-field (an image's alt text or crop, an object's
 * inner field) set back to what it was before, the rest kept as it is now:
 * Review changes' revert of one nested change, as Sanity's. A sub-field that was
 * absent before is removed.
 */
export function revertSubField(before: unknown, after: unknown, key: string): Record<string, unknown> {
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
  const out = {...(isObj(after) ? after : {})}
  const was = isObj(before) ? before[key] : undefined
  if (was === undefined) delete out[key]
  else out[key] = was
  return out
}
