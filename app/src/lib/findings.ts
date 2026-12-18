// Barkpark's validation findings in the studio's words: a refusal (422 validation_failed,
// barkpark#22375) or, on a dataset that does not enforce its schema, the advisory
// warnings a save answers with (#22406). Each finding carries a stable `code` and its `params`; the studio
// says it the way its own checks do (lib/validation.ts, Sanity's wording) in the
// editor's language, and falls back to Barkpark's English for a code it does not know.
// `custom` is the schema author's own text: shown as written.

import type {Field, Schema} from './data'
import {movedCrossPath} from './cross-rules.ts'
import {aboutBlocks, type Level, type Problem} from './validation.ts'
import {itemPath} from './refs.ts'

/** `at`: the form's path for it, when the studio named it from the saved document (keyedAt). */
export type Finding = {path: string; message: string; code: string; params?: Record<string, unknown>; at?: string}
type Translate = (en: string, vars?: Record<string, string | number>) => string

const SENTENCES: Record<string, string> = {
  required: 'Required',
  pattern_mismatch: 'Does not match the required format',
  expected_object: 'Expected an object',
  expected_list: 'Expected a list',
  codelist_not_string: 'Must be a code (text)',
  codelist_empty: 'Must not be empty',
  codelist_has_whitespace: 'Must not contain spaces',
  localized_text_shape: 'Expected a text per language',
  language_key_not_string: 'Language keys must be text',
  language_not_declared: 'Language "{lang}" is not one of the declared languages',
  unknown_desk_icon: 'Unknown icon "{icon}": use a Sanity icon name. The item shows without an icon',
  unknown_desk_preset: 'Preset "{field}" does not fit {type}: name a field of the type with a value of its kind. The list\'s + leaves it out',
  rich_text_shape: 'Expected rich text',
  text_not_string: 'Must be text',
  image_shape: 'Expected an image',
  file_shape: 'Expected a file',
  rect_shape: 'Expected an object with {sides}',
  rect_out_of_range: 'Must be a number from {min} to {max}',
  missing_type: 'An item is missing its type',
  unknown_type: 'Unknown item type "{type_name}"',
  block_fields_invalid: "The block's declared fields could not be read",
  not_in_list: 'Must be one of {allowed}',
  list_too_short: 'Must have at least {min} items',
  list_too_long: 'Must have at most {max} items',
  list_not_unique: 'Items must be unique',
  number_too_small: 'Must be greater than or equal to {min}',
  number_too_large: 'Must be lower than or equal to {max}',
  string_too_short: 'Must be at least {min} characters long',
  string_too_long: 'Must be at most {max} characters long',
}

const param = (v: unknown) => (Array.isArray(v) ? v.join(', ') : typeof v === 'number' ? v : String(v ?? ''))

/** One finding as a sentence in the editor's language. */
export function findingSentence(f: Finding, t: Translate): string {
  const en = SENTENCES[f.code]
  // An advisory's own message may lead with its path ("/seo/x: …"): the field names itself here.
  if (!en) return f.message.startsWith(`${f.path}: `) ? f.message.slice(f.path.length + 2) : f.message
  return t(en, Object.fromEntries(Object.entries(f.params ?? {}).map(([k, v]) => [k, param(v)])))
}

/** Every finding, "Field: sentence.", the field named by its title where the schema has one. */
export function findingsReason(findings: Finding[], titleOf: (path: string) => string | undefined, t: Translate): string {
  return findings
    .map((f) => {
      const s = findingSentence(f, t)
      const title = titleOf(f.path) ?? f.path
      return `${title ? `${title}: ` : ''}${s}${/[.!?]$/.test(s) ? '' : '.'}`
    })
    .join(' ')
}

/** The findings of a thrown "mutate 422: {error: {code: validation_failed, findings}}", if that is what it is. */
export function findingsOf(msg: string): Finding[] | undefined {
  if (!/^mutate 422\b/.test(msg)) return undefined
  try {
    const body = JSON.parse(msg.slice(msg.indexOf('{'))) as {error?: {code?: string; findings?: Finding[]}}
    return body.error?.code === 'validation_failed' && body.error.findings?.length ? body.error.findings : undefined
  } catch {
    return undefined
  }
}

/**
 * A thrown "mutate 422: {error: {code: field_conflict, details: {fields}}}": a fields-fenced patch
 * whose own field another editor changed since its rev (Barkpark decision 0022). Like a 412 it is
 * a conflict the save queue reads, rebases and sends again; any other 422 is a refusal.
 */
