import {CODE_FIELDS, codeOptions, isCodeBlock, type CodeOptions} from './code-input.ts'
import type {Field} from './data'
import {refId} from './refs.ts'
import {applyPatches, DIFF_DELETE, makeDiff, makePatches, parsePatch, stringifyPatches} from '@sanity/diff-match-patch'
import {isTable, TABLE_FIELDS, tablesIn} from './pt-table.ts'
import {mergeBlocks} from './pt-keep.ts'
import {hasTextBlocks} from './pt-merge.ts'

// S4a (task-7f77f41c95cc6d9f): Portable Text in a richText field, edited with
// @portabletext/editor. S4b: annotations. S4c: custom blocks and inline objects. The jobs
// live here, apart from React so a unit test can run them:
// - the editor's schema, from the field's `blocks` declaration plus whatever the stored
//   value already holds, so the editor never drops a type it was not told about;
// - the value to save: blocks and spans the author did not touch go back exactly as
//   they were stored, and only the edited ones take the editor's version;
// - the fields a dialog for an annotation, a custom block or an inline object shows, and
//   the value it stores.

type Obj = Record<string, unknown>
export type PtBlock = Obj & {_type: string; _key?: string}
export type Named = {name: string; title?: string}
/** A field as @portabletext/editor's schema takes it: the editor keeps only the fields it is told. */
type PtField = {name: string; type: 'string' | 'number' | 'boolean' | 'object'}
type NamedWithFields = Named & {fields?: (PtField | (typeof TABLE_FIELDS)[number])[]}
export type PtVocabulary = {
  styles: Named[]
  lists: Named[]
  decorators: Named[]
  annotations: Named[]
  blockObjects: Named[]
  inlineObjects: Named[]
}
/** A schema in @portabletext/editor's SchemaDefinition shape. */
export type PtSchema = Omit<PtVocabulary, 'annotations' | 'blockObjects' | 'inlineObjects'> & {block: {name: 'block'}; annotations: NamedWithFields[]; blockObjects: NamedWithFields[]; inlineObjects: NamedWithFields[]}

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const isText = (b: unknown): b is PtBlock => isObj(b) && b._type === 'block'

// Sanity's defaults for a block with no styles, lists or marks of its own.
const DEFAULT_STYLES = ['normal', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote']
const DEFAULT_LISTS = ['bullet', 'number']
const DEFAULT_DECORATORS = ['strong', 'em', 'code', 'underline', 'strike-through']
const DEFAULT_ANNOTATIONS = ['link']
// Barkpark's vocabulary spells it without the hyphen; Portable Text stores the hyphen.
const MARK_ALIAS: Record<string, string> = {strikethrough: 'strike-through'}

/** One entry of a declaration: a bare name, Sanity's {title, value}, or {name, title}. */
function named(entry: unknown, alias: Record<string, string> = {}): Named | null {
  if (typeof entry === 'string') return entry ? {name: alias[entry] ?? entry} : null
  if (!isObj(entry)) return null
  const name = typeof entry.name === 'string' ? entry.name : typeof entry.value === 'string' ? entry.value : typeof entry.type === 'string' ? entry.type : ''
  if (!name) return null
  return {name: alias[name] ?? name, ...(typeof entry.title === 'string' && {title: entry.title})}
}

export const list = (v: unknown, fallback: string[], alias?: Record<string, string>): Named[] =>
  Array.isArray(v) ? v.map((e) => named(e, alias)).filter((n): n is Named => !!n) : fallback.map((name) => ({name}))

// Barkpark's flat form puts the decorators in `marks` (or `decorators`) and the annotations beside
// them; Sanity nests both: marks: {decorators, annotations}.
export const declaredDecorators = (b: Obj): unknown => (isObj(b.marks) ? (b.marks.decorators ?? b.decorators) : (b.marks ?? b.decorators))
export const declaredAnnotations = (b: Obj): unknown => (isObj(b.marks) && Array.isArray(b.marks.annotations) ? b.marks.annotations : b.annotations)

/** The field's declared vocabulary (its `blocks`), Sanity's defaults where it names none. */
export function declaredVocabulary(field: Pick<Field, 'blocks'>): PtVocabulary {
  const b = isObj(field.blocks) ? field.blocks : {}
  return {
    styles: list(b.styles, DEFAULT_STYLES),
    lists: list(b.lists, DEFAULT_LISTS),
    decorators: list(declaredDecorators(b), DEFAULT_DECORATORS, MARK_ALIAS),
    annotations: list(declaredAnnotations(b), DEFAULT_ANNOTATIONS),
    blockObjects: list(b.of, []),
    inlineObjects: list(b.inline, []),
  }
}

/** What the stored value holds, by kind: every name the editor must know to keep it. */
export function observedVocabulary(value: unknown): PtVocabulary {
  const seen = {styles: new Set<string>(), lists: new Set<string>(), decorators: new Set<string>(), annotations: new Set<string>(), blockObjects: new Set<string>(), inlineObjects: new Set<string>()}
  // A table's cells hold text as the field does: what they use is the field's vocabulary too.
  const blocks = (list: unknown[], top = true): unknown[] => list.flatMap((b) => (isTable(b) ? [...(top ? [b] : []), ...blocks(b.rows.flatMap((r) => r.cells.flatMap((c) => c.value ?? [])), false)] : [b]))
  for (const b of blocks(Array.isArray(value) ? value : [])) {
    if (!isObj(b) || typeof b._type !== 'string') continue
    if (b._type !== 'block') {
      seen.blockObjects.add(b._type)
      continue
    }
    if (typeof b.style === 'string') seen.styles.add(b.style)
    if (typeof b.listItem === 'string') seen.lists.add(b.listItem)
    const defs = new Set<string>()
    for (const d of Array.isArray(b.markDefs) ? b.markDefs : []) {
      if (!isObj(d)) continue
      if (typeof d._type === 'string') seen.annotations.add(d._type)
      if (typeof d._key === 'string') defs.add(d._key)
    }
    for (const c of Array.isArray(b.children) ? b.children : []) {
      if (!isObj(c)) continue
      if (typeof c._type === 'string' && c._type !== 'span') seen.inlineObjects.add(c._type)
      // A mark that names no markDef of its block is a decorator, declared or not.
      for (const m of Array.isArray(c.marks) ? c.marks : []) if (typeof m === 'string' && !defs.has(m)) seen.decorators.add(m)
    }
  }
  const out = (s: Set<string>) => [...s].map((name) => ({name}))
  return {styles: out(seen.styles), lists: out(seen.lists), decorators: out(seen.decorators), annotations: out(seen.annotations), blockObjects: out(seen.blockObjects), inlineObjects: out(seen.inlineObjects)}
}

// An image block (Sanity's `image` in blocks.of) holds its asset, hotspot and crop beside its own fields.
const IMAGE_PARTS = ['asset', 'hotspot', 'crop'].map((name) => ({name, type: 'object'}) as Field)

const union = (a: Named[], b: Named[]) => [...a, ...b.filter((n) => !a.some((m) => m.name === n.name))]

/**
 * The editor's schema: the declared vocabulary plus every name the stored value uses.
 * The toolbar offers the declared ones only; the rest are there so the editor keeps them.
 */
export function editorSchema(field: Pick<Field, 'blocks'>, value: unknown, schemas: SchemaLike[] = []): PtSchema {
  const d = declaredVocabulary(field)
  const o = observedVocabulary(value)
  // `normal` is always a style: a new paragraph takes it.
  const styles = union(d.styles.some((s) => s.name === 'normal') ? d.styles : [{name: 'normal'}, ...d.styles], o.styles)
  const tables = tablesIn(field, value).on
  return {
    block: {name: 'block'},
    styles,
    lists: union(d.lists, o.lists),
    decorators: union(d.decorators, o.decorators),
    // Each with every field it may hold: the editor drops a markDef field it was not told.
    annotations: union(d.annotations, o.annotations).map((a) => ({...a, fields: editorFields(objectFields(field, 'annotation', a.name, value, schemas), storedObjects(value, 'annotation', a.name))})),
    // A table (lib/pt-table.ts) is rows of cells of text, told to the editor whole: it edits inside it.
    blockObjects: union(d.blockObjects, o.blockObjects).map((b) => ({
      ...b,
      fields: [
        ...(b.name === 'table' && tables ? TABLE_FIELDS : []),
        ...editorFields([...(b.name === 'image' ? IMAGE_PARTS : []), ...objectFields(field, 'block', b.name, value, schemas)], storedObjects(value, 'block', b.name)).filter((f) => !(b.name === 'table' && tables && TABLE_FIELDS.some((t) => t.name === f.name))),
      ],
    })),
    inlineObjects: union(d.inlineObjects, o.inlineObjects).map((i) => ({...i, fields: editorFields(objectFields(field, 'inline', i.name, value, schemas), storedObjects(value, 'inline', i.name))})),
  }
}

/**
 * A rich text field holding Portable Text (an array with a text block), or declared as such:
 * then empty ([]) or blocks with no text among them (an image alone) too, as Sanity's input
 * opens them (task-52410d0bb72b39d4; they read as the wrong type and offered Reset value).
 */
export function isPortableTextField(field: Pick<Field, 'type' | 'format'>, value: unknown): boolean {
  if (field.type !== 'richText') return false
  const declared = field.format === 'portableText'
  if (Array.isArray(value)) return value.some((b) => isText(b) && Array.isArray(b.children)) || (declared && value.every(isObj))
  return declared && (value === undefined || value === null)
}

/** Deep equality that ignores key order (the editor writes keys in its own order). */
export function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => equal(x, b[i]))
  if (!isObj(a) || !isObj(b) || Array.isArray(b)) return false
  const ka = Object.keys(a).filter((k) => a[k] !== undefined)
  const kb = Object.keys(b).filter((k) => b[k] !== undefined)
  return ka.length === kb.length && ka.every((k) => equal(a[k], b[k]))
}

