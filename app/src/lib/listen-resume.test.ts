// task-fe195c533c697cdb: live-hub.spec 'the upstream cut mid-write' failed on CI when the
// resumed stream ended right after Barkpark's welcome. The welcome (its newest id) had moved
// the hub's resume point past the frames it was about to replay, so the next attempt asked
// for nothing and the write in the gap never came.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {onFrame, resumeAt, startOver, type Cursor} from './listen-resume.ts'

// The hub's frames in order, as dispatch() sees them.
const run = (held: string | null, frames: [event: string, id: string | null][]) => frames.reduce((at, [event, id]) => resumeAt(at, event, id), held)

test('a resume cut between the welcome and its replay asks again from where it was', () => {
  // Heard up to 100; writes 101-103 land while the stream is down. The next stream welcomes
  // at 103 and ends before replaying them: the attempt after must still send 100.
  assert.equal(run('100', [['welcome', '103']]), '100')
  // The replay that does come moves it on frame by frame.
  assert.equal(run('100', [['welcome', '103'], ['mutation', '101'], ['mutation', '102']]), '102')
  assert.equal(run('100', [['welcome', '103'], ['mutation', '101'], ['mutation', '102'], ['mutation', '103']]), '103')
})

test('a first stream starts at the welcome, so a cut before any write still has a place to resume', () => {
  assert.equal(run(null, [['welcome', '57']]), '57')
  assert.equal(run(null, [['welcome', null]]), null) // an empty log: nothing to resume at yet
})

test('a welcome below the held id (the log started over) is taken', () => {
  assert.equal(run('900', [['welcome', '12']]), '12')
})

test('frames without an id leave it as it was', () => {
  assert.equal(run('100', [['ping', null], ['disconnect', null]]), '100')
})

// task-841150c4bcdb89f3 (Barkpark #27401, after #36610): `welcome` names the event log
// (`eventLogId`) and one `replay-finished` frame, with no id line, carries the newest id the
// replay read (`lastEventId`), even when this reader could see none of the writes in it.
const welcome = (id: string | null, eventLogId?: string): Frame => ['welcome', id, JSON.stringify(eventLogId ? {type: 'welcome', eventLogId} : {type: 'welcome'})]
const finished = (lastEventId: number | null): Frame => ['replay-finished', null, JSON.stringify({type: 'replay-finished', lastEventId})]
const mutation = (id: string): Frame => ['mutation', id, '{}']
type Frame = [event: string, id: string | null, data: string]
const stream = (held: Cursor, frames: Frame[]) => frames.reduce((s, [event, id, data]) => onFrame(s.cursor, event, id, data), {cursor: held, restart: false} as ReturnType<typeof onFrame>)

test('a reader who cannot read some writes resumes, three times over, from where the last replay ended', () => {
  const LOG = '7b0c4f0e-0000-4000-8000-000000000001'
  // First stream: the head is 100, the hub has read nothing yet.
  let at = stream({at: null, log: null}, [welcome('100', LOG), finished(100)]).cursor
  assert.deepEqual(at, {at: '100', log: LOG})
  // Writes 101-110 land while the stream is down, none of them readable by this person: the
  // replay sends nothing, and the frame that ends it says it read up to 110.
  at = stream(at, [welcome('110', LOG), finished(110)]).cursor
  assert.equal(at.at, '110') // before: still 100, so 101-110 were scanned again on every reconnect
  // 111-115 land: 112 readable, the rest hidden.
  at = stream(at, [welcome('115', LOG), mutation('112'), finished(115)]).cursor
  assert.equal(at.at, '115')
  // 116-120, all hidden again.
  at = stream(at, [welcome('120', LOG), finished(120)]).cursor
  assert.equal(at.at, '120')
})

test('a replay-finished with no id read (an empty log) leaves the resume point where it was', () => {
  assert.deepEqual(stream({at: null, log: null}, [welcome(null, 'L'), finished(null)]).cursor, {at: null, log: 'L'})
  assert.equal(stream({at: '40', log: 'L'}, [welcome('40', 'L'), finished(null)]).cursor.at, '40')
})

test('another event log on the welcome starts the hub over at its head, and says so once', () => {
  const s = onFrame({at: '900', log: 'old'}, 'welcome', '950', JSON.stringify({type: 'welcome', eventLogId: 'new'}))
  assert.deepEqual(s, {cursor: {at: '950', log: 'new', stale: true}, restart: true})
  // An empty new log: nothing to resume at.
  assert.deepEqual(onFrame({at: '900', log: 'old'}, 'welcome', null, JSON.stringify({eventLogId: 'new'})).cursor, {at: null, log: 'new', stale: true})
  // The same log again is a plain resume, as before.
  assert.deepEqual(onFrame({at: '900', log: 'old'}, 'welcome', '950', JSON.stringify({eventLogId: 'old'})), {cursor: {at: '900', log: 'old'}, restart: false})
  // The first log the hub hears is no change.
  assert.equal(onFrame({at: null, log: null}, 'welcome', '950', JSON.stringify({eventLogId: 'old'})).restart, false)
})

test('starting over empties the buffer and tells every open page to read again', () => {
  const sent: string[] = []
  const hub = {buffer: [{id: 900}, {id: 901}], knownFrom: 850 as number | null, lastFrameFor: new Map([['post-1', 1]]), subscribers: new Set([{send: (f: string) => sent.push(f)}, {send: (f: string) => sent.push(f)}])}
  startOver(hub)
  assert.deepEqual(hub.buffer, [])
  assert.equal(hub.knownFrom, null)
  assert.equal(hub.lastFrameFor.size, 0)
  assert.deepEqual(sent, ['event: reset\ndata: {}\n\n', 'event: reset\ndata: {}\n\n'])
})

test('a Barkpark that sends neither the log nor replay-finished moves the resume point as before', () => {
  const frames: [string, string | null][] = [['welcome', '103'], ['mutation', '101'], ['ping', null], ['welcome', '12'], ['mutation', '13']]
  for (const held of [null, '100', '900']) {
    let s: ReturnType<typeof onFrame> = {cursor: {at: held, log: null}, restart: false}
    let old = held
    for (const [event, id] of frames) {
      s = onFrame(s.cursor, event, id, event === 'welcome' ? '{}' : '')
      old = resumeAt(old, event, id)
      assert.equal(s.cursor.at, old)
      assert.equal(s.cursor.log, null)
      assert.equal(s.restart, false)
    }
  }
})

test("after another event log, that stream's replay-finished does not bring the old log's id back", () => {
  // Resumed at 900 on the old log; the new log welcomes at 12. Its replay after 900 reads
  // nothing, so Barkpark ends it with the cursor sent: 900. Taking it would skip 13-899.
  const s = stream({at: '900', log: 'old'}, [welcome('12', 'new'), finished(900)])
  assert.equal(s.cursor.at, '12')
  assert.equal(s.cursor.log, 'new')
  // An empty new log: nothing to resume at.
  assert.equal(stream({at: '900', log: 'old'}, [welcome(null, 'new'), finished(900)]).cursor.at, null)
  // Frames the new log does replay still move it; the next stream's replay-finished counts again.
  assert.equal(stream({at: '900', log: 'old'}, [welcome('1000', 'new'), mutation('950'), finished(1000)]).cursor.at, '950')
  assert.equal(stream({at: '900', log: 'old'}, [welcome('12', 'new'), finished(900), welcome('20', 'new'), finished(20)]).cursor.at, '20')
})
