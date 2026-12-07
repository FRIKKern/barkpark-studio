/**
 * What the History inspector shows (QUALITY F9), as Sanity's: a loading row until the
 * timeline's rows arrive, an error with Retry when the read fails, else the list.
 * `fresh`: the rows were read since the panel opened (a warm cache may miss the publish
 * just made, so its rows wait for the fresh read: still loading, not an empty list).
 */
export type HistoryView = 'loading' | 'error' | 'empty' | 'list'

export function historyView({isPending, error, entries, fresh}: {isPending: boolean; error: unknown; entries: number; fresh: boolean}): HistoryView {
  if (error) return 'error'
  if (isPending || !fresh) return 'loading'
  return entries ? 'list' : 'empty'
}
