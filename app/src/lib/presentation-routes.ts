// J61: a site page's main document, as Sanity's defineDocuments. A route (or a list of them)
// names its params with `:name`; the document is found in one of four ways:
//
//   {route: '/', type: 'home'}                              no params: the type's single document
//   {route: '/authors/:id', type: 'author'}                 the doc whose id is the param
//   {route: '/posts/:slug', type: 'post', field: 'slug'}    the doc whose field (or field.current) is it
//   {route: '/:lang/posts/:slug', filter: '_type == "post" && slug.current == $slug'}
//                                                           Sanity's GROQ filter, every route param a $param
//   {route: '/:lang/p/:slug', resolve: ({params}) => ({filter: 'slug.current == $s', params: {s: params.slug}})}
//                                                           Sanity's resolve; filter and params may be functions too
//
// Pure, so node's tests load it.

/** Sanity's DocumentResolverContext: what a resolve, filter or params function is called with. */
export type DocumentResolverContext = {origin: string | undefined | null; params: Record<string, string>; path: string}

export type MainDocument = {
  route: string | string[]
  /** The id and field forms: the document's type. */
  type?: string
  /** The field form: the field holding the param (a string, or a slug's `current`). */
  field?: string
  /** Sanity's form: a GROQ filter over the route's params, or a function giving one. */
  filter?: string | ((ctx: DocumentResolverContext) => string)
  /** Sanity's `params`: more $params for the filter (a route param of the same name wins). */
  params?: Record<string, unknown> | ((ctx: DocumentResolverContext) => Record<string, unknown>)
  /** Sanity's resolve: the filter and its params from the context; undefined finds nothing. */
  resolve?: (ctx: DocumentResolverContext) => {filter: string; params?: Record<string, unknown>} | undefined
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

const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** Sanity's function forms (resolve, a filter or params function), asked with the context; undefined when
 *  they give nothing, throw or give an empty filter. */
function resolved(route: MainDocument, ctx: DocumentResolverContext): MainDocumentLookup | undefined {
  try {
    if (route.resolve) {
      const r = route.resolve(ctx)
      const filter = typeof r?.filter === 'string' ? r.filter.trim() : ''
      return filter ? {groq: {filter, params: {...record(r?.params)}}} : undefined
    }
    const f = typeof route.filter === 'function' ? route.filter(ctx) : route.filter
    const filter = typeof f === 'string' ? f.trim() : ''
    if (!filter) return undefined
    const more = typeof route.params === 'function' ? route.params(ctx) : route.params
    return {groq: {filter, params: {...record(more), ...ctx.params}}}
  } catch {
    return undefined
  }
}

/** How to find a hit's document; undefined when its config can find none (no type, a bad field name).
 *  `at` is the page Sanity's resolve, filter and params functions are told about. */
export function mainDocumentLookup(hit: RouteHit, at: {path?: string; origin?: string | null} = {}): MainDocumentLookup | undefined {
  const {route, params} = hit
  if (route.resolve || typeof route.filter === 'function' || route.filter?.trim()) return resolved(route, {origin: at.origin, params, path: at.path ?? ''})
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
