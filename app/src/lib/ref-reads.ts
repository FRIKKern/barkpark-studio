// task-e6973251dda4bd4d: a doc page's server render read what its panes reference one round
// trip after another: level 1 (what the open docs reference, the rows' subtitle refs), and
// only then the rows' preview paths (an image's asset, a subtitle two hops away), beside level 2.
// A preview path that crosses nothing level 1 reads needs nothing from it: those depths now
// start beside level 1. The first depth whose ids level 1 is reading waits for level 1 and is
// then worked out as before, so every depth asks for the same ids in the same batches as it
// did (never a request more, never an id twice). What a page shows, and the token each read
// uses, are as before: only the order moves.

/**
 * The rows' preview reads, one `load` per reference depth (lib/preview.ts loadRefs), begun
 * before level 1 (`first`) has landed: a depth naming an id level 1 is reading waits for it,
 * then names its ids again, with what level 1 read (as loadRefs did, after level 1). No `ids`
 * (level 1's could not be worked out): the first depth waits for it.
 */
export async function loadRefsBeside(refs: () => string[], loaded: (id: string) => boolean, load: (ids: string[]) => Promise<unknown>, first: {ids?: ReadonlySet<string>; done: Promise<unknown>}, hops: number) {
  const asked = new Set<string>()
  const fresh = () => [...new Set(refs())].filter((id) => !asked.has(id) && !loaded(id))
  let waited = false
  for (let depth = 0; depth < hops; depth++) {
    let ids = fresh()
    if (!waited && (!first.ids || ids.some((id) => first.ids!.has(id)))) {
      waited = true
      await first.done.catch(() => {})
      ids = fresh()
    }
    if (!ids.length) return
    for (const id of ids) asked.add(id)
    await load(ids)
  }
}

/**
 * The references a render follows: level 1, then level 2 on the docs level 1 read; the rows'
 * preview paths beside them (`previews` gets level 1's promise, to wait on where it must). Each
 * part's failure is its own (that preview shows its own state): the others still land.
 */
export async function followAtOnce<D>({level1, level2, previews}: {level1: () => Promise<D[]>; level2: (docs: D[]) => Promise<unknown>; previews: (level1: Promise<unknown>) => Promise<unknown>}): Promise<void> {
  const l1 = level1().catch(() => [] as D[])
  await Promise.all([l1.then(level2).catch(() => {}), previews(l1).catch(() => {})])
}