type Keyed = {_key: string}
/** A step into the value, as the editor's paths have them: an item by its key, or a field's name. */
export type Step = Keyed | string
/**
 * A change another editor made, as @portabletext/editor's `patches` event takes it. A path
 * is a block's key, or goes on into a table (`[{_key}, 'rows', {_key}, 'cells', {_key},
 * 'value', {_key}]`) to a row, a cell, a block in a cell, or a field of one of them.
 */
export type RemotePatch =
  | {type: 'set'; path: Step[]; value: unknown; origin: 'remote'}
  | {type: 'unset'; path: Step[]; origin: 'remote'}
  | {type: 'insert'; path: Step[]; position: 'before' | 'after'; items: PtBlock[]; origin: 'remote'}
  | {type: 'diffMatchPatch'; path: Step[]; value: string; origin: 'remote'}

// Where a table holds its items, level by level (Sanity's table: rows of cells of blocks).
const NEST = [{type: 'table', field: 'rows'}, {type: 'row', field: 'cells'}, {type: 'cell', field: 'value'}]
/** The array field all of `nodes` (one item, in several versions) hold their items in, `depth` levels into a table; null when they are not that. */
const nests = (depth: number, ...nodes: unknown[]): string | null => {
  const n = NEST[depth]
  return n && nodes.every((b) => isObj(b) && b._type === n.type && Array.isArray(b[n.field])) ? n.field : null
}
const plainKey = (s: unknown): string | null => (isObj(s) && typeof s._key === 'string' && /^[\w-]+$/.test(s._key) ? s._key : null)

/**
 * A span's text as the editor's patch path names it: in a block of the field (`[{_key},
 * 'children', {_key}, 'text']`), or in a block of a table's cell (the same after `[{_key},
 * 'rows', {_key}, 'cells', {_key}, 'value']`). `at` names the span among all the field's
 * (its keys, outermost first); `path` is the keyed path from the field, as a save names it
 * (`[_key=="b"].children[_key=="s"].text`), and `inBlock` the one to its block. Null for any other path.
 */
export function spanAt(path: unknown[] | undefined): {block: string; span: string; at: string; path: string; inBlock: string} | null {
  if (!Array.isArray(path) || (path.length !== 4 && path.length !== 10)) return null
  const names = path.length === 4 ? ['children', 'text'] : ['rows', 'cells', 'value', 'children', 'text']
  const keys: string[] = []
  let out = ''
  let inBlock = ''
  for (let i = 0; i < path.length; i++) {
    if (i % 2) {
      if (path[i] !== names[(i - 1) / 2]) return null
      if (path[i] === 'children') inBlock = out
      out += `.${path[i]}`
    } else {
      const key = plainKey(path[i])
      if (!key) return null
      keys.push(key)
      out += `[_key=="${key}"]`
    }
  }
  return {block: keys[0]!, span: keys.at(-1)!, at: keys.join('/'), path: out, inBlock}
}

/** Every span's text in `blocks`, those in a table's cells too, each named as spanAt's `at`. */
export function spanTexts(blocks: unknown, prefix = '', depth = 0): [at: string, text: string][] {
  const out: [string, string][] = []
  for (const b of Array.isArray(blocks) ? (blocks as PtBlock[]) : []) {
    if (typeof b?._key !== 'string') continue
    const field = nests(depth, b)
    if (field) out.push(...spanTexts(b[field], `${prefix}${b._key}/`, depth + 1))
    else if (isText(b)) for (const c of Array.isArray(b.children) ? (b.children as {_key?: string; text?: unknown}[]) : []) if (typeof c?.text === 'string') out.push([`${prefix}${b._key}/${c._key}`, c.text])
  }
  return out
}

/** A span's text in a Portable Text value, by block and span key ('' when it has none). */
export function spanText(value: unknown, block: string, span: string): string {
  const b = Array.isArray(value) ? (value as PtBlock[]).find((x) => x?._key === block) : undefined
  const t = (Array.isArray(b?.children) ? (b.children as Obj[]) : []).find((c) => c._key === span)?.text
  return typeof t === 'string' ? t : ''
}

