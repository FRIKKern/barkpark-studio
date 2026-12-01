import assert from 'node:assert/strict'
import {test} from 'node:test'
import {ANY, followAtOnce, readsOnce} from './ref-reads.ts'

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
 * an answer per request the test gives when it chooses. `cache` is the render's client.
 */
function fakeBarkpark() {
  const requests: string[][] = []
  const pending: {ids: string[]; answer: (found: Record<string, unknown>) => void; fail: (e: unknown) => void}[] = []
  const cache = new Map<string, unknown>()
  let inFlight = 0
  let most = 0
  const read = (ids: string[]) => {
    requests.push(ids)
    most = Math.max(most, ++inFlight)
    const d = deferred<Record<string, unknown>>()
    pending.push({ids, answer: d.answer, fail: d.fail})
    return d.promise.then(
      (found) => {
        inFlight--
        for (const id of ids) cache.set(id, found[id] ?? null)
      },
      (e) => {
        inFlight--
        throw e
      },
    )
  }
  return {requests, pending, cache, read, most: () => most, has: (id: string) => cache.get(id) !== undefined && cache.get(id) !== null}
}

test("the rows' preview reads start beside level 1, not after it; level 2 still follows level 1", async () => {
  const bp = fakeBarkpark()
  const once = readsOnce()
  const log: string[] = []
  const done = followAtOnce({
    level1: async () => (await once('category', ['category-1'], bp.read, bp.has), log.push('level 1'), [{_id: 'category-1'}]),
    level2: async (docs) => (await once('post', docs.map(() => 'post-01'), bp.read, bp.has), log.push('level 2')),
    previews: async () => (await once(ANY, ['image-ada'], bp.read, bp.has), log.push('previews')),
  })
  await tick()
  assert.deepEqual(bp.requests, [['category-1'], ['image-ada']], 'both asked before either answers')
  assert.equal(bp.most(), 2, 'two reads running at once: they overlap')
  bp.pending[1].answer({'image-ada': {_id: 'image-ada'}})
  await tick()
  assert.deepEqual(log, ['previews'], 'the previews land without waiting on level 1')
  bp.pending[0].answer({'category-1': {_id: 'category-1'}})
  await tick()
  assert.deepEqual(bp.requests[2], ['post-01'], 'level 2 asks once level 1 has answered')
  bp.pending[2].answer({'post-01': {_id: 'post-01'}})
  await done
  assert.deepEqual(log, ['previews', 'level 1', 'level 2'])
})

test('an id asked for while a read of it runs is read once: the later ask waits on it', async () => {
  const bp = fakeBarkpark()
  const once = readsOnce()
  const level1 = once('author', ['author-ada', 'author-alan'], bp.read, bp.has)
  const previews = once(ANY, ['author-ada', 'image-ada'], bp.read, bp.has)
  await tick()
  assert.deepEqual(bp.requests, [['author-ada', 'author-alan'], ['image-ada']], 'author-ada is not asked again')
  bp.pending[0].answer({'author-ada': {_id: 'author-ada'}, 'author-alan': {_id: 'author-alan'}})
  bp.pending[1].answer({'image-ada': {_id: 'image-ada'}})
  await Promise.all([level1, previews])
  assert.equal(bp.requests.length, 2, 'three ids, two requests')
  assert.ok(bp.has('author-ada') && bp.has('image-ada'))
})

test('a typed read does not wait on a read under other types (that one can miss what it finds)', async () => {
  const bp = fakeBarkpark()
  const once = readsOnce()
  void once('category', ['x'], bp.read, bp.has)
  void once('author', ['x'], bp.read, bp.has)
  await tick()
  assert.deepEqual(bp.requests, [['x'], ['x']])
})

test('a read that finds nothing where the waiting ask looks: that ask reads the id itself', async () => {
  const bp = fakeBarkpark()
  const once = readsOnce()
  void once('category', ['x'], bp.read, bp.has)
  const any = once(ANY, ['x'], bp.read, bp.has)
  await tick()
  assert.equal(bp.requests.length, 1, 'the any-type ask waits on the typed read')
  bp.pending[0].answer({})
  await tick()
  assert.equal(bp.requests.length, 2, 'not found as a category: read again, of any type')
  bp.pending[1].answer({x: {_id: 'x', _type: 'author'}})
  await any
  assert.ok(bp.has('x'))
})

test('one read failing: its own ask fails, an ask waiting on it reads for itself, the other parts still land', async () => {
  const bp = fakeBarkpark()
  const once = readsOnce()
  const log: string[] = []
  const done = followAtOnce({
    level1: async () => (await once('author', ['author-ada'], bp.read, bp.has), log.push('level 1'), [{_id: 'author-ada'}]),
    level2: async (docs) => log.push(`level 2 on ${docs.length}`),
    previews: async () => (await once(ANY, ['author-ada', 'image-ada'], bp.read, bp.has), log.push('previews')),
  })
  await tick()
  assert.deepEqual(bp.requests, [['author-ada'], ['image-ada']])
  bp.pending[0].fail(new Error('Barkpark → 503'))
  await tick()
  assert.deepEqual(log, ['level 2 on 0'], 'level 1 failed: level 2 follows nothing, as before')
  bp.pending[1].answer({'image-ada': {_id: 'image-ada'}})
  await tick()
  assert.deepEqual(bp.requests[2], ['author-ada'], 'the preview asks for the id the failed read left unread')
  bp.pending[2].answer({'author-ada': {_id: 'author-ada'}})
  await done
  assert.deepEqual(log, ['level 2 on 0', 'previews'])
  assert.ok(bp.has('author-ada') && bp.has('image-ada'))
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
