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