/**
 * The editor's own changes as span text patches (it emits each typed or removed letter as
 * diff-match-patch on `[{_key: block}, 'children', {_key: span}, 'text']`, deeper for a span in
 * a table's cell), when that is all the change was: a save applies them onto the span as stored now, as Sanity's server does.
 * Null when anything else changed.
 */
export function textPatches(patches: unknown[]): (NonNullable<ReturnType<typeof spanAt>> & {value: string})[] | null {
  const out: (NonNullable<ReturnType<typeof spanAt>> & {value: string})[] = []
  for (const p of patches as {type?: string; path?: unknown[]; value?: unknown}[]) {
    // A span in a table's cell too (spanAt): its text is patched where it is, as any span's.
    const at = p.type === 'diffMatchPatch' && typeof p.value === 'string' ? spanAt(p.path) : null
    if (!at) return null
    out.push({...at, value: p.value as string})
  }
  return out.length ? out : null
}

/**
 * The span texts `next` changed from `prev`, when nothing else did (same spans in the same
 * order, same marks, same block): another editor's typing comes in as diff-match-patch
 * into each span, not as the whole block. Null when more than text changed.
 */
export function spanTextChanges(prev: unknown, next: unknown): {span: string; text: string}[] | null {
  if (!isText(prev) || !isText(next) || !Array.isArray(prev.children) || !Array.isArray(next.children)) return null
  const blank = (b: PtBlock) => ({...b, children: (b.children as Obj[]).map((c) => (c._type === 'span' ? {...c, text: ''} : c))})
  if (prev.children.length !== next.children.length || !equal(asEditorHolds(blank(prev)), asEditorHolds(blank(next)))) return null
  const out: {span: string; text: string}[] = []
  for (let i = 0; i < next.children.length; i++) {
    const a = prev.children[i] as Obj
    const b = next.children[i] as Obj
    if (b._type !== 'span' || typeof b._key !== 'string' || !/^[\w-]+$/.test(b._key)) return null
    if (a.text !== b.text) out.push({span: b._key, text: typeof b.text === 'string' ? b.text : ''})
  }
  return out
}

/** A block as the editor holds it: its defaults filled in (style, markDefs, each span's marks). */
export function asEditorHolds(b: unknown, depth = 0): unknown {
  // A table: every block in its cells, the same way.
  const field = nests(depth, b)
  if (field) return {...(b as Obj), [field]: ((b as Obj)[field] as unknown[]).map((x) => asEditorHolds(x, depth + 1))}
  if (!isText(b)) return b
  const children = Array.isArray(b.children) ? b.children.map((c) => (isObj(c) && c._type === 'span' && !('marks' in c) ? {...c, marks: []} : c)) : b.children
  return {style: 'normal', markDefs: [], ...b, children}
}

/** A block the server changed or removed while this screen kept its own version: the server's before (`after`: the block before it there). */
export type KeptFrom = Map<string, {block: unknown; after: string | null}>

/**
 * Notes which blocks this screen kept as they were when the server changed them (`known` →
 * `incoming`, not in `patches`, still shown), with the server's version they were made on;
 * forgets one the screen took in or shows as the server has it. keptBase gives the field
 * as this screen's own edits are measured from.
 */
export function noteKept(kept: KeptFrom, known: unknown, incoming: unknown, shown: unknown, patches: RemotePatch[]) {
  if (!Array.isArray(known) || !Array.isArray(incoming) || !Array.isArray(shown)) return
  const now = byKey<PtBlock>(incoming)
  const here = byKey<PtBlock>(shown)
  // What the screen takes in: the block a patch is at, or the blocks an insert brings (its path is where).
  const took = new Set(patches.flatMap((p) => (p.type === 'insert' ? p.items.map((b) => b._key) : [p.path[0]].map((s) => (isObj(s) ? s._key : undefined)))).filter((k): k is string => typeof k === 'string'))
  known.forEach((b, i) => {
    const k = isObj(b) ? b._key : undefined
    if (typeof k !== 'string' || took.has(k) || !here.has(k) || kept.has(k) || (now.has(k) && equal(now.get(k), b))) return
    const prev = known[i - 1]
    kept.set(k, {block: b, after: isObj(prev) && typeof prev._key === 'string' ? prev._key : null})
  })
  for (const k of [...kept.keys()]) if (took.has(k) || !here.has(k) || (now.has(k) && equal(asEditorHolds(now.get(k)), asEditorHolds(here.get(k))))) kept.delete(k)
}

/** The server's value `server` with each block this screen kept (noteKept) as the server had it before. */
export function keptBase(server: unknown, kept: KeptFrom): unknown {
  if (!Array.isArray(server) || !kept.size) return server
  const out = server.map((b) => (isObj(b) && typeof b._key === 'string' ? (kept.get(b._key)?.block ?? b) : b))
  for (const [k, {block, after}] of kept) {
    if (out.some((b) => isObj(b) && b._key === k)) continue
    const at = after === null ? -1 : out.findIndex((b) => isObj(b) && b._key === after)
    out.splice(at + 1, 0, block)
  }
  return out
}

/**
 * Blocks remoteBlockPatches kept on screen though the server removed them (`keep`: this editor
 * had just sent them), asked again once this editor's saves have landed: one the server's value
 * (`server`) still lacks, shown as this editor last sent it (`sent`, oldest first), is gone
 * (another editor's join took its words in). A keyed save that missed it sends the field again,
 * so the server has it back. Unset patches; a block typed in since stays.
 */
export function settledRemovals(server: unknown, shown: unknown, sent: unknown[], keys: Iterable<string>): RemotePatch[] {
  if (!Array.isArray(server) || !Array.isArray(shown)) return []
  const has = (l: unknown, k: string) => (Array.isArray(l) ? (l as PtBlock[]).find((b) => isObj(b) && b._key === k) : undefined)
  const out: RemotePatch[] = []
  for (const k of keys) {
    const here = has(shown, k)
    const last = [...sent].reverse().find((l) => has(l, k))
    if (has(server, k) || !here || !last || !equal(asEditorHolds(here), asEditorHolds(has(last, k)))) continue
    out.push({type: 'unset', path: [{_key: k}], origin: 'remote'})
  }
  return out
}

/**
 * Another editor's changes (`known` → `incoming`, the stored value before and now) as
 * patches onto what this editor shows: a block it changed, came or went, where this editor
 * has not touched that block (it still shows it as `known` had it). A block this editor is
 * typing in keeps its own version (its save and the field's fence decide), and so does one
 * whose incoming version is one this editor itself sent (`sent`): an echo, maybe an older
 * one, never theirs. A block in `keep` (this editor sent it a moment ago: the value it came
 * in may hold that unconfirmed) is not taken away; if it is gone there, the save says so.
 * `seen` (by `block/span`) is each span's text as this editor has accounted for it, updated
 * here; `echo` tells a text this editor itself wrote a moment ago (an older echo of its own).
 */
