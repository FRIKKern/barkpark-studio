import type {Ordering, Schema} from './data'

// Global search's order (J38): Sanity's fixed choices, and with exactly one type picked, that
// type's own orderings below a divider (`ordering:<name>`), as Sanity's search sort menu.

export type SearchSort = 'best' | 'createdAsc' | 'createdDesc' | 'updatedAsc' | 'updatedDesc' | `ordering:${string}`
export type OrderKey = {field: string; direction: 'asc' | 'desc'}

const FIXED: Record<string, OrderKey> = {
  // Best match: by score when there is a query (lib/text-search), else the dataset's own order, oldest first.
  best: {field: '_createdAt', direction: 'asc'},
  createdAsc: {field: '_createdAt', direction: 'asc'},
  createdDesc: {field: '_createdAt', direction: 'desc'},
  updatedAsc: {field: '_updatedAt', direction: 'asc'},
  updatedDesc: {field: '_updatedAt', direction: 'desc'},
}

/** The picked type's own orderings: only when exactly one type is picked. */
export const typeOrderings = (schemas: Schema[], types: string[]): Ordering[] =>
  types.length === 1 ? (schemas.find((s) => s.name === types[0])?.orderings ?? []) : []

/** The sort menu's extra group: the one picked type's orderings, as [sort, title]. */
export const orderingItems = (schemas: Schema[], types: string[]): [SearchSort, string][] =>
  typeOrderings(schemas, types).map((o) => [`ordering:${o.name}`, o.title])

/** The sort still on offer: a type's ordering falls back to best once the types no longer hold just that type. */
export const fitSort = (sort: SearchSort, schemas: Schema[], types: string[]): SearchSort =>
  !sort.startsWith('ordering:') || typeOrderings(schemas, types).some((o) => `ordering:${o.name}` === sort) ? sort : 'best'

/** The keys a sort orders by, first key first. */
export function sortKeys(sort: SearchSort, orderings: Ordering[] = []): OrderKey[] {
  if (!sort.startsWith('ordering:')) return [FIXED[sort] ?? FIXED.best!]
  return orderings.find((o) => `ordering:${o.name}` === sort)?.by ?? [FIXED.best!]
}

/** Barkpark's order expression: `a:asc,b:desc`. */
export const orderExpr = (keys: OrderKey[]) => keys.map((k) => `${k.field}:${k.direction}`).join(',')

/** An order expression back into its keys (a key without a direction is ascending). */
export const parseOrder = (order: string): OrderKey[] =>
  order.split(',').filter(Boolean).map((part) => {
    const [field = '', direction] = part.split(':')
    return {field, direction: direction === 'desc' ? 'desc' : 'asc'}
  })

/** Numbers by value, anything else as text through `collate`; a missing value is empty text. */
export const valueCompare = (collate: (a: string, b: string) => number) => (a: unknown, b: unknown) =>
  typeof a === 'number' && typeof b === 'number' ? a - b : collate(String(a ?? ''), String(b ?? ''))

const at = (doc: Record<string, unknown>, path: string) => path.split('.').reduce<unknown>((v, k) => (v as Record<string, unknown> | undefined)?.[k], doc)

/** Docs by every key in turn: the next key decides only a tie on the one before. */
export const compareBy =
  (keys: OrderKey[], cmp: (a: unknown, b: unknown) => number) =>
  (a: Record<string, unknown>, b: Record<string, unknown>) => {
    for (const k of keys) {
      const d = cmp(at(a, k.field), at(b, k.field))
      if (d) return k.direction === 'desc' ? -d : d
    }
    return 0
  }
