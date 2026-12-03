// J40: the schedules list as the studio reads it.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {FAILED_FALLBACK, mergeSchedules, readPage, readSchedules, rescheduleSteps, rowActions, scheduleState} from './schedule-read.ts'

const row = (status: string) => ({_id: `s-${status}`, documentId: 'post-01', type: 'post', publishAt: '2026-10-20T08:00:00Z', status})

test('schedules: a Barkpark without the route offers no Schedule; with it, the pending one', () => {
  assert.deepEqual(readSchedules(404, {error: {code: 'not_found'}}), {supported: false, schedule: null})
  assert.deepEqual(readSchedules(200, {result: {schedules: []}}), {supported: true, schedule: null})
  assert.equal(readSchedules(200, {result: {schedules: [row('cancelled'), row('scheduled')]}}).schedule?._id, 's-scheduled')
  // Paused (Pause to edit) counts when nothing is pending; cancelled and finished ones never do.
  assert.equal(readSchedules(200, {result: {schedules: [row('paused'), row('published')]}}).schedule?.status, 'paused')
  assert.equal(readSchedules(200, {result: {schedules: [row('paused'), row('scheduled')]}}).schedule?.status, 'scheduled')
  assert.equal(readSchedules(200, {result: {schedules: [row('cancelled'), row('missed')]}}).schedule, null)
  assert.throws(() => readSchedules(500, null), /Could not read the schedule \(500\)/)
})

test('schedules: the Releases list keeps pending and paused ones when status=all is full', () => {
  const full = Array.from({length: 500}, (_, i) => ({...row('cancelled'), _id: `c-${i}`}))
  const merged = mergeSchedules([row('scheduled')], [row('paused')], [...full, row('scheduled')])
  assert.equal(merged.length, 502)
  assert.deepEqual(merged.slice(0, 2).map((s) => s.status), ['scheduled', 'paused'])
})

test('schedules: a paging Barkpark names the next page; an older one offers none', () => {
  const rows = [row('cancelled'), row('published')]
  assert.deepEqual(readPage({result: {schedules: rows, page: {limit: 500, offset: 0, hasMore: true, nextOffset: 500}}}), {schedules: rows, next: 500})
  assert.deepEqual(readPage({result: {schedules: rows, page: {limit: 500, offset: 500, hasMore: false, nextOffset: null}}}), {schedules: rows, next: null})
  // Before barkpark#23803: no page, no Load more.
  assert.deepEqual(readPage({result: {schedules: rows}}), {schedules: rows, next: null})
  assert.deepEqual(readPage(null), {schedules: [], next: null})
})

test('schedules: a failed publish is critical and says why; others are plain', () => {
  const failed = (reason?: string | null) => ({...row('failed'), reason})
  assert.deepEqual(scheduleState(failed('the draft changed after it was scheduled')), {label: 'Failed', tone: 'critical', reason: 'The draft changed after it was scheduled'})
  // No reason, or only spaces: Sanity's words.
  assert.deepEqual(scheduleState(failed()), {label: 'Failed', tone: 'critical', reason: FAILED_FALLBACK})
  assert.deepEqual(scheduleState(failed(null)).reason, FAILED_FALLBACK)
  assert.deepEqual(scheduleState(failed('  ')).reason, FAILED_FALLBACK)
  // A JSON error is read as words by the reader it is given (edits.ts reasonOf in the studio).
  const plain = (msg: string) => (msg.startsWith('{') ? (JSON.parse(msg) as {error: {message: string}}).error.message : undefined)
  assert.equal(scheduleState(failed('{"error":{"message":"Title is required."}}'), plain).reason, 'Title is required.')
  assert.equal(scheduleState(failed('{:timeout, 5000}'), () => undefined).reason, '{:timeout, 5000}')
  assert.deepEqual(scheduleState({...row('cancelled'), reason: 'cancelled by an editor'}), {label: 'Deleted', tone: 'default', reason: null})
  assert.deepEqual(scheduleState(row('completed')), {label: 'Published', tone: 'default', reason: null})
  assert.deepEqual(scheduleState(row('missed')), {label: 'missed', tone: 'default', reason: null})
})

test('schedules: Edit schedule resumes a paused one at the new time, pauses an active one first', () => {
  assert.deepEqual(rescheduleSteps('paused'), ['resume'])
  assert.deepEqual(rescheduleSteps('scheduled'), ['pause', 'resume'])
  // Never a delete: the schedule is kept and only its time moves.
  for (const status of ['scheduled', 'paused']) assert.ok(!rescheduleSteps(status)!.includes('delete' as never))
  // Finished, failed or deleted ones have nothing to move.
  for (const status of ['completed', 'published', 'cancelled', 'failed', 'missed']) assert.equal(rescheduleSteps(status), null)
})

test("schedules: a Releases row whose document is gone offers Delete schedule only", () => {
  assert.deepEqual(rowActions('active', 'missing'), ['delete'])
  assert.deepEqual(rowActions('paused', 'missing'), ['delete'])
  // Its document still there: the full menu (Pause to edit only while active).
  assert.deepEqual(rowActions('active', 'found'), ['publish', 'edit', 'pause', 'delete'])
  assert.deepEqual(rowActions('paused', 'found'), ['publish', 'edit', 'delete'])
  // Still reading, or finished: no menu.
  assert.deepEqual(rowActions('active', 'loading'), [])
  assert.deepEqual(rowActions('archived', 'missing'), [])
  assert.deepEqual(rowActions('archived', 'found'), [])
})
