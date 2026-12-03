import type {Ordering, Schema} from '../lib/data'
import {collate, type T} from '../lib/i18n'
import {english} from '../lib/search-filters'
import type {SearchSort} from '../lib/search-order'

// The search's order and type labels, which the search box draws before its filters
// row (recent searches): out of SearchFilters.tsx, which is a chunk of its own (Panels.tsx).

export type {SearchSort}
// Groups split by a divider, as Sanity's menu.
export const SORTS: [SearchSort, string][][] = [
  [['best', 'Best match']],
  [['createdAsc', 'Created: Oldest first'], ['createdDesc', 'Created: Newest first']],
  [['updatedAsc', 'Updated: Oldest first'], ['updatedDesc', 'Updated: Newest first']],
]
/** A type's own ordering (lib/search-order) reads as the list menu's "Sort by {field}". */
export function sortLabel(s: SearchSort, t: T = english, orderings: Ordering[] = []) {
  const own = orderings.find((o) => `ordering:${o.name}` === s)
  return own ? t('Sort by {field}', {field: own.title}) : t(SORTS.flat().find(([k]) => k === s)?.[1] ?? 'Best match')
}

/** Picked type titles, A–Z, cut to `chars` with "+N more" (Sanity's documentTypesTruncated). */
export function typesLabel(schemas: Schema[], types: string[], t: T = english, chars = 40) {
  if (!types.length) return t('All types')
  const titles = types.map((t) => schemas.find((s) => s.name === t)?.title ?? t).sort((a, b) => collate(a, b))
  const shown: string[] = []
  for (const t of titles) if (!shown.length || [...shown, t].join(', ').length <= chars) shown.push(t)
    else break
  const more = titles.length - shown.length
  return more ? t('{types} +{count} more', {types: shown.join(', '), count: more}) : shown.join(', ')
}
