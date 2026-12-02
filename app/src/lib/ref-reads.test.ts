import assert from 'node:assert/strict'
import {test} from 'node:test'
import {followAtOnce, loadRefsBeside} from './ref-reads.ts'

/** A read whose answer the test gives when it chooses. */
const deferred = <T,>() => {
  let answer!: (v: T) => void
  let fail!: (e: unknown) => void
  const promise = new Promise<T>((r, f) => ((answer = r), (fail = f)))
  return {promise, answer, fail}
}
const tick = () => new Promise((r) => setImmediate(r))

/**
 * A fake Barkpark: each request's ids, how many run at once (and the most that ever did), and
 * an answer per request the test gives when it chooses. `docs` is what it holds; `cache` the
 * render's client (null: asked, not there).
 */
function fakeBarkpark(docs: Record<string, {refs?: string[]}>) {
  const requests: string[][] = []
  const pending: {answer: () => void; fail: (e: unknown) => void}[] = []
  const cache = new Map<string, {refs?: string[]} | null>()
  let inFlight = 0
  let most = 0
  const read = (ids: string[]) => {
    requests.push(ids)
    most = Math.max(most, ++inFlight)
    const d = deferred<void>()
    pending.push({answer: () => d.answer(), fail: d.fail})
    return d.promise.then(
      () => {
        inFlight--
        for (const id of ids) cache.set(id, docs[id] ?? null)
      },
      (e) => {
        inFlight--
        throw e
      },
    )
  }
  /** The ids a path from each row crosses so far: each row's refs, then theirs, up to the first one not read. */
  const refsFrom = (rows: string[][]) => () =>
    rows.flatMap((path) => {
      const out: string[] = []
      for (let at: string[] | undefined = path; at?.length; ) {
        const id = at[0]!
        out.push(id)
        const doc = cache.get(id)
        if (!doc) break
        at = doc.refs
      }
      return out
    })
  return {requests, pending, cache, read, refsFrom, most: () => most, loaded: (id: string) => cache.has(id)}
}

test("a preview path crossing nothing level 1 reads starts beside it: two reads at once, and the preview lands first", async () => {
  // /structure/author;author-ada: level 1 reads ada's expertise; the rows' media cross their image assets.
  const bp = fakeBarkpark({'category-1': {}, 'image-ada': {}})
  const log: string[] = []
  const done = followAtOnce({
    level1: async () => (await bp.read(['category-1']), log.push('level 1'), ['category-1']),
    level2: async () => log.push('level 2'),
    previews: (l1) => loadRefsBeside(bp.refsFrom([['image-ada']]), bp.loaded, bp.read, {ids: new Set(['category-1']), done: l1}, 5).then(() => log.push('previews')),
  })
  await tick()
  assert.deepEqual(bp.requests, [['category-1'], ['image-ada']], 'both asked before either answers')
  assert.equal(bp.most(), 2, 'the reads overlap')
  bp.pending[1].answer()
  await tick()
  assert.deepEqual(log, ['previews'], 'the previews land without waiting on level 1')
  bp.pending[0].answer()
  await done
  assert.deepEqual(log, ['previews', 'level 1', 'level 2'])
})

test('a depth naming an id level 1 reads waits for it, then asks what it would have after level 1: same batches, no id twice', async () => {
  // A post list: subtitle author.expertise.title (level 1 reads the authors), media the image.
  const docs = {'author-ada': {refs: ['category-1']}, 'category-1': {}, 'image-1': {}}
  const bp = fakeBarkpark(docs)
  const level1 = deferred<void>()
  const l1 = level1.promise.then(() => bp.read(['author-ada']))
  const previews = loadRefsBeside(bp.refsFrom([['author-ada'], ['image-1']]), bp.loaded, bp.read, {ids: new Set(['author-ada']), done: l1}, 5)
  await tick()
  assert.deepEqual(bp.requests, [], 'the first depth names author-ada: it waits for level 1')
  level1.answer()
  await tick()
  bp.pending[0].answer()
  await tick()
  assert.deepEqual(bp.requests, [['author-ada'], ['category-1', 'image-1']], "one batch for the depth, crossing what level 1 read, as before; author-ada not asked again")
  bp.pending[1].answer()
  await previews
  assert.equal(bp.requests.length, 2)
})

test('the same batches as reading the previews after level 1, for a deeper path too', async () => {
  const docs = {'image-1': {refs: ['author-ada']}, 'author-ada': {refs: ['category-1']}, 'category-1': {}}
  // After level 1 (the old order): the batches a preview read asks for.
  const after = fakeBarkpark(docs)
  after.cache.set('author-ada', docs['author-ada'])
  const old = loadRefsBeside(after.refsFrom([['image-1']]), after.loaded, after.read, {ids: new Set(), done: Promise.resolve()}, 5)
  for (let i = 0; i < 5; i++) await tick(), after.pending[i]?.answer()
  await old
  // Beside level 1: depth 0 goes at once; depth 1 names author-ada, which level 1 reads: it waits.
  const beside = fakeBarkpark(docs)
  const level1 = deferred<void>()
  const run = loadRefsBeside(beside.refsFrom([['image-1']]), beside.loaded, beside.read, {ids: new Set(['author-ada']), done: level1.promise}, 5)
  await tick()
  beside.pending[0].answer()
  await tick()
  assert.equal(beside.requests.length, 1, 'waiting on level 1')
  beside.cache.set('author-ada', docs['author-ada'])
  level1.answer()
  for (let i = 1; i < 5; i++) await tick(), beside.pending[i]?.answer()
  await run
  assert.deepEqual(beside.requests, after.requests, 'never a request more')
})

test('level 1 failing: level 2 follows nothing and the previews still land, asking for what level 1 left unread', async () => {
  const bp = fakeBarkpark({'author-ada': {}})
  const log: string[] = []
  await Promise.all([
    followAtOnce({
      level1: async () => (await bp.read(['author-ada']), ['author-ada']),
      level2: async (docs) => log.push(`level 2 on ${docs.length}`),
      previews: (l1) => loadRefsBeside(bp.refsFrom([['author-ada']]), bp.loaded, bp.read, {ids: new Set(['author-ada']), done: l1}, 5).then(() => log.push('previews')),
    }),
    (async () => {
      await tick()
      bp.pending[0].fail(new Error('Barkpark → 503'))
      await tick()
      assert.deepEqual(bp.requests, [['author-ada'], ['author-ada']], 'the preview reads it itself, once level 1 has failed')
      bp.pending[1].answer()
    })(),
  ])
  assert.deepEqual(log, ['level 2 on 0', 'previews'])
})

test("level 1's ids unknown (its walk threw): the first depth waits for level 1, as before", async () => {
  const bp = fakeBarkpark({'image-1': {}})
  const level1 = deferred<void>()
  const run = loadRefsBeside(bp.refsFrom([['image-1']]), bp.loaded, bp.read, {done: level1.promise}, 5)
  await tick()
  assert.deepEqual(bp.requests, [], 'nothing asked before level 1 has settled')
  level1.fail(new Error('TypeError: not iterable'))
  await tick()
  assert.deepEqual(bp.requests, [['image-1']])
  bp.pending[0].answer()
  await run
})

test('a preview part that throws does not hold level 1 and 2, nor fail the render', async () => {
  const log: string[] = []
  await followAtOnce({
    level1: async () => (log.push('level 1'), ['a']),
    level2: async () => log.push('level 2'),
    previews: async () => {
      throw new Error('Barkpark → 500')
    },
  })
  assert.deepEqual(log, ['level 1', 'level 2'])
})
