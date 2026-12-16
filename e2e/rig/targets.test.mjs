import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {test} from 'node:test'

test('Barkpark rig requests stop when the global 429 wrapper gives up', async (t) => {
  const env = process.env
  t.after(() => { process.env = env })
  process.env = {
    ...env,
    BARKPARK_URL: 'https://barkpark.test',
    BARKPARK_WORKSPACE: 'test',
    BARKPARK_PROJECT: 'test',
    BARKPARK_DATASET: 'test',
    BARKPARK_TOKEN: 'test',
  }

  let rateLimitedMethod = 'POST'
  const fetch = t.mock.method(globalThis, 'fetch', async (_url, init) =>
    (init?.method ?? 'GET') === rateLimitedMethod
      ? new Response('rate limited', {status: 429, headers: {'retry-after': '60'}})
      : new Response(null, {status: 204}),
  )
  // 60 s is beyond the wrapper's budget. Advance any accidental inner wait immediately.
  t.mock.method(globalThis, 'setTimeout', (callback) => queueMicrotask(callback))

  // Load the real rig wrapper without importing the browser runner in the unit job.
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '@playwright/test') return {url: 'data:text/javascript,export const test = {}', shortCircuit: true}
      if (specifier === './seed-asset-cache') return nextResolve('./seed-asset-cache.ts', context)
      return nextResolve(specifier, context)
    },
  })
  const {bpMutate, bpRemove} = await import('./targets.ts').finally(() => hooks.deregister())

  await t.test('bpMutate with no mutations resolves without a request', async () => {
    await bpMutate([])
    assert.equal(fetch.mock.callCount(), 0)
  })

  await t.test('bpSend makes one fetch for a rate-limited batch', async () => {
    await assert.rejects(bpMutate([{delete: {id: 'scratch', type: 'post'}}]), /429/)
    assert.equal(fetch.mock.callCount(), 1)
  })

  await t.test('bpRead makes one fetch per rate-limited perspective', async () => {
    rateLimitedMethod = 'GET'
    fetch.mock.resetCalls()
    await assert.rejects(bpRemove('scratch', 'post', 1), /429/)
    const perspectives = fetch.mock.calls
      .filter(({arguments: [, init]}) => init?.method !== 'POST')
      .map(({arguments: [url]}) => new URL(url).searchParams.get('perspective'))
      .sort()
    assert.deepEqual(perspectives, ['drafts', 'published'])
  })
})

// barkpark#26579: t.versions read …/doc/<dataset>/post/<id>, so a draft of any other type
// read as "no draft" and a `toBeUndefined()` on it passed whatever was written.
test('Barkpark t.versions reports both versions of a doc of any type', async (t) => {
  const env = process.env
  t.after(() => { process.env = env })
  process.env = {...env, BARKPARK_URL: 'https://barkpark.test', BARKPARK_WORKSPACE: 'ws', BARKPARK_PROJECT: 'pr', BARKPARK_DATASET: 'ds', BARKPARK_TOKEN: 'test'}

  // A fake Barkpark holding rows as it stores them (a draft is `drafts.<id>`), answering both
  // the typed read (…/v1/data/doc/ds/<type>/<id>?perspective=…) and the by-id read
  // (…/v1/data/doc/ds/<id>,drafts.<id>?perspective=raw).
  const rows = [
    {_id: 'author-ada', _type: 'author', name: 'Ada Lovelace'},
    {_id: 'drafts.author-ada', _type: 'author', name: 'Ada King'},
    {_id: 'drafts.note-02', _type: 'note', title: 'Note two edited'},
    {_id: 'note-02', _type: 'note', title: 'Note two'},
    {_id: 'post-07', _type: 'post', title: 'Post seven'},
    {_id: 'drafts.fieldTypes-x', _type: 'fieldTypes', title: 'Field types draft'},
  ]
  const json = (status, body) => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}})
  t.mock.method(globalThis, 'fetch', async (url) => {
    const u = new URL(url)
    const parts = u.pathname.split('/').map(decodeURIComponent)
    assert.deepEqual(parts.slice(0, 9), ['', 'w', 'ws', 'p', 'pr', 'v1', 'data', 'doc', 'ds'], u.pathname)
    const perspective = u.searchParams.get('perspective')
    if (parts.length === 10) {
      const ids = parts[9].split(',')
      assert.equal(perspective, 'raw')
      return json(200, {documents: rows.filter((r) => ids.includes(r._id)), omitted: []})
    }
    const [type, id] = parts.slice(9)
    const published = rows.find((r) => r._id === id && r._type === type)
    const draft = rows.find((r) => r._id === `drafts.${id}` && r._type === type)
    const doc = perspective === 'drafts' ? (draft ? {...draft, _id: id, _draft: true} : published && {...published, _draft: false}) : published
    return doc ? json(200, {result: doc}) : json(404, {error: {code: 'not_found'}})
  })

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '@playwright/test') return {url: 'data:text/javascript,export const test = {}', shortCircuit: true}
      if (specifier === './seed-asset-cache') return nextResolve('./seed-asset-cache.ts', context)
      return nextResolve(specifier, context)
    },
  })
  const {target} = await import('./targets.ts').finally(() => hooks.deregister())

  for (const project of ['studio', 'desk']) {
    const rig = target({project: {name: project}})
    await t.test(`${project}: a draft of a non-post doc is seen`, async () => {
      assert.deepEqual(await rig.versions('note-02'), {draft: 'Note two edited', published: 'Note two'})
      assert.deepEqual(await rig.versions('fieldTypes-x'), {draft: 'Field types draft', published: undefined})
    })
    await t.test(`${project}: a version without a title still counts as there`, async () => {
      assert.deepEqual(await rig.versions('author-ada'), {draft: '', published: ''})
    })
    await t.test(`${project}: posts read as before, and a missing doc has neither`, async () => {
      assert.deepEqual(await rig.versions('post-07'), {draft: undefined, published: 'Post seven'})
      assert.deepEqual(await rig.versions('nope'), {draft: undefined, published: undefined})
      assert.equal(await rig.publishedTitle('note-02'), 'Note two')
    })
  }
})
