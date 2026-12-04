// An object array item's fields, as its dialog (or popover) draws them. Sanity's item dialog
// is the member's own object input: its fieldsets show titled, in columns, folding, as a
// plain object field's do (components/Fields.tsx inFieldsets). Kept here, free of React, so
// the grouping is tested on its own.
import type {Field} from './data'

type Item = Record<string, unknown>
export type FieldsetDef = NonNullable<Field['fieldsets']>[number]
export type FieldGroup = Field | {set: FieldsetDef; fields: Field[]}

/**
 * J33 (decision 0005): several item types in one Barkpark arrayOf (it takes one member shape until
 * task-b3ebbd3ab1575e2a). The member says which select names the type and which fields
 * each type has: `options: {typeField: "kind", fieldsByType: {externalLink: ["title", "url"]}}`.
 * Then adding asks the type (Sanity's insert menu) and an item shows its type's fields
 * only. Barkpark's LiveView ignores these options and shows the select and every field.
 */
export type Typing = {field: string; types: {value: string; title: string; icon?: {icon: string; iconSvg?: string}}[]; fieldsByType: Record<string, string[]>}
export function memberTypes(of: Field): Typing | undefined {
  const o = (Array.isArray(of.options) ? undefined : of.options) as {typeField?: string; fieldsByType?: Record<string, string[]>} | undefined
  const select = of.fields?.find((f) => f.name === o?.typeField)
  const list = select && Array.isArray(select.options) ? (select.options as {value: string; title?: string; icon?: string; iconSvg?: string}[]) : undefined
  if (!o?.typeField || !o.fieldsByType || !list) return undefined
  return {field: o.typeField, types: list.map((t) => ({value: t.value, title: t.title ?? t.value, ...(t.icon ? {icon: {icon: t.icon, iconSvg: t.iconSvg}} : {})})), fieldsByType: o.fieldsByType}
}

/** The fields an item shows: its type's, without the type select; all of them when it has no type. */
export function fieldsOf(of: Field, item: Item): Field[] {
  const typing = memberTypes(of)
  const names = typing && typeof item[typing.field] === 'string' ? typing.fieldsByType[item[typing.field] as string] : undefined
  return names ? names.map((n) => of.fields?.find((f) => f.name === n)).filter((f): f is Field => !!f) : of.fields ?? []
}

/** Sanity's fieldsets: fields that name one show together, in the order the first of them comes. */
export function groupFieldsets(fields: Field[], fieldsets: Field['fieldsets'] = []): FieldGroup[] {
  const out: FieldGroup[] = []
  const groups = new Map<string, {set: FieldsetDef; fields: Field[]}>()
  for (const f of fields) {
    const def = f.fieldset ? fieldsets.find((s) => s.name === f.fieldset) : undefined
    if (!def) out.push(f)
    else if (groups.has(def.name)) groups.get(def.name)!.fields.push(f)
    else (groups.set(def.name, {set: def, fields: [f]}), out.push(groups.get(def.name)!))
  }
  return out
}

/** An item's shown fields, grouped into its member's fieldsets. A fieldset none of the shown fields name is not drawn. */
export const itemFieldGroups = (of: Field, item: Item): FieldGroup[] => groupFieldsets(fieldsOf(of, item), of.fieldsets)

/**
 * The folds to open on the way to a field (a validation jump, a link to it; Sanity's expandFieldSet):
 * each object passed, and the fieldset each field on the way sits in, keyed as Fieldset draws them:
 * `fieldset:<name>` on the document, `<object path>.<name>` below it, an array item's path included
 * (`items[_key=="a"].<name>`, its dialog's). Through an array, its members' fields.
 */
export function foldsOnTheWay(fields: Field[] | undefined, path: string): string[] {
  const steps = path.match(/\[[^\]]*\]|[^.[]+/g) ?? []
  const out: string[] = []
  let at = ''
  steps.forEach((step, i) => {
    if (step.startsWith('[')) return void (at += step)
    const f = fields?.find((x) => x.name === step)
    if (f?.fieldset) out.push(at ? `${at}.${f.fieldset}` : `fieldset:${f.fieldset}`)
    at = at ? `${at}.${step}` : step
    if (i < steps.length - 1) out.push(at)
    const of = f?.of as Field | Field[] | undefined
    fields = f?.type === 'arrayOf' ? (Array.isArray(of) ? of : of ? [of] : []).flatMap((m) => m?.fields ?? []) : f?.fields
  })
  return out
}

/**
 * An object's own layout (Sanity's object options): it folds when collapsible or collapsed, and
 * lays its fields out in `columns` columns, as a fieldset does. Columns only as a whole number above 1.
 */
export function objectLayout(options: Field['options']): {collapsible: boolean; collapsed: boolean; columns: number | undefined} {
  const o = (Array.isArray(options) ? {} : options ?? {}) as {collapsible?: unknown; collapsed?: unknown; columns?: unknown}
  const columns = typeof o.columns === 'number' && Number.isInteger(o.columns) && o.columns > 1 ? o.columns : undefined
  return {collapsible: !!o.collapsible || !!o.collapsed, collapsed: !!o.collapsed, columns}
}
