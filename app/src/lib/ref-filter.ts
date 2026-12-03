// A reference field's filter (Sanity's `options.filter`) in either of its two forms:
// Barkpark's query terms ({field: {op: value}}; op '' is `filter[field]=value`), or
// Sanity's GROQ string with its `filterParams` (`filter: 'name != $skip'`), which
// Barkpark's own schema check takes since #23451 and its picker applies the same way:
// search as before, then keep the hits `*[_id in $bpCandidateIds && (<filter>)]`.
// Pure, so node's tests load it.

import {conditionKey, sanityPath, type PathSegment} from './conditions.ts'

export type QueryRefFilter = Record<string, Record<string, string>>
export type GroqRefFilter = {groq: string; params: Record<string, unknown>}
export type RefFilter = QueryRefFilter | GroqRefFilter

export const isGroqFilter = (f: RefFilter | undefined): f is GroqRefFilter => typeof (f as GroqRefFilter | undefined)?.groq === 'string'

/** A field's (or an array item's) `options` → its filter, either form; none when it has none. */
export function refFilterOf(options: unknown): RefFilter | undefined {
  const o = options && typeof options === 'object' && !Array.isArray(options) ? (options as {filter?: unknown; filterParams?: unknown}) : undefined
  if (typeof o?.filter === 'string') {
    const groq = o.filter.trim()
    const params = o.filterParams && typeof o.filterParams === 'object' && !Array.isArray(o.filterParams) ? (o.filterParams as Record<string, unknown>) : {}
    return groq ? {groq, params} : undefined
  }
  return o?.filter && typeof o.filter === 'object' && !Array.isArray(o.filter) ? (o.filter as QueryRefFilter) : undefined
}

/** What a studio config's reference filter is asked with (Sanity's filter callback's, plus `value` and `path`). */
export type RefFilterContext = {document: Record<string, unknown>; parent: unknown; value: unknown; path: PathSegment[]}
/**
 * Sanity's `filter: ({document, parent}) => ({filter, params})`, from the studio config's
 * `form.referenceFilters`: a GROQ filter that follows the open document; `undefined`, none.
 */
export type ReferenceFilter = (context: RefFilterContext) => {filter: string; params?: Record<string, unknown>} | undefined

const told = new Set<string>()
const tell = (msg: string) => told.has(msg) || (told.add(msg), console.error(msg))

/**
 * The config's filter for the reference at `path` in a `type` document, asked of the document as
 * it is: keyed as `form.conditions` (`post.author`; array items left out, `post.links.author`),
 * else by the exact path. It wins over the schema's filter; none (no entry, an answer with no
 * filter, a callback that throws or returns a Promise) leaves the schema's. A param left
 * `undefined` (`document.category?._ref` before one is picked) goes as null.
 */
export function configRefFilter(filters: Record<string, ReferenceFilter> | undefined, type: string, path: string, at: {document: Record<string, unknown>; parent?: unknown; value: unknown}): GroqRefFilter | undefined {
  const key = conditionKey(type, path)
  const fn = filters?.[key] ?? filters?.[`${type}.${path}`]
  if (typeof fn !== 'function') return undefined
  let out: unknown
  try {
    out = fn({document: at.document, parent: at.parent ?? at.document, value: at.value, path: sanityPath(path)})
  } catch (err) {
    tell(`An error occurred while running form.referenceFilters['${key}']: ${(err as Error)?.message ?? err}`)
    return undefined
  }
  if (out && typeof (out as {then?: unknown}).then === 'function') {
    tell(`form.referenceFilters['${key}'] returned a Promise; only a filter returned at once is used.`)
    return undefined
  }
  const r = out as {filter?: unknown; params?: unknown} | undefined
  const groq = typeof r?.filter === 'string' ? r.filter.trim() : ''
  if (!groq) return undefined
  const given = r!.params && typeof r!.params === 'object' && !Array.isArray(r!.params) ? (r!.params as Record<string, unknown>) : {}
  return {groq, params: Object.fromEntries(Object.entries(given).map(([k, v]) => [k, v === undefined ? null : v]))}
}

/** The query-string terms of a filter (none for a GROQ one: that runs as a second read). */
export const refFilterParams = (filter: RefFilter | undefined) =>
  isGroqFilter(filter)
    ? ''
    : Object.entries(filter ?? {})
        .flatMap(([field, ops]) => Object.entries(ops).map(([op, v]) => `&filter[${encodeURIComponent(field)}]${op ? `[${encodeURIComponent(op)}]` : ''}=${encodeURIComponent(v)}`))
        .join('')

/** The GROQ read that keeps the candidates a GROQ filter matches (Sanity's params as `$name` = JSON). */
export function groqKeepPath(dataset: string, filter: GroqRefFilter, ids: string[]): string {
  const qs = new URLSearchParams({query: `*[_id in $bpCandidateIds && (${filter.groq})]._id`})
  for (const [k, v] of Object.entries(filter.params)) qs.set(`$${k}`, JSON.stringify(v))
  qs.set('$bpCandidateIds', JSON.stringify(ids))
  qs.set('perspective', 'raw')
  return `/v2025-02-19/data/query/${dataset}?${qs}`
}

/**
 * Every doc of `types` that references one of `ids`, in any field: Sanity's
 * `boost(references($__refIds), 5)` makes each a search hit (lib/data fetchTextSearch).
 */
export function referencingPath(dataset: string, types: string[], ids: string[]): string {
  const qs = new URLSearchParams({query: '*[_type in $types && references($ids)]{_id, _type}', perspective: 'raw'})
  qs.set('$types', JSON.stringify(types))
  qs.set('$ids', JSON.stringify(ids))
  return `/v2025-02-19/data/query/${dataset}?${qs}`
}
