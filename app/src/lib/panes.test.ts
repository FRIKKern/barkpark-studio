// Pane URLs in Sanity's format, split siblings included (J26): parse → print is identity.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {closeFrom, closeSplit, openAfter, paneKey, panesPath, parsePanes, parseSingletonPanes, safeDecode, splitRight, withParams, withView, type Pane} from './panes.ts'

const round = (p: string) => panesPath(parsePanes(p.replace('/structure/', '')))

test('URLs round-trip', () => {
  for (const url of [
    '/structure/post;post-26',
    '/structure/post;post-26|,',
    '/structure/post;post-26|,view=json',
    '/structure/post;post-01;author-alan,type=author,parentRefPath=author',
    '/structure/post;post-01;author-alan,type=author,parentRefPath=author|,',
  ])
    assert.equal(round(url), url)
})

test('split, open a ref from the left side, close the split', () => {
  const one = parsePanes('post;post-26')
  assert.equal(splitRight(one, 2), '/structure/post;post-26|,')
  const two = parsePanes('post;post-26|,')
  assert.equal(openAfter(two, 2, {kind: 'doc', id: 'author-ada', type: 'author', parentRefPath: 'author'}), '/structure/post;post-26|,;author-ada,type=author,parentRefPath=author')
  assert.equal(closeSplit(two, 3), '/structure/post;post-26')
  assert.equal(closeSplit(two, 2), '/structure/post;post-26')
})

test("a split sibling's own inspector and revision ride in its part of the URL", () => {
  const two = parsePanes('post;post-26|,')
  const url = withParams(two, 3, {inspect: 'validation'})
  assert.notEqual(url, panesPath(two))
  const back = parsePanes(url.replace('/structure/', ''))
  assert.equal((back[3] as {inspect?: string}).inspect, 'validation')
  assert.equal((back[2] as {inspect?: string}).inspect, undefined)
  const hist = withParams(parsePanes('post;post-26|,view=json'), 3, {inspect: 'history', rev: 'r1'})
  assert.match(hist, /\|,view=json,changesInspectorTab=history,inspect=[^,;]+,rev=r1$/)
  const sib = parsePanes(hist.replace('/structure/', ''))[3] as {inspect?: string; rev?: string; sibling?: boolean}
  assert.deepEqual([sib.inspect, sib.rev, sib.sibling], ['history', 'r1', true])
  for (const u of [url, hist]) assert.equal(round(u), u)
  // A new split opens on the editor, not on the left pane's inspector or focused field path.
  assert.equal(splitRight(parsePanes('post;post-26,inspect=sanity%2Fcomments'), 2), '/structure/post;post-26,inspect=sanity%2Fcomments|,')
  assert.equal(splitRight(parsePanes('post;post-26,path=body'), 2), '/structure/post;post-26,path=body|,')
})

test("a split sibling keeps its own focused field path across round-trips and view switches", () => {
  for (const url of [
    '/structure/post;post-26|,path=body',
    '/structure/post;post-26|,view=classic,inspect=sanity%2Fstructure%2Fvalidation,path=body',
    '/structure/post;post-26|,view=json,changesInspectorTab=history,inspect=sanity%2Fstructure%2Fhistory,rev=r1,path=seo.metaTitle',
    `/structure/post;post-26|,path=${encodeURIComponent('links[_key=="l1"].title')}`,
  ]) {
    assert.equal(round(url), url)
  }
  const split = parsePanes('note;n1|,inspect=validation,path=body')
  const classic = withView(split, 3, 'classic')
  assert.equal(classic, '/structure/note;n1|,view=classic,inspect=sanity%2Fstructure%2Fvalidation,path=body')
  const sib = parsePanes(classic.replace('/structure/', ''))[3] as {view?: string; inspect?: string; path?: string; sibling?: boolean}
  assert.deepEqual([sib.view, sib.inspect, sib.path, sib.sibling], ['classic', 'validation', 'body', true])
})

test('a focused field rides in the pane (J52), nested paths included', () => {
  for (const p of ['/structure/post;post-22,path=excerpt', '/structure/post;post-22,path=seo.metaTitle', '/structure/post;post-22;author-ada,type=author,parentRefPath=author,path=bio'])
    assert.equal(round(p), p)
  const [, , doc] = parsePanes('post;post-22,path=seo.metaTitle')
  assert.equal((doc as {path?: string}).path, 'seo.metaTitle')
  // A field inside an array item, as the router shows the URL (decoded) and as it encodes it.
  for (const url of ['post;post-03,path=links[_key=="l1"].title', `post;post-03,path=${encodeURIComponent('links[_key=="l1"].title')}`])
    assert.equal((parsePanes(url)[2] as {path?: string}).path, 'links[_key=="l1"].title')
})