export function remoteBlockPatches(known: unknown, incoming: unknown, shown: unknown, sent: unknown[] = [], keep: Set<string> = new Set(), seen: Map<string, string> = new Map(), echo: (span: string, text: string) => boolean = () => false, prefix: Step[] = []): RemotePatch[] {
  if (!Array.isArray(known) || !Array.isArray(incoming) || !Array.isArray(shown)) return []
  // In a table (`prefix` leads to this list of rows, cells or a cell's blocks) as in the field.
  const at = (k: string): Step[] => [...prefix, {_key: k}]
  const depth = prefix.length / 2
  const name = (k: string, span: string) => [...prefix.flatMap((s) => (typeof s === 'string' ? [] : [s._key])), k, span].join('/')
  const byKey = (list: unknown[]) => new Map(list.filter((b): b is PtBlock => isObj(b) && typeof b._key === 'string').map((b) => [b._key!, b]))
  const was = byKey(known)
  const now = byKey(incoming)
  const here = byKey(shown)
  const mine = sent.filter(Array.isArray).map((v) => byKey(v as unknown[]))
  const ours = (k: string, b: PtBlock) => mine.some((m) => m.has(k) && equal(m.get(k), b))
  const untouched = (k: string) => here.has(k) && was.has(k) && equal(asEditorHolds(here.get(k), depth), asEditorHolds(was.get(k), depth))
  const out: RemotePatch[] = []
  for (const k of was.keys()) if (!now.has(k) && untouched(k) && !keep.has(k)) out.push({type: 'unset', path: at(k), origin: 'remote'})
  // A block changed there. Span texts alone: diff-match-patch into each span (as Sanity's),
  // so the caret, this editor's own typing and its undo steps stay. Measured from the text
  // this editor has accounted for (`seen`: its own changes and theirs it was given), so its
  // own words are never given back to it. More than text: the block, where untouched.
  for (const [k, b] of now) {
    const old = was.get(k)
    const mine = here.get(k)
    if (!mine || ours(k, b) || (old && equal(old, b))) continue
    const theirs = old ? spanTextChanges(old, b) : null
    if (old && theirs && spanTextChanges(old, mine)) {
      for (const {span, text} of theirs) {
        const from = seen.get(name(k, span)) ?? (((old.children as Obj[]).find((c) => c._key === span)?.text ?? '') as string)
        if (text === from || echo(name(k, span), text)) continue
        out.push({type: 'diffMatchPatch', path: [...at(k), 'children', {_key: span}, 'text'], value: stringifyPatches(makePatches(from, text)), origin: 'remote'})
        seen.set(name(k, span), text)
      }
      continue
    }
    // This editor's own block (its spans, as it shows them) back from a save with another
    // editor's words merged in (lib/pt-merge.ts: a paste and their typing in one block): their
    // words go in as text. Never a letter of this editor's taken out: an older answer lacks
    // keys typed since, and the next one has them.
    const grown = spanTextChanges(mine, b)
    if (grown && !(old && theirs)) {
      for (const {span, text} of grown) {
        const from = seen.get(name(k, span)) ?? (((mine.children as Obj[]).find((c) => c._key === span)?.text ?? '') as string)
        if (text === from || echo(name(k, span), text) || makeDiff(from, text).some(([op]) => op === DIFF_DELETE)) continue
        out.push({type: 'diffMatchPatch', path: [...at(k), 'children', {_key: span}, 'text'], value: stringifyPatches(makePatches(from, text)), origin: 'remote'})
        seen.set(name(k, span), text)
      }
      continue
    }
    if (!old) continue
    // A table (a row, a cell): their change goes into the rows, cells and blocks this editor
    // has not changed, each as a block of the field does (the caret in another cell stays).
    // A field beside the items (the header row) is theirs where this editor left it alone.
    const field = depth === 0 && ![old, b, mine].every(isTable) ? null : nests(depth, old, b, mine)
    if (!field) {
      if (untouched(k)) out.push({type: 'set', path: at(k), value: b, origin: 'remote'})
      continue
    }
    for (const f of new Set([...Object.keys(old), ...Object.keys(b)])) {
      if (f === '_key' || f === '_type' || f === field || equal(old[f], b[f]) || !equal(mine[f], old[f])) continue
      out.push(b[f] === undefined ? {type: 'unset', path: [...at(k), f], origin: 'remote'} : {type: 'set', path: [...at(k), f], value: b[f], origin: 'remote'})
    }
    const inside = (v: unknown) => (Array.isArray(v) ? (v as PtBlock[]).find((x) => x?._key === k)?.[field] : undefined)
    out.push(...remoteBlockPatches(old[field], b[field], mine[field], sent.map(inside), keep, seen, echo, [...at(k), field]))
  }
  // New blocks, in place: after the block before them that this editor has (or will have),
  // and after the text blocks this editor made next to it, not saved yet (a paste that split it):
  // where their save puts them too (lib/merge.ts mergeList3, freshItems).
  const present = new Set([...here.keys()].filter((k) => now.has(k) || !was.has(k)))
  const shownKeys = [...here.keys()]
  const past = (k: string) => {
    let i = shownKeys.indexOf(k)
    while (i >= 0 && i + 1 < shownKeys.length && !was.has(shownKeys[i + 1]!) && !now.has(shownKeys[i + 1]!) && isText(here.get(shownKeys[i + 1]!))) i++
    return i >= 0 ? shownKeys[i]! : k
  }
  let prev: string | undefined
  for (const [k, b] of now) {
    if (!was.has(k) && !here.has(k)) {
      const first = [...here.keys()].find((x) => present.has(x))
      if (prev) out.push({type: 'insert', path: at(past(prev)), position: 'after', items: [b], origin: 'remote'})
      else if (first) out.push({type: 'insert', path: at(first), position: 'before', items: [b], origin: 'remote'})
      else continue
      present.add(k)
    }
    if (present.has(k)) prev = k
  }
  return out
}

/**
 * `value` with another editor's patches applied: what the editor holds after them, minus
 * its own typing not yet emitted (a save is measured from this, so that typing still goes).
 * Their text too with `text` (what the editor has drawn of theirs: a merge's base).
 */
export function withRemote(value: unknown, patches: RemotePatch[], text = false): PtBlock[] {
  let out = (Array.isArray(value) ? value : []) as PtBlock[]
  // The editor's text: its next change is sent as patches, not measured from this.
  for (const p of patches) if (text || p.type !== 'diffMatchPatch') out = patched(out, p.path, p)
  return out
}

/** `list` with one patch applied at `path`: an item of it, or on into that item (a table's rows, cells, blocks, fields). */
function patched(list: PtBlock[], path: Step[], p: RemotePatch): PtBlock[] {
  const [head, field, ...rest] = path
  const at = isObj(head) ? list.findIndex((b) => b?._key === head._key) : -1
  if (path.length === 1) {
    if (p.type === 'diffMatchPatch') return list
    if (p.type === 'unset') return at < 0 ? list : list.filter((_, i) => i !== at)
    if (p.type === 'set') return at < 0 ? list : list.map((b, i) => (i === at ? (p.value as PtBlock) : b))
    return at < 0 ? list : [...list.slice(0, p.position === 'after' ? at + 1 : at), ...p.items, ...list.slice(p.position === 'after' ? at + 1 : at)]
  }
  if (at < 0 || typeof field !== 'string') return list
  const node = {...list[at]!}
  if (rest.length) {
    if (!Array.isArray(node[field])) return list
    node[field] = patched(node[field] as PtBlock[], rest, p)
  } else if (p.type === 'unset') delete node[field]
  else if (p.type === 'set') node[field] = p.value
  else if (p.type === 'diffMatchPatch') node[field] = applyPatches(parsePatch(p.value), typeof node[field] === 'string' ? node[field] : '', {allowExceedingIndices: true})[0]
  return list.map((b, i) => (i === at ? node : b))
}

