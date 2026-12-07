// An edit intent opens where the declared desk shows the doc, as Sanity resolves it.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {intentPanes, normalizeDesk, parseDeskPanes} from './desk.ts'
import {panesPath} from './panes.ts'

const desk = normalizeDesk({
  id: 'root',
  type: 'list',
  items: [
    {id: 'cfg', type: 'list', title: 'Config', items: [{id: 'settings', type: 'document', title: 'Settings', typeName: 'siteSettings', docId: 'siteSettings'}]},
    {id: 'tree', type: 'document_type_list', typeName: 'post', tree: {parent: 'parent'}},
    {id: 'posts', type: 'document_type_list', typeName: 'post'},
    {id: 'drafts', type: 'document_type_list', typeName: 'post', filter: {status: {eq: 'draft'}}},
  ],
})

const at = (type: string, id: string) => {
  const panes = intentPanes(desk, type, id)
  return panes && panesPath(panes)
}

test('an edit intent opens the pinned singleton in its nested list', () => {
  assert.equal(at('siteSettings', 'siteSettings'), '/structure/cfg;settings')
})

test('an edit intent opens the first list of its type that lists docs, in desk order', () => {
  assert.equal(at('post', 'post-01'), '/structure/posts;post-01')
})

test('a type the desk does not show has no place: the route falls back', () => {
  assert.equal(at('author', 'author-alan'), undefined)
})

test('the path it gives reads back as the same panes', () => {
  for (const [type, id] of [['siteSettings', 'siteSettings'], ['post', 'post-01']] as const) {
    const panes = intentPanes(desk, type, id)!
    assert.deepEqual(parseDeskPanes(panesPath(panes).replace('/structure/', ''), desk).map((p) => p.kind), panes.map((p) => p.kind))
  }
})
