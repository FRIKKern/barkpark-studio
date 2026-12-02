// An array's member types (task-3da190705a269df1). Barkpark serves an arrayOf's `of` as one
// member, or as a list of them when the array takes several types: a page builder, whose
// sections are named object types that Barkpark expands and marks with `namedType`. Sanity
// draws each item with its own member's preview and icon, and "Add item" offers the members.
import type {Field, Schema} from './data'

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

/** A new item of a member, as Sanity adds one: its `_type`, a fresh `_key` and the member's starting values. */
export function newMemberItem(member: Field, key: string): Item {
  if (member.type === 'image') return {_type: memberName(member), _key: key}
  return {...member.initialValue, _type: memberName(member), _key: key}
}

/**
 * The preview a member's item reads: the member's own, else its named type's list preview
 * (a section schema's), else none (the item's first string field titles it).
 */
export function memberPreview(member: Field, schemas: Pick<Schema, 'name' | 'listPreview'>[] = []): Field['preview'] {
  if (member.preview && Object.keys(member.preview).length) return member.preview
  const named = member.namedType ? schemas.find((s) => s.name === member.namedType)?.listPreview : undefined
  return named && Object.keys(named).length ? (named as Field['preview']) : undefined
}

/** Several reference members (Sanity's `of: [{type: 'reference', to: a}, {type: 'reference', to: b}]`). */
export const isReferenceMembers = (members: Field[]) => members.length > 1 && members.every((m) => m.type === 'reference')

/** Reference members as one: its `to` lists every member's targets, in order (task-3324220d080ea394). */
export function mergedReference(members: Field[]): Field {
  const to = [...new Set(members.flatMap((m) => [...(m.to ?? []).map((x) => x.type), ...(m.refType ? [m.refType] : [])]))]
  return {...members[0]!, type: 'reference', to: to.map((type) => ({type})), refType: to[0]}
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

/**
 * Which editor an array of one plain member gets, as Sanity's array of primitives: checkboxes
 * when `options.list` is set (strings or numbers), Sanity's tags layout for strings, else
 * sortable rows of the member's own input. Undefined: not a plain member (another input's).
 */
export type PrimitiveEditor = 'checkboxes' | 'tags' | 'strings' | 'numbers' | 'urls' | 'emails'
const NUMBER_TYPES = ['number', 'integer', 'float']
export function primitiveEditor(field: Pick<Field, 'of' | 'options'>): PrimitiveEditor | undefined {
  const type = (field.of as Field | undefined)?.type
  const options = Array.isArray(field.options) ? undefined : field.options
  const text = type === 'string' || type === 'text'
  const number = !!type && NUMBER_TYPES.includes(type)
  if ((type === 'string' || number) && Array.isArray(options?.list)) return 'checkboxes'
  if (text) return options?.layout === 'tags' ? 'tags' : 'strings'
  if (number) return 'numbers'
  if (type === 'url') return 'urls'
  if (type === 'email') return 'emails'
  return undefined
}

/** A list's choices as checkboxes: bare values or {value, title}, each value kept as the list holds it (6, never "6"). */
export function checkboxChoices(list: unknown[]): {value: string | number; title: string}[] {
  return list.flatMap((c) => {
    if (typeof c === 'string' || typeof c === 'number') return [{value: c, title: String(c)}]
    const o = c as {value?: unknown; title?: unknown} | null
    if (!o || (typeof o.value !== 'string' && typeof o.value !== 'number')) return []
    return [{value: o.value, title: typeof o.title === 'string' ? o.title : String(o.value)}]
  })
}

/** A number array's items as numbers: a stored "6" (an import) reads as 6; anything else not a number is an empty row. */
export function numberItems(value: unknown): (number | undefined)[] {
  if (!Array.isArray(value)) return []
  return value.map((v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined))
}
