import {test} from 'node:test'
import assert from 'node:assert/strict'
import {canPublishNow, publishPhases, PUBLISHED_MS, type PhaseClock} from './publish-phase.ts'

/** A fake clock: timers run only when the test moves time on. */
function fakeClock() {
  let now = 0
  let next = 0
  const timers = new Map<number, {at: number; fn: () => void}>()
  const clock: PhaseClock = {
    set: (fn, ms) => (timers.set(++next, {at: now + ms, fn}), next),
    clear: (id) => void timers.delete(id as number),
  }
  const tick = (ms: number) => {
    now += ms
    for (const [id, t] of [...timers]) if (t.at <= now) (timers.delete(id), t.fn())
  }
  return {clock, tick, pending: () => timers.size}
}

test('publish phase: publishing, published, then idle after the timeout', () => {
  const {clock, tick, pending} = fakeClock()
  const p = publishPhases(clock)
  let told = 0
  p.subscribe(() => told++)
  assert.equal(p.phase('d1'), 'idle')
  p.start('d1')
  assert.equal(p.phase('d1'), 'publishing')
  p.finish('d1', true)
  assert.equal(p.phase('d1'), 'published')
  assert.equal(p.phase('d2'), 'idle', 'another document')
  tick(PUBLISHED_MS - 1)
  assert.equal(p.phase('d1'), 'published', 'still, just before the timeout')
  tick(1)
  assert.equal(p.phase('d1'), 'idle')
  assert.equal(pending(), 0)
  assert.equal(told, 3, 'publishing, published, idle')
})

test('publish phase: an edit cuts published short, and only published', () => {
  const {clock, tick, pending} = fakeClock()
  const p = publishPhases(clock)
  p.start('d1')
  p.edited('d1')
  assert.equal(p.phase('d1'), 'publishing', 'an edit mid-publish leaves it running')
  p.finish('d1', true)
  tick(500)
  p.edited('d1')
  assert.equal(p.phase('d1'), 'idle')
  assert.equal(pending(), 0, 'the timer went with it')
  tick(PUBLISHED_MS)
  assert.equal(p.phase('d1'), 'idle')
})

test('publish phase: a publish that did not land goes back to idle, and a late finish changes nothing', () => {
  const {clock, pending} = fakeClock()
  const p = publishPhases(clock)
  p.start('d1')
  p.finish('d1', false)
  assert.equal(p.phase('d1'), 'idle')
  assert.equal(pending(), 0)
  p.finish('d1', true)
  assert.equal(p.phase('d1'), 'idle', 'no publish was running')
})

test('publish phase: a second publish while published starts over with a fresh timeout', () => {
  const {clock, tick} = fakeClock()
  const p = publishPhases(clock)
  p.start('d1')
  p.finish('d1', true)
  tick(PUBLISHED_MS - 500)
  p.start('d1')
  p.finish('d1', true)
  tick(1000)
  assert.equal(p.phase('d1'), 'published', 'the first timer is gone')
  tick(PUBLISHED_MS)
  assert.equal(p.phase('d1'), 'idle')
})

test('publish phase: track runs the publish, passes its error on and ends idle', async () => {
  const {clock} = fakeClock()
  const p = publishPhases(clock)
  const seen: string[] = []
  await p.track('d1', async () => (seen.push(p.phase('d1')), true))
  assert.deepEqual(seen, ['publishing'])
  assert.equal(p.phase('d1'), 'published')
  await p.track('d2', async () => false)
  assert.equal(p.phase('d2'), 'idle', 'a rule stopped it')
  await assert.rejects(
    p.track('d3', async () => {
      throw new Error('refused')
    }),
    /refused/,
  )
  assert.equal(p.phase('d3'), 'idle')
})

test('canPublishNow: the Publish button and Ctrl+Alt+P need the right, an idle phase and no paused schedule', () => {
  const ready = {canPublish: true, phase: 'idle' as const, paused: false}
  assert.equal(canPublishNow(ready), true)
  assert.equal(canPublishNow({...ready, canPublish: false}), false)
  assert.equal(canPublishNow({...ready, phase: 'publishing'}), false)
  assert.equal(canPublishNow({...ready, phase: 'published'}), false)
  assert.equal(canPublishNow({...ready, paused: true}), false)
})
