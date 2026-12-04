import type {SearchFilter} from './search-filters'

// Recent searches, Sanity's: the last five opened searches (query, types and
// filters), newest first, kept per editor on Barkpark (lib/prefs) so they follow
// them to another browser; this browser's copy shows at once and stands in when
// Barkpark can't keep them.
export type Recent = {query: string; types: string[]; filters: Omit<SearchFilter, 'id'>[]}
export const RECENT = 'bp-recent-searches'
export const RECENT_PREF = 'studio.search.recent'
const MAX = 5

// One stored entry, as the dialog draws it: an older studio kept a bare query string, another tab
// may have kept an object with only some of the parts; anything else (null, a number) is dropped.
const entry = (r: unknown): Recent | null => {
  if (typeof r === 'string') return {query: r, types: [], filters: []}
  if (!r || typeof r !== 'object') return null
  const {query, types, filters} = r as Record<string, unknown>
  if (typeof query !== 'string') return null
  return {
    query,
    types: Array.isArray(types) ? types.filter((t): t is string => typeof t === 'string') : [],
    filters: Array.isArray(filters)
      ? filters.filter((f): f is Recent['filters'][number] => !!f && typeof f === 'object' && typeof f.field === 'string' && typeof f.op === 'string')
      : [],
  }
}

/** Two searches are one when query, types (in any order) and filters match. */
export function same(a: Recent, b: Recent) {
  const types = new Set(a.types)
  return a.query === b.query && types.size === new Set(b.types).size && b.types.every((t) => types.has(t)) && JSON.stringify(a.filters) === JSON.stringify(b.filters)
}

/** A stored list made safe: well-formed entries, each search once (the first, newest, stays), at most five. */
export function recentList(raw: unknown): Recent[] {
  if (!Array.isArray(raw)) return []
  const out: Recent[] = []
  for (const r of raw.map(entry)) if (r && !out.some((x) => same(x, r))) out.push(r)
  return out.slice(0, MAX)
}

export const readRecent = (): Recent[] => {
  try {
    return recentList(JSON.parse(localStorage.getItem(RECENT) ?? '[]'))
  } catch {
    return []
  }
}

// Barkpark keeps a JSON object per key: the list rides as {searches: [...]}.
export const fromPref = (v: unknown): Recent[] | null => {
  const list = (v as {searches?: unknown} | null)?.searches
  return Array.isArray(list) ? recentList(list) : null
}

/** The search moves to the top; the same search further down goes. */
export const addRecent = (list: Recent[], r: Recent) => [r, ...list.filter((x) => !same(x, r))].slice(0, MAX)
