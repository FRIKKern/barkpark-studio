// A structure list opens in its declared layout (Sanity's S.documentTypeList('post').defaultLayout('detail')).
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {defaultViewOf, type DeskNode} from './desk.ts'

const list: DeskNode = {id: 'posts', type: 'document_type_list', typeName: 'post'}

test("a list declared defaultLayout 'detail' opens detailed", () => {
  assert.equal(defaultViewOf({...list, defaultLayout: 'detail'}), 'detailed')
})

test('a list with no layout, or another one, opens compact', () => {
  assert.equal(defaultViewOf(undefined), 'compact')
  assert.equal(defaultViewOf(list), 'compact')
  assert.equal(defaultViewOf({...list, defaultLayout: 'default'}), 'compact')
  assert.equal(defaultViewOf({...list, defaultLayout: 'card'} as unknown as DeskNode), 'compact')
})
