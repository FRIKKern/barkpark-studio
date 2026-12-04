import assert from 'node:assert/strict'
import {test} from 'node:test'
import {parseDeskPanes, startsAt, type DeskNode} from './desk.ts'

const root: DeskNode = {id: 'root', type: 'list', items: [{id: 'featured-posts', type: 'document_type_list', typeName: 'post'}]}

test('a broken escape after a desk list opens the list and keeps the doc id as typed', () => {
  const panes = parseDeskPanes('featured-posts;a%E0', root)
  assert.deepEqual(panes.slice(0, 2), [{kind: 'types'}, {kind: 'list', type: 'post', node: 'featured-posts'}])
  assert.equal(panes.length, 3)
  assert.equal(panes[2]!.kind, 'doc')
  assert.equal((panes[2] as {id: string}).id, 'a%E0')
})

test('a broken escape in the first segment starts at no studio item and does not throw', () => {
  const items: DeskNode[] = [{id: 'x', type: 'list', items: []}]
  assert.equal(startsAt(items, 'x%E0'), false)
  assert.equal(startsAt(items, 'x'), true)
  assert.equal(startsAt([{id: 'x', type: 'divider'}], 'x'), false)
})