/**
 * The blocks an edit changed, by key, when no block came, went or moved: what a save can
 * send as `body[_key=="…"]` sets instead of the whole field (task-283bdc577aedb167). Null
 * when one did (or a block has no plain key): the whole field goes.
 */
export function changedBlocks(prev: unknown, next: unknown): {key: string; block: PtBlock}[] | null {
  if (!Array.isArray(prev) || !Array.isArray(next) || prev.length !== next.length) return null
  const out: {key: string; block: PtBlock}[] = []
  for (let i = 0; i < next.length; i++) {
    const a = prev[i] as PtBlock
    const b = next[i] as PtBlock
    if (!isObj(a) || !isObj(b) || typeof b._key !== 'string' || !/^[\w-]+$/.test(b._key) || a._key !== b._key) return null
    if (!equal(a, b)) out.push({key: b._key, block: b})
  }
  return out
}

/**
 * A list this editor changed (`prior` → `next`: a row, a column, a block came, went or
 * moved), as it is saved onto the list as this browser holds it `now` (the server's, with
 * what is on its way): the items this editor did not change go as they are there, another
 * editor's newest words in them, never this editor's older copy of them over those. An item
 * this editor changed or added is its own; one it removed goes; `theirs` tells an item that
 * reads as changed only because the editor has drawn another editor's version since. Items
 * that came there meanwhile stay, after the item they follow.
 */
export function freshItems(prior: unknown, next: unknown[], now: unknown, theirs: (item: Obj) => boolean = () => false): unknown[] {
  if (!Array.isArray(now)) return next
  // A text block this editor changed that another editor changed too: their words go into
  // it as text, never this editor's copy over them; the net then checks no word is lost
  // (lib/pt-keep.ts).
  if (Array.isArray(prior) && hasTextBlocks(next)) return mergeBlocks(prior, next, now, (m, consumed, own) => fresh(prior, m, now, theirs, consumed, own))!
  return fresh(prior, next, now, theirs, new Set(), new Set())
}

/** freshItems' list merge; `own`: items a text merge made, as they are. */
function fresh(prior: unknown, next: unknown[], now: unknown[], theirs: (item: Obj) => boolean, consumed: Set<string>, own: Set<string>): unknown[] {
  const was = byKey<Obj>(prior)
  const held = byKey<Obj>(now)
  const mine = byKey<Obj>(next)
  const out = next
    // A text block the other editor removed (a join, a delete across blocks) that this one left as it was: gone.
    .filter((item) => !(isText(item) && typeof item._key === 'string' && !own.has(item._key) && !held.has(item._key) && was.has(item._key) && equal(was.get(item._key), item)))
    .map((item) => {
      const fresh = isObj(item) && typeof item._key === 'string' ? held.get(item._key) : undefined
      if (!fresh || own.has((item as Obj)._key as string)) return item
      const before = was.get((item as Obj)._key as string)
      return (before && equal(before, item)) || theirs(item as Obj) ? fresh : item
    })
  now.forEach((item, i) => {
    const key = isObj(item) && typeof item._key === 'string' ? item._key : undefined
    if (!key || was.has(key) || mine.has(key) || consumed.has(key)) return
    let at = -1
    for (let j = i - 1; j >= 0 && at < 0; j--) at = out.findIndex((x) => isObj(x) && isObj(now[j]) && x._key !== undefined && x._key === (now[j] as Obj)._key)
    // Past the text blocks this editor added right after that one (a paste that split it).
    const added = (x: unknown) => isText(x) && typeof x._key === 'string' && !was.has(x._key) && !held.has(x._key)
    if (at >= 0) while (at + 1 < out.length && added(out[at + 1])) at++
    out.splice(at + 1, 0, item)
  })
  return out
}

/**
 * Whether a value from outside the input replaces what the editor shows (`shown`: its
 * last save, else the value it opened with). Not when it is what the editor shows, nor
 * one of this input's own saves coming back (`mine`). A value going back to the one the
 * editor opened with (Discard changes, an undo) is from outside once the author has typed.
 */
export function isOutsideValue(incoming: unknown, shown: unknown, mine: unknown[]): boolean {
  return !equal(incoming, shown) && !mine.some((v) => equal(v, incoming))
}

const byKey = <T>(items: unknown): Map<string, T> => {
  const m = new Map<string, T>()
  for (const i of Array.isArray(items) ? items : []) if (isObj(i) && typeof i._key === 'string' && !m.has(i._key)) m.set(i._key, i as T)
  return m
}

// The block keys the editor owns. Anything else on a stored text block is carried over.
const MANAGED = ['_type', '_key', 'children', 'markDefs', 'style', 'listItem', 'level']

/**
 * `next` as the editor has it, with what it did not change taken from `stored`. A key
 * the stored object lacks stays absent when the editor only filled in its default
 * (`style: 'normal'`, `markDefs: []`, `marks: []`): `seen` is how the editor read `stored`.
 */
function keepAbsent(stored: Obj, seen: Obj | undefined, next: Obj, keys: string[]): Obj {
  const out: Obj = {}
  for (const k of keys) if (k in next && next[k] !== undefined && (k in stored || !seen || !equal(next[k], seen[k]))) out[k] = next[k]
  return out
}

function mergeChild(stored: Obj | undefined, seen: Obj | undefined, next: Obj): Obj {
  if (!stored) return next
  if (seen && equal(next, seen)) return stored
  // An inline object the author edited (S4c) changes only the keys edited.
  if (stored._type !== 'span' || next._type !== 'span') return stored._type === next._type ? editedObject(stored, seen, next) : stored
  const own = keepAbsent(stored, seen, next, ['_type', '_key', 'text', 'marks'])
  const rest = Object.fromEntries(Object.entries(stored).filter(([k]) => !['_type', '_key', 'text', 'marks'].includes(k)))
  return {...own, ...rest}
}

/**
 * An object the author edited: the stored one with only the keys the editor changed
 * (against its own reading, `seen`) set or removed. A key the editor never knew stays.
 */
export function editedObject(stored: Obj, seen: Obj | undefined, next: Obj): Obj {
  const base = seen ?? stored
  const out: Obj = {...stored}
  for (const k of new Set([...Object.keys(base), ...Object.keys(next)])) {
    if (k === '_key' || k === '_type' || equal(next[k], base[k])) continue
    if (next[k] === undefined) delete out[k]
    else out[k] = next[k]
  }
  return out
}