export function isFieldConflict(msg: string): boolean {
  if (!/^mutate 422\b/.test(msg)) return false
  try {
    const body = JSON.parse(msg.slice(msg.indexOf('{'))) as {error?: {code?: string}}
    return body.error?.code === 'field_conflict'
  } catch {
    // Cut short (a thrown refusal keeps 600 characters): its code still leads it.
    return /^mutate 422: \{"error":\{"code":"field_conflict"/.test(msg)
  }
}

/** The advisory findings a save answered with (warnings of code schema_validation, #22406). */
export function advisoryFindings(body: unknown): Finding[] {
  const warnings = (body as {warnings?: {code?: string; findings?: Finding[]}[]} | null)?.warnings ?? []
  return warnings.flatMap((w) => (w.code === 'schema_validation' && Array.isArray(w.findings) ? w.findings : []))
}

/** A finding's path as the form's: "/seo/metaDescription" → "seo.metaDescription". */
export const formPath = (path: string) => path.replace(/^[$/.]+/, '').replace(/\//g, '.')

/**
 * A finding's path as the form names it in this document: a list index the way the form keys
 * that item ("/meny/1/side" → `meny[_key=="b"].side`, by index when it has no _key), so an
 * item rule's finding after a save is the problem the studio already shows.
 */
export function formPathIn(path: string, doc: unknown): string {
  let node = doc
  let out = ''
  for (const seg of formPath(path).split('.')) {
    if (Array.isArray(node) && /^\d+$/.test(seg)) {
      const i = Number(seg)
      out = itemPath(out, node[i], i)
      node = node[i]
    } else {
      out = out ? `${out}.${seg}` : seg
      node = node && typeof node === 'object' && !Array.isArray(node) ? (node as Record<string, unknown>)[seg] : undefined
    }
  }
  return out
}

/**
 * A cross rule's summary past the cap (Barkpark's cross_validator.ex): `params.more` when it
 * sends the count, else the message's " (N more item(s))" ending, which it sends today.
 */
const capSummary = (f: Finding) =>
  f.code === 'cross_validation' && (typeof f.params?.more === 'number' || / \(\d+ more items?\)$/.test(f.message))

/**
 * Findings on list items, named as the form keys those items in the document they were found in,
 * so a finding the studio already flags there (a page builder's item, lib/validation) is the same
 * problem. A cross rule's (lib/cross-rules) past the cap is at the rule's `each` ("/meny/under"):
 * a label, not a pointer, so it lands on the outer field (`meny`), never resolved.
 * Any other finding with no index ("/side", "/seo/metaTitle") keeps its own path.
 */
export const keyedAt = (findings: Finding[], saved: unknown): Finding[] =>
  findings.map((f) => {
    if (/\/\d+(\/|$)/.test(f.path)) return {...f, at: formPathIn(f.path, saved)}
    if (!capSummary(f)) return f
    const [outer, ...rest] = f.path.replace(/^\/+/, '').split('/')
    return rest.length ? {...f, at: outer!} : f
  })

/**
 * Barkpark's advisory findings (#22406) for the rules
 * (array lengths, patterns, allowed values, shapes) that lib/validation.ts does not
 * check itself: one problem each, in the studio's words, at its field's level. A path
 * the studio already flags is left to it.
 */
export function advisoryProblems(findings: Finding[], schema: Schema, known: Problem[], t: Translate): Problem[] {
  // The image-width warning and a server finding can both apply at the same path.
  const flagged = new Set(known.filter((p) => !aboutBlocks(p)).map((p) => p.path))
  const moved = new Set(known.map(movedCrossPath))
  return findings.flatMap((f) => {
    const path = f.at ?? formPath(f.path)
    if (flagged.has(path) || (f.code === 'cross_validation' && moved.has(path))) return []
    const parents: string[] = []
    let fields: Field[] | undefined = schema.fields
    let field: Field | undefined
    // A field inside a rich-text block (body.1.tone): the block types the field declares
    // (blocks.of {name, fields}) name it, "Body / Callout / Tone". Keep the keyed
    // path from the save, so the panel can open the block. Index-only findings go to the field.
    let at = path
    const steps = path.split('.')
    const bare = (p: string) => p.replace(/\[[^\]]*\]$/, '')
    for (const [i, step] of steps.entries()) {
      const name = bare(step)
      if (!name || /^\d+$|^\[/.test(name)) continue
      field = fields?.find((x) => x.name === name)
      if (!field) break
      if (field.type === 'richText') {
        const blocks = ((field as {blocks?: {of?: unknown[]}}).blocks?.of ?? []).filter((o): o is {name: string; title?: string; fields?: Field[]} => !!o && typeof o === 'object' && Array.isArray((o as {fields?: unknown}).fields))
        const rest = steps.slice(i + 1).map(bare).filter((p) => p && !/^\d+$/.test(p))
        const block = blocks.find((b) => b.fields!.some((x) => x.name === rest[0]))
        const inner = block?.fields!.find((x) => x.name === rest[0])
        if (block && inner) {
          parents.push(field.title ?? field.name, block.title ?? block.name)
          if (!step.startsWith(`${name}[_key=="`)) at = [...steps.slice(0, i), name].join('.')
          const level = levelOfField(inner)
          return [{path: at, title: inner.title ?? inner.name, message: findingSentence(f, t), level, parents, group: field.group}]
        }
        break
      }
      fields = field.fields ?? field.of?.fields
      if (fields && field.type === 'composite') parents.push(field.title ?? field.name)
    }
    if (field?.type === 'composite') parents.pop()
    const level = field ? levelOfField(field) : 'error'
    return [{path: at, title: field?.title ?? field?.name ?? path, message: findingSentence(f, t), level, ...(parents.length ? {parents} : {}), group: field?.group}]
  })
}

// A field's level as lib/validation.ts reads its rules: warning / info if a rule says so.
function levelOfField(field: Field): Level {
  const rules = Array.isArray(field.validation) ? field.validation : field.validation ? [field.validation] : []
  const l = rules.find((r) => r.level)?.level
  return l === 'warning' || l === 'warn' ? 'warning' : l === 'info' ? 'info' : 'error'
}