test('B13: with no desk, a singleton type opens its one doc, and prints back the same', () => {
  const one = new Set(['siteSettings'])
  assert.deepEqual(JSON.parse(JSON.stringify(parseSingletonPanes('siteSettings', one))), [{kind: 'types'}, {kind: 'doc', id: 'siteSettings', type: 'siteSettings', node: 'siteSettings'}])
  for (const url of ['/structure/siteSettings', '/structure/siteSettings,changesInspectorTab=history,inspect=sanity%2Fstructure%2Fhistory', '/structure/siteSettings|,', '/structure/siteSettings;post-01,type=post,parentRefPath=featured'])
    assert.equal(panesPath(parseSingletonPanes(url.replace('/structure/', ''), one)), url)
  assert.deepEqual(parseSingletonPanes('post;post-01', one), parsePanes('post;post-01'))
  // A list-style link (search, Copy URL) is the same one doc, params kept.
  assert.equal(panesPath(parseSingletonPanes('siteSettings;siteSettings,view=json', one)), '/structure/siteSettings,view=json')
  // Opened from the root row: the URL is the type alone.
  assert.equal(openAfter([{kind: 'types'}], 0, {kind: 'doc', id: 'siteSettings', type: 'siteSettings', node: 'siteSettings'}), '/structure/siteSettings')
})

test("inspectors in Sanity's names, so a link opens the same one in either studio", () => {
  const inspect = (url: string) => (parsePanes(url)[2] as {inspect?: string}).inspect
  // As Sanity writes them (the router shows them decoded), and ours from before.
  assert.equal(inspect('post;post-01,inspect=sanity/structure/validation'), 'validation')
  assert.equal(inspect('post;post-01,inspect=sanity/comments'), 'comments')
  assert.equal(inspect('post;post-01,since=@lastPublished,changesInspectorTab=review,inspect=sanity/structure/history'), 'review')
  assert.equal(inspect('post;post-01,changesInspectorTab=history,inspect=sanity/structure/history'), 'history')
  for (const old of ['validation', 'comments', 'review', 'history', 'meta']) assert.equal(inspect(`post;post-01,inspect=${old}`), old)
  // Printed in Sanity's form.
  assert.equal(round('/structure/post;post-01,inspect=review'), '/structure/post;post-01,since=@lastPublished,changesInspectorTab=review,inspect=sanity%2Fstructure%2Fhistory')
  assert.equal(round('/structure/post;post-01,inspect=validation'), '/structure/post;post-01,inspect=sanity%2Fstructure%2Fvalidation')
  assert.equal(round('/structure/post;post-01,inspect=sanity%2Fstructure%2Fincoming-references'), '/structure/post;post-01,inspect=sanity%2Fstructure%2Fincoming-references')
})

test('a followed doc without type= is marked for a type lookup; the first doc and split siblings are not', () => {
  const [, , first, next] = parsePanes('post;post-01;author-alan') as {untyped?: boolean}[]
  assert.equal(first!.untyped, undefined)
  assert.equal(next!.untyped, true)
  assert.equal((parsePanes('post;post-01;author-alan,type=author')[3] as {untyped?: boolean}).untyped, undefined)
  assert.equal((parsePanes('post;post-01|,')[3] as {untyped?: boolean}).untyped, undefined)
})

// task-464876895f8ab042: a new document's template and parameters, in Sanity's own words:
// `template=post-by-author` then the parameters as base64 JSON.
test('a new doc names its template and parameters, as Sanity writes them', () => {
  const sanity = 'post;n1,template=post-by-author,eyJhdXRob3JJZCI6ImF1dGhvci1hZGEifQ'
  const [, , doc] = parsePanes(sanity)
  assert.deepEqual(doc, {kind: 'doc', id: 'n1', type: 'post', parentRefPath: undefined, view: undefined, inspect: undefined, rev: undefined, path: undefined, template: 'post-by-author', templateParams: {authorId: 'author-ada'}, sibling: undefined})
  assert.equal(panesPath(parsePanes(sanity)), `/structure/${sanity}`)
  // A plain type's template: no parameters.
  assert.equal(panesPath(parsePanes('category;n2,template=category')), '/structure/category;n2,template=category')
  // Padded base64 reads the same.
  assert.deepEqual((parsePanes('post;n1,template=post-by-author,eyJhdXRob3JJZCI6ImF1dGhvci1hZGEifQ==')[2] as {templateParams?: unknown}).templateParams, {authorId: 'author-ada'})
})

// Sanity's S.component(): a structure item's own pane is named by its item id, as a menu is.
test('a component pane prints as its item id, opens after its list and closes back to it', () => {
  const panes: Pane[] = [{kind: 'types'}, {kind: 'menu', node: 'editorial'}, {kind: 'component', node: 'house-style'}]
  assert.equal(panesPath(panes), '/structure/editorial;house-style')
  assert.equal(openAfter(panes.slice(0, 2), 1, {kind: 'component', node: 'house-style'}), '/structure/editorial;house-style')
  assert.equal(closeFrom(panes, 2), '/structure/editorial')
  assert.equal(paneKey(panes[2]!), 'component:house-style')
})

test('a broken percent escape stays as typed instead of throwing', () => {
  const panes = parsePanes('post;post%E0,view=a%E0')
  assert.deepEqual(panes[1], {kind: 'list', type: 'post'})
  const doc = panes[2] as Extract<Pane, {kind: 'doc'}>
  assert.equal(doc.id, 'post%E0')
  assert.equal(doc.view, 'a%E0')
  assert.doesNotThrow(() => parseSingletonPanes('settings%E0', new Set(['settings'])))
  assert.equal(safeDecode('post%E0'), 'post%E0')
  assert.equal(safeDecode('post%2D01'), 'post-01')
})