function mergeMarkDefs(stored: unknown, seen: unknown, next: unknown): unknown {
  if (equal(next, seen)) return stored
  const was = byKey<Obj>(stored)
  const read = byKey<Obj>(seen)
  // A markDef the author did not edit goes back as stored; an edited one changes only the keys edited.
  return Array.isArray(next)
    ? next.map((d) => {
        const key = isObj(d) && typeof d._key === 'string' ? d._key : undefined
        const s = key ? was.get(key) : undefined
        if (!s) return d
        const r = read.get(key!)
        return r && equal(d, r) ? s : editedObject(s, r, d as Obj)
      })
    : next
}

function mergeText(stored: PtBlock, seen: PtBlock | undefined, next: PtBlock): PtBlock {
  const own = keepAbsent(stored, seen, next, MANAGED.filter((k) => k !== 'children' && k !== 'markDefs'))
  const storedKids = byKey<Obj>(stored.children)
  const seenKids = byKey<Obj>(seen?.children)
  const children = (Array.isArray(next.children) ? next.children : []).map((c) => {
    const key = isObj(c) && typeof c._key === 'string' ? c._key : undefined
    return mergeChild(key ? storedKids.get(key) : undefined, key ? seenKids.get(key) : undefined, c as Obj)
  })
  const markDefs = 'markDefs' in stored || !equal(next.markDefs ?? [], seen?.markDefs ?? []) ? {markDefs: mergeMarkDefs(stored.markDefs, seen?.markDefs, next.markDefs)} : {}
  const rest = Object.fromEntries(Object.entries(stored).filter(([k]) => !MANAGED.includes(k)))
  return {...own, ...rest, children, ...markDefs} as unknown as PtBlock
}

/**
 * A custom block the author edited: only the keys edited change (editedObject). A table's
 * rows, cells and the blocks in them are each merged the same way, level by level, so a
 * cell the author did not touch goes back byte for byte as stored.
 */
function mergeNested(stored: Obj, seen: Obj | undefined, next: Obj, depth = 0): Obj {
  const out = editedObject(stored, seen, next)
  const field = nests(depth, stored, next)
  if (!field || (seen && equal(next[field], seen[field]))) return out
  const was = byKey<Obj>(stored[field])
  const read = byKey<Obj>(seen?.[field])
  out[field] = (next[field] as Obj[]).map((item) => {
    const key = isObj(item) && typeof item._key === 'string' ? item._key : undefined
    const s = key ? was.get(key) : undefined
    if (!s) return item
    const r = read.get(key!)
    if (r && equal(item, r)) return s
    if (isText(s) && isText(item)) return mergeText(s, r as PtBlock | undefined, item)
    return s._type === item._type && s._type !== 'block' ? mergeNested(s, r, item, depth + 1) : item
  })
  return out
}

/**
 * The value to save after an edit. `stored` is the field's value as read, `seen` the
 * editor's own reading of it before any edit (its normalised form), `next` the editor's
 * value now. A block, span, markDef, custom block or inline object the author did not touch
 * goes back byte for byte as stored; an edited one changes only the keys edited. A stored block the editor never loaded (not
 * in `seen`) is put back after the stored block before it, so nothing is lost unseen.
 */
export function mergeValue(stored: PtBlock[], seen: PtBlock[], next: PtBlock[]): PtBlock[] {
  const storedBy = byKey<PtBlock>(stored)
  const seenBy = byKey<PtBlock>(seen)
  const out: PtBlock[] = next.map((b) => {
    const key = typeof b._key === 'string' ? b._key : undefined
    const was = key ? storedBy.get(key) : undefined
    const read = key ? seenBy.get(key) : undefined
    if (!was) return b
    if (read && equal(b, read)) return was
    // A custom block the author edited (S4c) changes only the keys edited.
    if (was._type !== 'block' && b._type !== 'block') return was._type === b._type ? (mergeNested(was, read, b) as PtBlock) : was
    if (!isText(was) || !isText(b)) return was
    return mergeText(was, read, b)
  })
  // Stored blocks the editor did not load: back after their stored neighbour.
  const missing = stored.filter((b) => typeof b._key === 'string' && !seenBy.has(b._key))
  for (const m of missing) {
    const at = stored.indexOf(m)
    let after = -1
    for (let i = at - 1; i >= 0 && after < 0; i--) after = out.findIndex((b) => b._key !== undefined && b._key === stored[i]._key)
    out.splice(after + 1, 0, m)
  }
  return out
}

// S4b (annotations) and S4c (custom blocks, inline objects). The fields a dialog shows come
// from, in order:
// 1. the field's declaration, `blocks.annotations`, `blocks.of` or `blocks.inline` entries
//    with `fields` (barkpark S1 and the twin's S5 add these for annotations);
// 2. the named object type, except for the default link annotation;
// 3. what the stored objects of that type hold (gyl today: linkAnnotation is declared
//    nowhere, so its url, internalLink, linkType and the rest are read off the value);
// 4. Sanity's default for `link`: one `href`.

/** The schemas this module reads: a type's name, its kind and its fields. */
export type SchemaLike = {name: string; kind?: string; fields?: Field[]}
export type PtKind = 'annotation' | 'block' | 'inline'
const KIND_KEY: Record<PtKind, string> = {annotation: 'annotations', block: 'of', inline: 'inline'}

/** The annotations the toolbar offers: the declared ones; none declared, those the value uses; none used, Sanity's `link`. */
export function offeredAnnotations(field: Pick<Field, 'blocks'>, value: unknown): Named[] {
  const b = isObj(field.blocks) ? field.blocks : {}
  const declared = declaredAnnotations(b)
  if (Array.isArray(declared)) return list(declared, [])
  const used = observedVocabulary(value).annotations
  return used.length ? used : [{name: 'link'}]
}

/**
 * What Sanity's Markdown shortcuts turn typing into (its markdownConfig): `**` strong, `*`
 * em, a backtick code, `~~` strike-through, `#`..`######` headings, `>` a quote, `-` and
 * `1.` lists. Each only where the field declares it (what the toolbar offers); a shortcut
 * it lacks types its characters.
 */
export function markdownNames(field: Pick<Field, 'blocks'>) {
  const v = declaredVocabulary(field)
  const has = (names: Named[], name: string) => (names.some((n) => n.name === name) ? name : undefined)
  return {
    boldDecorator: has(v.decorators, 'strong'),
    codeDecorator: has(v.decorators, 'code'),
    italicDecorator: has(v.decorators, 'em'),
    strikeThroughDecorator: has(v.decorators, 'strike-through'),
    defaultStyle: has(v.styles, 'normal'),
    blockquoteStyle: has(v.styles, 'blockquote'),
    headingStyle: (level: number) => has(v.styles, `h${level}`),
    orderedList: has(v.lists, 'number'),
    unorderedList: has(v.lists, 'bullet'),
  }
}

/** A URL pasted over text links it (Sanity's paste-link) when the toolbar offers `link`. */
export const pastesLinks = (field: Pick<Field, 'blocks'>, value: unknown): boolean => offeredAnnotations(field, value).some((a) => a.name === 'link')

