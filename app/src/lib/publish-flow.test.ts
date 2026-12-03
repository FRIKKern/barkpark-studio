// The footer's Publish button: Publishing…, Published for a few seconds, then Publish (lib/publish-flow.ts).
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createPublishFlow, PUBLISHED_MS} from './publish-flow.ts'

test('publishing while it runs, published once it lands, idle after the timeout', async (t) => {
  t.mock.timers.enable({apis: ['setTimeout']})
  const flow = createPublishFlow()
  let seen = 0
  flow.subscribe(() => seen++)
  let land!: (done: boolean) => void
  const running = flow.run('post-1', () => new Promise<boolean>((r) => (land = r)))
  assert.equal(flow.phaseOf('post-1'), 'publishing')
  assert.equal(flow.phaseOf('post-2'), 'idle', 'another document is not touched')
  land(true)
  assert.equal(await running, true)
  assert.equal(flow.phaseOf('post-1'), 'published')
  t.mock.timers.tick(PUBLISHED_MS - 1)
  assert.equal(flow.phaseOf('post-1'), 'published')
  t.mock.timers.tick(1)
  assert.equal(flow.phaseOf('post-1'), 'idle')
  assert.equal(seen, 3, 'publishing, published, idle: one notice each')
  t.mock.timers.reset()
})

test('an edit cuts published short; an edit while publishing leaves it running', async (t) => {
  t.mock.timers.enable({apis: ['setTimeout']})
  const flow = createPublishFlow()
  let land!: (done: boolean) => void
  const running = flow.run('post-1', () => new Promise<boolean>((r) => (land = r)))
  flow.edited('post-1')
  assert.equal(flow.phaseOf('post-1'), 'publishing')
  land(true)
  await running
  t.mock.timers.tick(1000)
  flow.edited('post-1')
  assert.equal(flow.phaseOf('post-1'), 'idle')
  // The cut timer is gone: a new publish's "Published" keeps its whole time.
  await flow.run('post-1', async () => true)
  t.mock.timers.tick(PUBLISHED_MS - 1)
  assert.equal(flow.phaseOf('post-1'), 'published')
  t.mock.timers.reset()
})

test('a publish a rule stops, or one that fails, goes back to idle', async () => {
  const flow = createPublishFlow()
  assert.equal(await flow.run('post-1', async () => false), false)
  assert.equal(flow.phaseOf('post-1'), 'idle')
  await assert.rejects(
    flow.run('post-1', async () => {
      throw new Error('Slug is already in use')
    }),
    /Slug is already in use/,
  )
  assert.equal(flow.phaseOf('post-1'), 'idle')
})
