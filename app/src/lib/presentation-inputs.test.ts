// Presentation's two inputs from outside the studio: where the frame opens (?preview= is anyone's
// link) and the bridge's `edit` message (the preview page is someone's site). Neither may move
// the frame off the preview site, or put another pane into ?pane=.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {editPane as checkedPane, frameSrc, startPath} from './presentation-comlink.ts'

test('the frame opens at previewUrl\'s own path when ?preview= is missing or not a path on the site', () => {
  const site = 'http://localhost:3537/en/home?x=1'
  // Its path only: previewUrl's query may be the site's secret, and the start path goes into ?preview= and share links.
  assert.equal(startPath(site), '/en/home')
  assert.equal(startPath('http://localhost:3537'), '/')
  for (const preview of [undefined, 7, '//evil.example/x', '/\\evil.example/x', '/\t/evil.example/x', 'https://evil.example/x', 'javascript:alert(1)', 'posts/a'])
    assert.equal(frameSrc(preview, site), 'http://localhost:3537/en/home', JSON.stringify(preview))
  // A path on the site is still that path, on that origin.
  assert.equal(frameSrc('/posts/a', site), 'http://localhost:3537/posts/a')
  // previewUrl's own path can never take the frame off its origin.
  assert.equal(startPath('http://localhost:3537//evil.example/x'), '/')
  assert.equal(frameSrc(undefined, 'http://localhost:3537//evil.example/x'), 'http://localhost:3537/')
})

test('a bridge edit message opens one pane on one field, or nothing', () => {
  const editPane = (data: unknown) => checkedPane(data, (type) => type === 'post')
  // A type the schema does not have opens nothing.
  assert.equal(checkedPane({doc: {type: 'author', id: 'a1'}, path: 'name'}, (type) => type === 'post'), null)
  assert.equal(editPane({doc: {type: 'post', id: 'drafts.p1'}, path: 'links[_key=="l1"].title'}), 'post;p1,path=links[_key=="l1"].title')
  assert.equal(editPane({doc: {type: 'post', id: 'p1'}, path: ''}), 'post;p1')
  // Another pane, a parameter or a pane group smuggled into the type, the id or the path: refused.
  for (const doc of [{type: 'post;x', id: 'p1'}, {type: 'post', id: 'p1;author;a1'}, {type: 'post', id: 'p1,view=x'}, {type: 'post|author', id: 'p1'}, {type: 'post', id: 'p1|author;a1'}, {type: 7, id: 'p1'}, {type: 'post'}])
    assert.equal(editPane({doc, path: 'title'}), null, JSON.stringify(doc))
  for (const path of ['title;author;a1', 'title,view=x', 'title|author;a1', 'links[_key=="a;b"].x'])
    assert.ok(!/[;,|]/.test(editPane({doc: {type: 'post', id: 'p1'}, path})!.slice('post;p1,path='.length)), path)
  for (const path of ['title;author;a1', 'title|author;a1']) assert.equal(editPane({doc: {type: 'post', id: 'p1'}, path})!.split(';').length, 2, path)
  assert.equal(editPane(null), null)
  assert.equal(editPane({doc: 'post;p1'}), null)
})