/** Every stored object of one kind and type: markDefs, custom blocks or inline objects named `name`. */
export function storedObjects(value: unknown, kind: PtKind, name: string): Obj[] {
  const out: Obj[] = []
  for (const b of Array.isArray(value) ? value : []) {
    if (!isObj(b)) continue
    if (kind === 'block' && b._type === name) out.push(b)
    if (!isText(b)) continue
    if (kind === 'annotation') for (const d of Array.isArray(b.markDefs) ? b.markDefs : []) if (isObj(d) && d._type === name) out.push(d)
    if (kind === 'inline') for (const c of Array.isArray(b.children) ? b.children : []) if (isObj(c) && c._type === name) out.push(c)
  }
  return out
}

const startCase = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase())

/**
 * The document types a reference field read off stored values may point to: those of a
 * declared reference field of the same name (gyl: `link.internalLink`), else every document type.
 */
export function refTargets(name: string, schemas: SchemaLike[]): {type: string}[] {
  const find = (fields: Field[] | undefined): Field | undefined => {
    for (const f of fields ?? []) {
      if (f.name === name && f.type === 'reference' && f.to?.length) return f
      const inner = find(f.fields)
      if (inner) return inner
    }
  }
  for (const s of schemas) {
    const f = find(s.fields)
    if (f) return f.to!
  }
  return schemas.filter((s) => s.kind !== 'object').map((s) => ({type: s.name}))
}

/** Fields read off stored objects, in the order their keys first show up. Arrays and plain objects are kept, not shown. */
export function inferFields(objects: Obj[], schemas: SchemaLike[]): Field[] {
  const out = new Map<string, Field>()
  for (const o of objects)
    for (const [k, v] of Object.entries(o)) {
      if (k.startsWith('_') || out.has(k) || v === undefined || v === null) continue
      const title = startCase(k)
      if (isObj(v) && typeof v._ref === 'string') out.set(k, {name: k, title, type: 'reference', to: refTargets(k, schemas)})
      else if (typeof v === 'boolean') out.set(k, {name: k, title, type: 'boolean'})
      else if (typeof v === 'number') out.set(k, {name: k, title, type: 'number'})
      else if (typeof v === 'string') out.set(k, {name: k, title, type: k === 'email' ? 'email' : k === 'href' || k === 'url' || /^(https?:|mailto:)/.test(v) ? 'url' : 'string'})
    }
  return [...out.values()]
}

/** The raw entry a field's `blocks` declares for one type, if any. */
export function declaredEntry(field: Pick<Field, 'blocks'>, kind: PtKind, name: string): Obj | undefined {
  const b = isObj(field.blocks) ? field.blocks : {}
  const entries = kind === 'annotation' ? declaredAnnotations(b) : b[KIND_KEY[kind]]
  return Array.isArray(entries) ? (entries.find((e) => isObj(e) && named(e)?.name === name) as Obj | undefined) : undefined
}

// The default link annotation (including a bare `link` entry) stores href even when an object schema is named link.
const isDefaultLink = (kind: PtKind, name: string, entry: Obj | undefined): boolean => kind === 'annotation' && name === 'link' && !entry

/**
 * The options of the code object (Sanity's @sanity/code-input) as a block type of this field,
 * or null when `name` is not it (another object the schema happens to call `code`).
 */
export function codeBlockOptions(field: Pick<Field, 'blocks'>, name: string): CodeOptions | null {
  const entry = declaredEntry(field, 'block', name)
  return isCodeBlock(name, Array.isArray(entry?.fields) ? (entry.fields as Field[]) : undefined) ? codeOptions(entry) : null
}

/** The fields a dialog for one annotation, custom block or inline object shows (see the order above). */
export function objectFields(field: Pick<Field, 'blocks'>, kind: PtKind, name: string, value: unknown, schemas: SchemaLike[]): Field[] {
  const entry = declaredEntry(field, kind, name)
  if (entry && Array.isArray(entry.fields) && entry.fields.length) return entry.fields as Field[]
  const named = isDefaultLink(kind, name, entry) ? undefined : schemas.find((s) => s.name === name && s.kind === 'object')
  if (named?.fields?.length) return named.fields
  // Sanity's code object (lib/code-input.ts): its fields are known, so the editor keeps them all.
  if (kind === 'block' && name === 'code') return CODE_FIELDS
  const inferred = inferFields(storedObjects(value, kind, name), schemas)
  if (kind === 'annotation' && name === 'link' && !inferred.some((f) => f.name === 'href')) return [{name: 'href', title: 'URL', type: 'url'}, ...inferred]
  return inferred
}

/**
 * What an object's dialog edits (components/PortableTextInput.tsx ObjectDialog): an image
 * block is Sanity's image input on the whole block, a code block the code editor on the whole
 * block, each one field (`whole` names it, its value the block); anything else its fields.
 */
export function dialogFields(field: Pick<Field, 'blocks'>, kind: PtKind, name: string, value: unknown, schemas: SchemaLike[], title: string = name): {fields: Field[]; whole: 'image' | 'code' | null} {
  if (kind === 'block' && name === 'image') return {fields: [{name: 'image', title, type: 'image', options: {hotspot: true}} as Field], whole: 'image'}
  const code = kind === 'block' ? codeBlockOptions(field, name) : null
  if (code) return {fields: [{name: 'code', title, type: 'composite', namedType: 'code', options: code} as Field], whole: 'code'}
  return {fields: objectFields(field, kind, name, value, schemas), whole: null}
}

/** Can dialogFields' fields come from a named object schema, with nothing declared or built in? */
export function usesSchemas(field: Pick<Field, 'blocks'>, kind: PtKind, name: string): boolean {
  if (kind === 'block' && (name === 'image' || codeBlockOptions(field, name))) return false
  const entry = declaredEntry(field, kind, name)
  return !isDefaultLink(kind, name, entry) && !(entry && Array.isArray(entry.fields) && entry.fields.length)
}

/** The title a dialog, a button or a menu item shows for a type: declared, else the named type's, else its name. */
export function objectTitle(field: Pick<Field, 'blocks'>, kind: PtKind, name: string, schemas: (SchemaLike & {title?: string})[] = []): string {
  const t = declaredEntry(field, kind, name)?.title
  if (typeof t === 'string' && t) return t
  const named = kind !== 'annotation' ? schemas.find((s) => s.name === name && s.kind === 'object')?.title : undefined
  return named || startCase(name)
}

/**
 * Sanity's `options.oneLine` (on its block type; on the field here, where Barkpark keeps a field's
 * options as written): the text stays one block, as a heading or a caption does
 * (lib/pt-one-line.ts).
 */
export const isOneLine = (field: Pick<Field, 'options'>) => !Array.isArray(field.options) && Boolean(field.options?.oneLine)

/** What Insert offers: the declared custom block and inline object types. A file block needs its own input: not yet. */
export function insertable(field: Pick<Field, 'blocks' | 'options'>, tables = false): {blocks: Named[]; inline: Named[]} {
  const d = declaredVocabulary(field)
  // One line takes no block: Sanity's toolbar offers them and its one-line plugin drops each insert; none is offered here.
  if (isOneLine(field)) return {blocks: [], inline: d.inlineObjects}
  const blocks = d.blockObjects.filter((b) => b.name !== 'file')
  // A text that holds a table already offers one, declared or not (lib/pt-table.ts tablesIn), as it offers the annotations it uses.
  return {blocks: tables && !blocks.some((b) => b.name === 'table') ? [...blocks, {name: 'table'}] : blocks, inline: d.inlineObjects}
}

