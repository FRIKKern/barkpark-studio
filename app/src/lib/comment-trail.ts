// The Comments panel's heading for a commented field (Sanity's comment breadcrumbs): the
// field titles at every depth, and each array item by its preview title.
//
// A comment's path is the form's own: `seo.metaTitle`, `body[_key=="k1"].caption`. Each
// name step reads as its field's title; each keyed step as the item's title, as its row
// reads it, else its place (`#2`); never the _key text. A field the schema no longer has
// keeps its name; an item no longer in the document reads as `…`.
import {guessedPreview, memberFor, memberPreview, membersOf} from './array-members.ts'
import type {Field, Schema} from './data.ts'
import {formatPreview, readPath} from './preview.ts'

type Step = {name: string} | {key: string} | {index: number}

/** A comment path's steps: field names, `[_key=="…"]` and `[n]`. */
export function trailSteps(path: string): Step[] {
  const steps: Step[] = []
  for (const m of path.matchAll(/\[_key=="([^"]*)"\]|\[(\d+)\]|([^.[\]]+)/g)) {
    if (m[1] !== undefined) steps.push({key: m[1]})
    else if (m[2] !== undefined) steps.push({index: Number(m[2])})
    else steps.push({name: m[3]!})
  }
  return steps
}

/** An item's title, as its row's preview reads it: the member's preview title, else the guessed one (guessedPreview). */
function itemTitle(item: Record<string, unknown>, member: Field | undefined, schemas: Pick<Schema, 'name' | 'listPreview'>[]): string | undefined {
  if (!member) return undefined
  const spec = memberPreview(member, schemas)?.title ?? guessedPreview(member).title
  return formatPreview(spec, (p) => readPath(item, p, () => undefined))?.trim() || undefined
}

/** The title parts of a comment path, read against the document's fields and value. */
export function commentTrail(fields: Field[], doc: unknown, path: string, schemas: Pick<Schema, 'name' | 'listPreview'>[] = []): string[] {
  const parts: string[] = []
  let here: Field[] | undefined = fields
  let field: Field | undefined
  let value: unknown = doc
  for (const step of trailSteps(path)) {
    if ('name' in step) {
      field = here?.find((f) => f.name === step.name)
      parts.push(field ? field.title || field.name : step.name)
      here = field ? (field.fields ?? field.of?.fields) : undefined
      value = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>)[step.name] : undefined
      continue
    }
    const items = Array.isArray(value) ? value : []
    const at = 'key' in step ? items.findIndex((it) => it && typeof it === 'object' && (it as {_key?: unknown})._key === step.key) : step.index < items.length ? step.index : -1
    const item = at >= 0 && items[at] && typeof items[at] === 'object' ? (items[at] as Record<string, unknown>) : undefined
    const member = field && field.type === 'arrayOf' && item ? memberFor(membersOf(field), item) : undefined
    parts.push(at < 0 ? '…' : (item && itemTitle(item, member, schemas)) || `#${at + 1}`)
    here = member?.fields
    field = undefined
    value = item
  }
  return parts
}
