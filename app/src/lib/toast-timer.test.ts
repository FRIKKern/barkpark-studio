// A toast stays while held (hover, focus, open Details) and closes after the time left: WCAG 2.2.1.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {toastTimers, type Clock} from './toast-timer.ts'

function fakeClock() {
  let now = 0
  let seq = 0
  const due = new Map<number, {at: number; fn: () => void}>()
  const clock: Clock = {
    now: () => now,
    set: (fn, ms) => (due.set(++seq, {at: now + ms, fn}), seq),
    clear: (h) => void due.delete(h as number),
  }
  const tick = (ms: number) => {
    const end = now + ms
    for (;;) {
      const first = [...due].filter(([, d]) => d.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
      if (!first) break
      due.delete(first[0])
      now = first[1].at
      first[1].fn()
    }
    now = end
  }
  return {clock, tick}
}

test('a toast nobody holds closes when its time is up', () => {
  const {clock, tick} = fakeClock()
  const gone: number[] = []
  const timers = toastTimers((id) => gone.push(id), clock)
  timers.start(1, 5000)
  tick(4999)
  assert.deepEqual(gone, [])
  tick(1)
  assert.deepEqual(gone, [1])
})

test('pause holds the toast past its time; resume finishes only the rest', () => {
  const {clock, tick} = fakeClock()
  const gone: number[] = []
  const timers = toastTimers((id) => gone.push(id), clock)
  timers.start(1, 5000)
  tick(2000)
  assert.equal(timers.pause(1, 'hover'), 3000, 'pause returns the time left')
  assert.equal(timers.paused(1), true)
  tick(60_000)
  assert.deepEqual(gone, [], 'held: still up a minute later')
  assert.equal(timers.resume(1, 'hover'), 3000, 'resume returns the time left')
  assert.equal(timers.paused(1), false)
  tick(2999)
  assert.deepEqual(gone, [])
  tick(1)
  assert.deepEqual(gone, [1], 'closes after the rest')
})

test('every reason must let go: an open Details keeps it while the pointer leaves', () => {
  const {clock, tick} = fakeClock()
  const gone: number[] = []
  const timers = toastTimers((id) => gone.push(id), clock)
  timers.start(1, 5000)
  tick(1000)
  timers.pause(1, 'hover')
  timers.pause(1, 'details')
  tick(500)
  assert.equal(timers.resume(1, 'hover'), 4000)
  assert.equal(timers.paused(1), true, 'Details still open')
  tick(10_000)
  assert.deepEqual(gone, [])
  timers.resume(1, 'details')
  tick(4000)
  assert.deepEqual(gone, [1])
})

test('a held reason given twice, or let go of without holding, changes nothing', () => {
  const {clock, tick} = fakeClock()
  const gone: number[] = []
  const timers = toastTimers((id) => gone.push(id), clock)
  timers.start(1, 5000)
  assert.equal(timers.resume(1, 'focus'), 5000, 'not held: keeps running')
  tick(1000)
  timers.pause(1, 'focus')
  tick(1000)
  assert.equal(timers.pause(1, 'focus'), 4000, 'time left is not counted down twice')
  timers.resume(1, 'focus')
  tick(4000)
  assert.deepEqual(gone, [1])
})

test('a replaced key clears its timer: the old toast never fires, the new one runs in full', () => {
  const {clock, tick} = fakeClock()
  const gone: number[] = []
  const timers = toastTimers((id) => gone.push(id), clock)
  timers.start(1, 5000)
  tick(3000)
  timers.clear(1)
  timers.start(2, 5000)
  tick(4999)
  assert.deepEqual(gone, [], 'neither fired: the old timer was cleared')
  tick(1)
  assert.deepEqual(gone, [2])
  assert.equal(timers.pause(1, 'hover'), undefined, 'a cleared toast has no timer to hold')
  assert.equal(timers.resume(1, 'hover'), undefined)
})

test('starting the same toast again restarts its timer instead of running two', () => {
  const {clock, tick} = fakeClock()
  const gone: number[] = []
  const timers = toastTimers((id) => gone.push(id), clock)
  timers.start(1, 5000)
  tick(4000)
  timers.start(1, 5000)
  tick(4999)
  assert.deepEqual(gone, [])
  tick(1)
  assert.deepEqual(gone, [1], 'fired once')
})
