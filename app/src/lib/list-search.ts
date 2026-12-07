// J41's list search over a whole type, not just the rows loaded. Barkpark's full-text
// search matches ANY word, newest first; the list wants docs with EVERY word (the pane
// filters for that). So it keeps the rarest word's matches: they hold them all.
//
// Each distinct word is searched once, at the list's size, in one round of at most
// SEARCH_CONCURRENCY at a time (task-c5198a445f6dfc62). It used to ask every word for its
// count (limit 1), wait, then search the rarest word again: one more call and one more
// round trip. A search's count does not depend on its limit, so the rarest word and its
// documents (newest first) are the same as before.

/** One Barkpark search: the type's matches for `q`, newest first, from `offset` on, and how many there are. */
export type Search<T> = (q: string, limit: number, offset?: number) => Promise<{documents: T[]; count: number}>

/** Searches in flight at once for one list search: a long query costs a token at most this many slots. */
export const SEARCH_CONCURRENCY = 4

/** The most matches of the rarest word a filtered list's search reads: past these it stops,
 *  so a common word costs at most this many matches' worth of pages. */
export const KEEP_WORK = 1000

/** The documents the list filters: the rarest word's matches, up to `limit`. A filtered list
 *  (Featured posts, a child list) passes `keep`: it gets those matches a page at a time and
 *  returns the ones the list's filter holds, so the search covers the whole filtered list, as
 *  Sanity's. A kept match older than the first page is found too: the next pages of the rarest
 *  word go to `keep` until the list's page is full, the matches run out or KEEP_WORK is read. */
export async function listSearch<T>(q: string, limit: number, search: Search<T>, keep?: (docs: T[]) => Promise<T[]>): Promise<T[]> {
  const {term, documents, count} = await rarest(q, limit, search)
  if (!keep) return documents
  const kept = await keep(documents)
  let offset = documents.length
  while (kept.length < limit && offset < Math.min(count, KEEP_WORK)) {
    const page = (await search(term, limit, offset)).documents
    if (!page.length) break
    kept.push(...(await keep(page)))
    offset += page.length
  }
  return kept.slice(0, limit)
}

async function rarest<T>(q: string, limit: number, search: Search<T>): Promise<{term: string; documents: T[]; count: number}> {
  // Barkpark's search ignores case, so 'Fox fox' is one word: searched once, as first typed.
  const seen = new Set<string>()
  const terms = q.split(/\s+/).filter((w) => {
    const key = w.toLowerCase()
    if (!w || seen.has(key)) return false
    seen.add(key)
    return true
  })
  if (terms.length <= 1) return {term: terms[0] ?? '', ...(await search(terms[0] ?? '', limit))}
  const results = new Array<{documents: T[]; count: number}>(terms.length)
  let next = 0
  const worker = async () => {
    while (next < terms.length) {
      const i = next++
      results[i] = await search(terms[i]!, limit)
    }
  }
  await Promise.all(Array.from({length: Math.min(SEARCH_CONCURRENCY, terms.length)}, worker))
  // The first word with the fewest matches, as before.
  let best = 0
  for (let i = 1; i < results.length; i++) if (results[i]!.count < results[best]!.count) best = i
  return {term: terms[best]!, ...results[best]!}
}

/** One Barkpark list search's path, in the list's perspective: the Published perspective
 *  searches published documents, as Sanity's list search follows the selected perspective. */
export function listSearchPath(dataset: string, type: string, q: string, limit: number, perspective: 'drafts' | 'published', offset = 0): string {
  return `/v1/data/search/${dataset}?q=${encodeURIComponent(q)}&type=${encodeURIComponent(type)}&limit=${limit}${offset ? `&offset=${offset}` : ''}&perspective=${perspective}`
}
