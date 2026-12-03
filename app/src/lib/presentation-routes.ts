// J61: a site page's main document, from the config's routes (Sanity's defineDocuments).
// A route is a pattern (`/:lang/posts/:slug`) or a list of them; every `:param` is read.
// Two forms name the document:
//   {route, type, field}  the `type` document whose `field` (a string, or a slug's
//                         `field.current`) is the route's param of that name (else its last)
//   {route, type}         the `type` document whose id is the route's `:id` (else its last param)
//   {route, filter}       Sanity's GROQ filter, every route param a `$param`
//                         (`_type == "post" && slug.current == $slug`), with `params` added
// Pure, so node's tests load it; lib/data.ts runs the GROQ read.

export type MainDocument = {route: string | string[]} & ({type: string; field?: string; filter?: undefined} | {filter: string; params?: Record<string, unknown>; type?: undefined; field?: undefined})

export type RouteHit = {route: MainDocument; params: Record<string, string>}

/** How the panel finds the document: by its id, or one GROQ read (rows of `{_id, _type}`). */
export type MainDocumentRead = {kind: 'id'; type: string; id: string} | {kind: 'groq'; query: string; params: Record<string, unknown>}

const PARAM = /:([A-Za-z_]\w*)/g
const FIELD = /^[A-Za-z_]\w*(\.[A-Za-z_]\w*)*$/

/** A route pattern as a RegExp and its params' names, in order. */
export function routePattern(route: string): {re: RegExp; names: string[]} {
  const names = [...route.matchAll(PARAM)].map((m) => m[1]!)
  const source = route
    .split(PARAM)
    .map((part, i) => (i % 2 ? '([^/]+)' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    .join('')
  return {re: new RegExp(`^${source.replace(/\/$/, '')}/?$`), names}
}

/** The first route (and the first of a route's patterns) that matches `path`, with every param. */
export function matchRoute(routes: MainDocument[], path: string): RouteHit | undefined {
  for (const route of routes) {
    for (const pattern of [route.route].flat()) {
      const {re, names} = routePattern(pattern)
      const m = re.exec(path)
      if (!m) continue
      const params: Record<string, string> = {}
      names.forEach((name, i) => {
        try {
          params[name] = decodeURIComponent(m[i + 1] ?? '')
        } catch {
          params[name] = m[i + 1] ?? ''
        }
      })
      return {route, params}
    }
  }
}

/** The param a `{type, field}` route reads: the one named as the field, else the last. */
function valueOf(params: Record<string, string>, name: string): string | undefined {
  return params[name] ?? Object.values(params).at(-1)
}

/** The read that finds a hit's document; none when the route cannot name one (no param, a bad field). */
export function mainDocumentRead(hit: RouteHit): MainDocumentRead | undefined {
  const {route, params} = hit
  if (route.filter !== undefined) {
    const filter = route.filter.trim()
    if (!filter) return undefined
    return {kind: 'groq', query: `*[${filter}] | order(_updatedAt desc)[0...10]{_id, _type}`, params: {...route.params, ...params}}
  }
  if (!route.field) {
    const id = valueOf(params, 'id')
    return id ? {kind: 'id', type: route.type, id} : undefined
  }
  const value = valueOf(params, route.field.split('.')[0]!)
  if (value === undefined || !FIELD.test(route.field)) return undefined
  const f = route.field
  return {kind: 'groq', query: `*[_type == $type && (${f} == $value || ${f}.current == $value)] | order(_updatedAt desc)[0...10]{_id, _type}`, params: {type: route.type, value}}
}

/** The GROQ read's answer (raw perspective) as the document to open: a draft is its document; a release's version is not the page's. */
export function mainDocumentOf(rows: unknown): {type: string; id: string} | undefined {
  if (!Array.isArray(rows)) return undefined
  for (const row of rows as {_id?: unknown; _type?: unknown}[]) {
    if (typeof row?._id !== 'string' || typeof row._type !== 'string' || row._id.startsWith('versions.')) continue
    return {type: row._type, id: row._id.replace(/^drafts\./, '')}
  }
}