/**
 * The props a dialog changed on an object, against the object as the editor holds it:
 * `set` for @portabletext/editor's block.set and child.set, `unset` for the keys emptied.
 */
export function objectChanges(node: Obj, shaped: Obj): {set: Obj; unset: string[]} {
  const set: Obj = {}
  const unset: string[] = []
  for (const k of new Set([...Object.keys(node), ...Object.keys(shaped)])) {
    if (k === '_key' || k === '_type' || equal(shaped[k], node[k])) continue
    if (shaped[k] === undefined) unset.push(k)
    else set[k] = shaped[k]
  }
  return {set, unset}
}

/** The editor's field list: the dialog's fields plus every key stored objects of that type hold. */
function editorFields(fields: Field[], stored: Obj[]): PtField[] {
  const out = new Map<string, PtField>()
  const ptType = (t: string): PtField['type'] => (t === 'boolean' ? 'boolean' : ['number', 'integer', 'float'].includes(t) ? 'number' : ['string', 'text', 'url', 'email', 'select', 'date', 'datetime', 'time', 'markdown'].includes(t) ? 'string' : 'object')
  for (const f of fields) out.set(f.name, {name: f.name, type: ptType(f.type)})
  for (const o of stored)
    for (const [k, v] of Object.entries(o)) if (!k.startsWith('_') && !out.has(k)) out.set(k, {name: k, type: typeof v === 'boolean' ? 'boolean' : typeof v === 'number' ? 'number' : typeof v === 'string' ? 'string' : 'object'})
  return [...out.values()]
}

/**
 * What a dialog's value stores, Sanity-shaped as the rest of the Portable Text value is:
 * the reference input gives a bare id, a markDef holds `{_type: 'reference', _ref}`. A
 * reference whose id did not change keeps its stored object (gyl has some with
 * `_type: 'internalLink'`); an emptied field is left out.
 */
export function storedShape(fields: Field[], value: Obj, before: Obj = {}): Obj {
  const out: Obj = {}
  for (const [k, v] of Object.entries(value)) {
    const was = before[k]
    // Untouched: as stored, an empty string or null included.
    if (k in before && equal(v, was)) {
      out[k] = was
      continue
    }
    if (v === undefined || v === null || v === '') continue
    const f = fields.find((x) => x.name === k)
    if (f?.type === 'reference' && typeof v === 'string') out[k] = refId(was) === v ? was : {...(isObj(was) ? was : {_type: 'reference'}), _ref: v}
    else if (f?.type === 'composite' && f.fields && isObj(v)) out[k] = storedShape(f.fields, v, isObj(was) ? was : {})
    else out[k] = v
  }
  return out
}

/** A new key, as the editor and Sanity make them: 12 hex digits. */
export function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** A caret as presence carries it (lib/presence.ts): the block's key, the span's key in `path`. */
type CaretPoint = {blockId: string; path?: string; offset: number}
type Point = {path: unknown[]; offset: number}

/** This editor's selection as its presence carries it; null when it is not in a text span. */
export function caretOf(selection: {anchor: Point; focus: Point} | null | undefined): {anchor: CaretPoint; head: CaretPoint} | null {
  const point = (p: Point): CaretPoint | null => {
    const [block, children, span] = p.path
    if (!isObj(block) || typeof block._key !== 'string' || children !== 'children' || !isObj(span) || typeof span._key !== 'string') return null
    return {blockId: block._key, path: span._key, offset: p.offset}
  }
  const anchor = selection && point(selection.anchor)
  const head = selection && point(selection.focus)
  return anchor && head ? {anchor, head} : null
}

/**
 * Where the other editors' carets go in this text (D11 for Portable Text, as Sanity's
 * CursorLine): each one whose block and span this editor has, the offset kept inside the
 * span's text as it is here. Their selection, when it spans text, as a range of its own.
 */
export function remoteCarets<P extends {sessionId: string; selection?: {anchor: CaretPoint; head: CaretPoint} | null}>(value: unknown, people: P[]) {
  const text = (p: CaretPoint) => {
    const block = Array.isArray(value) ? (value as PtBlock[]).find((b) => b?._key === p.blockId) : undefined
    const span = (Array.isArray(block?.children) ? (block.children as Obj[]) : []).find((c) => c._key === p.path && c._type === 'span')
    return typeof span?.text === 'string' ? span.text : null
  }
  const at = (p: CaretPoint) => ({path: [{_key: p.blockId}, 'children', {_key: p.path!}], offset: Math.max(0, Math.min(p.offset, text(p)!.length))})
  return people.flatMap((person) => {
    const s = person.selection
    // An offset that is not a number (left out of their presence) is a caret nowhere: none.
    const placed = (p: CaretPoint) => Number.isFinite(p.offset) && text(p) !== null
    if (!s || !placed(s.anchor) || !placed(s.head)) return []
    const head = at(s.head)
    const anchor = at(s.anchor)
    const caret = {person, kind: 'caret' as const, selection: {anchor: head, focus: head}}
    if (equal(anchor, head)) return [caret]
    // Backward (dragged up or left): the editor wants that said.
    const order = (p: CaretPoint) => {
      const b = (value as PtBlock[]).findIndex((x) => x?._key === p.blockId)
      const c = ((value as PtBlock[])[b]!.children as Obj[]).findIndex((x) => x._key === p.path)
      return [b, c, Math.min(p.offset, text(p)!.length)]
    }
    const [a, h] = [order(s.anchor), order(s.head)]
    const backward = a[0]! > h[0]! || (a[0] === h[0] && (a[1]! > h[1]! || (a[1] === h[1] && a[2]! > h[2]!)))
    return [{person, kind: 'selection' as const, selection: {anchor, focus: head, backward}}, caret]
  })
}

/**
 * The inline object a selection is on (Sanity's inline object popover shows over it): its
 * block's and its own key, the object as the value holds it, and its path for the editor.
 * Null on text, across more than the one object, or where the value has no such child.
 */
export function selectedInlineObject(selection: {anchor: Point; focus: Point} | null | undefined, value: unknown): {block: string; child: string; node: Obj & {_type: string; _key: string}; path: [Keyed, 'children', Keyed]} | null {
  const at = selection && caretOf(selection)
  if (!at || at.anchor.blockId !== at.head.blockId || at.anchor.path !== at.head.path) return null
  const block = Array.isArray(value) ? (value as unknown[]).find((b): b is PtBlock => isText(b) && b._key === at.head.blockId) : undefined
  const node = (Array.isArray(block?.children) ? (block.children as unknown[]) : []).find((c): c is Obj => isObj(c) && c._key === at.head.path)
  if (!node || typeof node._type !== 'string' || node._type === 'span') return null
  return {block: at.head.blockId, child: at.head.path!, node: node as Obj & {_type: string; _key: string}, path: [{_key: at.head.blockId}, 'children', {_key: at.head.path!}]}
}
