// An array's member types (task-3da190705a269df1). Barkpark serves an arrayOf's `of` as one
// member, or as a list of them when the array takes several types: a page builder, whose
// sections are named object types that Barkpark expands and marks with `namedType`. Sanity
// draws each item with its own member's preview and icon, and "Add item" offers the members.
import type {Field, Schema} from './data'
import {keyedValue} from './template-resolve.ts'
import {memberStart} from './today-start.ts'

type Item = {_type?: unknown; _key?: string} & Record<string, unknown>

/** The array's members: the list as served, or the one member. */
export function membersOf(field: Pick<Field, 'of'>): Field[] {
  const of = field.of as Field | Field[] | undefined
  return Array.isArray(of) ? of.filter((m): m is Field => !!m && typeof m === 'object') : of ? [of] : []
}

/** The `_type` an item of this member carries: its name, as Sanity writes it. */
export const memberName = (m: Field): string => m.name || m.namedType || m.type

/** Several members of objects (or images): a page builder, drawn as rows of items. */
export const isObjectMembers = (members: Field[]) => members.length > 1 && members.every((m) => m.type === 'composite' || m.type === 'image')

/** An item's member: by its `_type`; an only member takes every item. */
export function memberFor(members: Field[], item: unknown): Field | undefined {
  if (members.length === 1) return members[0]
  const type = item && typeof item === 'object' ? (item as Item)._type : undefined
  if (typeof type !== 'string') return undefined
  return members.find((m) => memberName(m) === type) ?? members.find((m) => m.namedType === type)
}

/** The add menu: one entry per member, titled as the member (or its named type) is. */
export function memberChoices(members: Field[], schemas: Pick<Schema, 'name' | 'title'>[] = []): {value: string; title: string}[] {
  return members.map((m) => {
    const named = m.namedType ? schemas.find((s) => s.name === m.namedType) : undefined
    return {value: memberName(m), title: m.title || named?.title || memberName(m)}
  })
}

/**
 * A new item of a member, as Sanity adds one: its `_type`, a fresh `_key` and the member's
 * starting values (a list of objects in them keyed too, "$today" resolved in the workspace
 * `zone`: lib/today-start's memberStart). An image starts with its values (a caption), never
 * an asset: the editor picks the picture.
 */
export function newMemberItem(member: Field, key: string, zone?: string, now = new Date()): Item {
  const values = keyedValue(memberStart(member.initialValue, zone, now)) as Record<string, unknown>
  const kept = member.type === 'image' ? Object.fromEntries(Object.entries(values).filter(([k]) => k !== 'asset')) : values
  return {...kept, _type: memberName(member), _key: key}
}

/**
 * The preview a member's item reads: the member's own, else its named type's list preview
 * (a section schema's), else none (guessedPreview stands in).
 */
export function memberPreview(member: Field, schemas: Pick<Schema, 'name' | 'listPreview'>[] = []): Field['preview'] {
  if (member.preview && Object.keys(member.preview).length) return member.preview
  const named = member.namedType ? schemas.find((s) => s.name === member.namedType)?.listPreview : undefined
  return named && Object.keys(named).length ? (named as Field['preview']) : undefined
}

const TITLE_CANDIDATES = ['title', 'name', 'label', 'heading', 'header', 'caption']

/**
 * The preview Sanity guesses for a member with none: the first string field named title,
 * name, label, heading, header or caption, else its first string field; its first image
 * field as media.
 */
export function guessedPreview(member: Pick<Field, 'fields'>): NonNullable<Field['preview']> {
  const strings = (member.fields ?? []).filter((f) => f.type === 'string').map((f) => f.name)
  const title = TITLE_CANDIDATES.find((n) => strings.includes(n)) ?? strings[0]
  const media = member.fields?.find((f) => f.type === 'image')?.name
  return {...(title ? {title} : {}), ...(media ? {media} : {})}
}

/** Several reference members (Sanity's `of: [{type: 'reference', to: a}, {type: 'reference', to: b}]`). */
export const isReferenceMembers = (members: Field[]) => members.length > 1 && members.every((m) => m.type === 'reference')

/**
 * Reference members as one: its `to` lists every member's targets, in order (task-3324220d080ea394).
 * Its `options.disableNew` holds only when every member says it (a row's Create offers all the targets).
 */
export function mergedReference(members: Field[]): Field {
  const to = [...new Set(members.flatMap((m) => [...(m.to ?? []).map((x) => x.type), ...(m.refType ? [m.refType] : [])]))]
  const first = members[0]!
  const disableNew = members.every((m) => (m.options as {disableNew?: unknown} | undefined)?.disableNew === true)
  const options = first.options && !Array.isArray(first.options) ? {...first.options, disableNew} : {disableNew}
  return {...first, type: 'reference', to: to.map((type) => ({type})), refType: to[0], options}
}

/**
 * The fields of an item that its preview reads through as references: the first segment of
 * a path ("linkedDocument" in "linkedDocument.title") or a bare path, only when that field
 * is a reference. A path through an object or a list ("styling.theme", "tiles.0.image") is
 * read in the item itself (task-9eac3198549f501b).
 */
export function referenceHeads(member: Pick<Field, 'fields'>, paths: string[]): string[] {
  const heads = [...new Set(paths.map((p) => p.split('.')[0]!))]
  return heads.filter((name) => member.fields?.find((f) => f.name === name)?.type === 'reference')
}

/** How an array of one plain member is edited (Sanity's array of primitives): each row its type's input. */
export type PrimitiveEditor = 'checkboxes' | 'tags' | 'text' | 'number' | 'integer' | 'url' | 'email'

const NUMBERS = new Set(['number', 'integer', 'float'])

/**
 * The editor for an array of `member`: checkboxes for a string or number list with
 * `options.list`, chips for strings with `layout: 'tags'`, else sortable rows of the member's
 * own input. Undefined: no plain editor (objects, references, a type with no row input).
 */
export function primitiveEditor(member: Pick<Field, 'type'> | undefined, options: unknown): PrimitiveEditor | undefined {
  const type = member?.type
  const o = options && typeof options === 'object' && !Array.isArray(options) ? (options as {list?: unknown; layout?: unknown}) : {}
  const numeric = !!type && NUMBERS.has(type)
  if ((type === 'string' || numeric) && Array.isArray(o.list)) return 'checkboxes'
  if (type === 'string' || type === 'text') return o.layout === 'tags' ? 'tags' : 'text'
  if (numeric) return type === 'integer' ? 'integer' : 'number'
  if (type === 'url' || type === 'email') return type
  return undefined
}

export type Choice = string | number | {value: string | number; title?: string; label?: string}

/**
 * A list's choices as checkboxes draw them: the value as the list holds it (6, never "6"), and
 * its title, else Sanity's legacy `label` (as a dropdown reads it), else the value.
 */
export const choiceOptions = (choices: Choice[]): {value: string | number; title: string}[] =>
  choices.map((c) => (c && typeof c === 'object' ? {value: c.value, title: String(c.title ?? c.label ?? c.value)} : {value: c, title: String(c)}))

/** The checked values after `value` is turned on or off: in the list's order, as the list holds them. */
export function toggleChoice(choices: Choice[], checked: unknown[], value: string | number, on: boolean): (string | number)[] {
  const set = new Set(checked.map(String))
  return choiceOptions(choices)
    .map((o) => o.value)
    .filter((v) => (String(v) === String(value) ? on : set.has(String(v))))
}
