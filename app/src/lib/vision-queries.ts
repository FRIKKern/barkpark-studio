// J37, Vision's saved queries, as Sanity keeps them: personal ones, per editor, on the
// server (Barkpark prefs, lib/prefs.ts), so they follow the editor to another browser.
// Each remembers its query, params (the Params pane's JSON text), perspective and dataset.
// Shared ones: lib/vision-shared.ts.

export type SavedQuery = {key: string; title: string; query: string; params: string; perspective: string; dataset: string; savedAt: string}
/** What makes two saved queries the same one. No params reads as '{}'. */
export type QueryState = Pick<SavedQuery, 'query' | 'perspective' | 'dataset'> & {params?: string}

export const QUERIES_PREF = 'vision-queries'

/** The Params pane, empty: what a saved query's '{}' (no params) fills it with. */
export const NO_PARAMS = '{\n  \n}'
/** The Params pane's text for a picked saved query, personal or shared. */
export const paneParams = (params: string) => (params.trim() === '{}' ? NO_PARAMS : params)

// This browser's copy, where the server keeps no prefs (shared sign-in), in the pref's shape.
const LOCAL = 'bp-vision-queries'
export function readLocalQueries(): unknown {
  try {
    return JSON.parse(localStorage.getItem(LOCAL) ?? 'null')
  } catch {
    return null
  }
}
/** The last one gone: nothing left behind. False when this browser can't keep it. */
export function writeLocalQueries(list: SavedQuery[]): boolean {
  try {
    if (list.length) localStorage.setItem(LOCAL, JSON.stringify({queries: list}))
    else localStorage.removeItem(LOCAL)
    return true
  } catch {
    return false
  }
}

const text = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback)

/** The stored list, whatever the pref holds (none, or an older shape: an empty list). An entry
 *  another client wrote without a title, params, perspective, dataset or time (saved before params
 *  were kept) gets them filled in, so the list and its search never meet a missing one: the query
 *  stands in for the title, and no params is '{}'. */
export function readQueries(value: unknown): SavedQuery[] {
  const list = (value as {queries?: unknown} | null)?.queries
  if (!Array.isArray(list)) return []
  return list
    .filter((q): q is Record<string, unknown> & {key: string; query: string} => !!q && typeof q.key === 'string' && typeof q.query === 'string')
    .map((q) => ({
      ...q,
      title: text(q.title, q.query),
      params: text(q.params, '{}'),
      perspective: text(q.perspective, ''),
      dataset: text(q.dataset, ''),
      savedAt: text(q.savedAt, new Date(0).toISOString()),
    }))
}

// Params as JSON says them, so an empty pane, '{}' and other spacing are the same params.
const paramsKey = (params = '') => {
  const t = params.trim()
  if (!t) return '{}'
  try {
    return JSON.stringify(JSON.parse(t))
  } catch {
    return t
  }
}
const same = (a: QueryState, b: QueryState) =>
  a.query.trim() === b.query.trim() && paramsKey(a.params) === paramsKey(b.params) && a.perspective === b.perspective && a.dataset === b.dataset

/** The saved query this one already is, if any (Sanity: "Query already saved"). */
export const findSaved = <T extends QueryState>(list: T[], q: QueryState) => list.find((s) => same(s, q))

/** Newest first, as Sanity lists them. */
export const addQuery = (list: SavedQuery[], q: SavedQuery) => [q, ...list]
export const renameQuery = (list: SavedQuery[], key: string, title: string) => list.map((q) => (q.key === key ? {...q, title: title.trim() || q.title} : q))
/** Sanity's "Update": the saved one takes the query being edited, saved now. */
export const updateQuery = (list: SavedQuery[], key: string, q: Pick<SavedQuery, 'query' | 'params' | 'perspective' | 'dataset'>, savedAt: string) =>
  list.map((s) => (s.key === key ? {...s, query: q.query, params: q.params, perspective: q.perspective, dataset: q.dataset, savedAt} : s))
export const deleteQuery = (list: SavedQuery[], key: string) => list.filter((q) => q.key !== key)
/** A search over titles (Sanity's "Search queries"). */
export const searchQueries = (list: SavedQuery[], text: string) => list.filter((q) => q.title.toLowerCase().includes(text.trim().toLowerCase()))
