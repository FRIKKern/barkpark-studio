// J61: a site page's main document, as Sanity's defineDocuments. A route (or a list of them)
// names its params with `:name`; the document is found in one of four ways:
//
//   {route: '/', type: 'home'}                              no params: the type's single document
//   {route: '/authors/:id', type: 'author'}                 the doc whose id is the param
//   {route: '/posts/:slug', type: 'post', field: 'slug'}    the doc whose field (or field.current) is it
//   {route: '/:lang/posts/:slug', filter: '_type == "post" && slug.current == $slug'}
//                                                           Sanity's GROQ filter, every route param a $param
//
// Pure, so node's tests load it.

export type MainDocument = {
  route: string | string[]
  /** The id and field forms: the document's type. */
  type?: string
  /** The field form: the field holding the param (a string, or a slug's `current`). */
  field?: string
  /** Sanity's form: a GROQ filter over the route's params. */
  filter?: string
  /** Sanity's `params`: more $params for the filter (a route param of the same name wins). */
  params?: Record<string, unknown>
}

export type RouteHit = {route: MainDocument; params: Record<string, string>}

/** A GROQ read of the matching documents: `*[(<filter>)]{_id, _type}` with these $params. */
export type MainDocumentGroq = {filter: string; params: Record<string, unknown>}

export type MainDocumentLookup =
  | {type: string; id: string}
  | {type: string; field: string; value: string; groq: MainDocumentGroq}
  | {groq: MainDocumentGroq}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const FIELD = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/

/** A route's pattern and its param names, in order (`/:lang/posts/:slug` → lang, slug). */
export function routePattern(route: string): {re: RegExp; names: string[]} {
  const names: string[] = []
  const body = route
    .split(/(:[A-Za-z_][A-Za-z0-9_]*)/)
    .map((part) => (part.startsWith(':') && NAME.test(part.slice(1)) ? (names.push(part.slice(1)), '([^/]+)') : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    .join('')
  return {re: new RegExp(`^${body.replace(/\/$/, '')}/?$`), names}
}

/** The first route that matches `path` (its pathname), with every param it names. */
export function matchRoute(routes: MainDocument[], path: string): RouteHit | undefined {
  for (const route of routes) {
    for (const r of Array.isArray(route.route) ? route.route : [route.route]) {
      const {re, names} = routePattern(r)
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

/** The param that names the document: the one called as the field (or `id`), else the last. */
function valueParam(params: Record<string, string>, name: string | undefined): string | undefined {
  if (name && name in params) return params[name]
  const values = Object.values(params)
  return values[values.length - 1]
}

/** How to find a hit's document; undefined when its config can find none (no type, a bad field name). */
export function mainDocumentLookup(hit: RouteHit): MainDocumentLookup | undefined {
  const {route, params} = hit
  if (typeof route.filter === 'string' && route.filter.trim()) return {groq: {filter: route.filter.trim(), params: {...route.params, ...params}}}
  if (!route.type) return undefined
  // Sanity's singleton form: a route with no params finds the one document of its type.
  if (!Object.keys(params).length) return {groq: {filter: '_type == $bpType', params: {bpType: route.type}}}
  const value = valueParam(params, route.field ?? 'id')
  if (value === undefined) return undefined
  if (!route.field) return {type: route.type, id: value}
  if (!FIELD.test(route.field)) return undefined
  // A plain field is read by the list query; a slug ({_type: 'slug', current}) by its `current`.
  return {type: route.type, field: route.field, value, groq: {filter: `_type == $bpType && ${route.field}.current == $bpValue`, params: {bpType: route.type, bpValue: value}}}
}
