// The shape of a shared Vision query (lib/vision-shared.ts) as its document says it, kept
// apart from the server functions so it can be tested. Like a personal one
// (lib/vision-queries.ts) it keeps its params, the Params pane's JSON text; one shared
// before params were kept has none and reads as '{}'.

import type {SavedQuery} from './vision-queries'

export type SharedQuery = {key: string; title: string; query: string; params: string; perspective: string; dataset: string; savedAt: string; author: string | null; mine: boolean}

export type SharedDoc = {_id: string; _publishedId?: string; title?: string; query?: string; params?: string; perspective?: string; dataset?: string; savedAt?: string; authorEmail?: string | null}

export type SharedFields = Pick<SharedQuery, 'title' | 'query' | 'params' | 'perspective' | 'dataset'>

const text = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback)

/** A listed document as the saved-queries panel shows it; `me` is the signed-in editor's email. */
export const sharedFromDoc = (d: SharedDoc, me: string | null): SharedQuery => ({
  key: d._publishedId ?? d._id,
  title: text(d.title, ''),
  query: text(d.query, ''),
  params: text(d.params, '{}'),
  perspective: text(d.perspective, 'drafts'),
  dataset: text(d.dataset, ''),
  savedAt: text(d.savedAt, ''),
  author: d.authorEmail ?? null,
  mine: (d.authorEmail ?? null) === me,
})

/** The document a share creates; the author is the server's, never the page's. */
export const sharedDoc = (data: SharedFields, id: string, author: string | null, savedAt: string) => ({
  _id: id,
  title: data.title,
  query: data.query,
  params: text(data.params, '{}'),
  perspective: data.perspective,
  dataset: data.dataset,
  authorEmail: author,
  savedAt,
})

export type SharedChange = Partial<Pick<SharedQuery, 'title' | 'query' | 'params' | 'perspective' | 'dataset' | 'savedAt'>>
const CHANGEABLE = ['title', 'query', 'params', 'perspective', 'dataset', 'savedAt'] as const

/** What a rename or Sanity's "Update" may set: never the author. A title that trims to
 *  nothing keeps the old one, as renameQuery does for personal ones. */
export const sharedChange = (set: SharedChange): SharedChange =>
  Object.fromEntries(
    CHANGEABLE.filter((k) => typeof set[k] === 'string')
      .map((k) => [k, k === 'title' ? set[k]!.trim() : set[k]] as const)
      .filter(([k, v]) => k !== 'title' || v !== ''),
  )

/** Unshare, or "copy to personal": the personal query a shared one becomes, params and all. */
export const personalFromShared = (q: SharedQuery, key: string, savedAt: string): SavedQuery => ({
  key,
  title: q.title,
  query: q.query,
  params: q.params,
  perspective: q.perspective,
  dataset: q.dataset,
  savedAt,
})
