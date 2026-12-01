// task-e6973251dda4bd4d: a doc page's server render read what its panes reference one round
// trip after another: level 1 (what the open docs reference, the rows' subtitle refs), and
// only then the rows' preview paths (an image's asset, a subtitle two hops away), which need
// nothing level 1 reads. Now those start beside level 1; level 2 (the subtitles of what level
// 1 read) still follows it. An id both ask for is read once: the later ask waits on the read
// already running (readsOnce), and reads the id itself only when that read left it unread.
// What a page shows, and the token it is read with, are as before: only the order moves.

/** A read of any type (`ensureAnyDocs`); others are typed, named by their types (`post,author`). */
export const ANY = '*'

/**
 * One render's document reads by id. `once(kind, ids, read, has)` reads now the ids no read it
 * waits on is running for; for the others it waits on that read, then reads those `has` still
 * lacks (it failed, or found nothing where this ask looks). A read of any type waits on every
 * read; a typed read only on one of its own types or of any type (a read under other types can
 * miss what this one would find). A read that fails rejects its own ask only: an ask waiting on
 * it reads for itself.
 */
export function readsOnce() {
  const running = new Map<string, {kind: string; settled: Promise<void>}[]>()
  const waits = (mine: string, theirs: string) => mine === ANY || theirs === ANY || mine === theirs
  return async (kind: string, ids: string[], read: (ids: string[]) => Promise<unknown>, has: (id: string) => boolean): Promise<void> => {
    const unique = [...new Set(ids)]
    const on = (id: string) => (running.get(id) ?? []).filter((r) => waits(kind, r.kind)).map((r) => r.settled)
    const theirs = unique.filter((id) => on(id).length)
    const mine = unique.filter((id) => !on(id).length)
    const own = mine.length ? read(mine) : undefined
    if (own) {
      const settled = own.then(() => {}, () => {})
      for (const id of mine) running.set(id, [...(running.get(id) ?? []), {kind, settled}])
    }
    await Promise.all([own, ...theirs.flatMap(on)])
    const left = theirs.filter((id) => !has(id))
    if (left.length) await read(left)
  }
}
export type ReadsOnce = ReturnType<typeof readsOnce>

/**
 * The references a render follows: level 1, then level 2 on the docs level 1 read; the rows'
 * preview paths beside both, not after level 1. Each part's failure is its own (that preview
 * shows its own state): the others still land.
 */
export async function followAtOnce<D>({level1, level2, previews}: {level1: () => Promise<D[]>; level2: (docs: D[]) => Promise<unknown>; previews: () => Promise<unknown>}): Promise<void> {
  await Promise.all([
    level1()
      .catch(() => [] as D[])
      .then(level2)
      .catch(() => {}),
    previews().catch(() => {}),
  ])
}
