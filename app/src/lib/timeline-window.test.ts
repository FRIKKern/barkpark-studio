// J16: one author's edits fold only within Sanity's 5-minute chunk window.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {timeline, type Revision} from './timeline.ts'

let n = 0
const edit = (timestamp: string, actorId = 'a'): Revision => ({id: `r${++n}`, action: 'update', status: 'draft', timestamp, actorId, author: actorId})
const rows = (revs: Revision[]) => timeline(revs).map((e) => [e.label, e.count, e.revision.timestamp])

test('edits hours apart are separate entries; edits minutes apart fold', () => {
  // newest first
  const revs = [edit('2026-10-08T15:00:00Z'), edit('2026-10-08T12:02:00Z'), edit('2026-10-08T12:00:00Z')]
  assert.deepEqual(rows(revs), [
    ['Edited', 1, '2026-10-08T15:00:00Z'],
    ['Edited', 2, '2026-10-08T12:02:00Z'],
  ])
})

test('two edits 1 s apart stay one entry', () => {
  assert.deepEqual(rows([edit('2026-10-08T12:00:01Z'), edit('2026-10-08T12:00:00Z')]), [['Edited', 2, '2026-10-08T12:00:01Z']])
})

test('the window runs edit to edit, so a steady session longer than 5 minutes stays one entry', () => {
  const revs = [edit('2026-10-08T12:12:00Z'), edit('2026-10-08T12:08:00Z'), edit('2026-10-08T12:04:00Z'), edit('2026-10-08T12:00:00Z')]
  assert.deepEqual(rows(revs), [['Edited', 4, '2026-10-08T12:12:00Z']])
})
