import {test} from 'node:test'
import assert from 'node:assert/strict'
import {bulkSlugAsks, slugFieldsOf, slugInQueries, slugQueries, slugSource, slugText, slugWrite, takenAmong, takenByOther} from './slug-shape.ts'

// A slug is the same slug in either stored shape: Barkpark's plain string and Sanity's
// {_type: 'slug', current} (imported content). Both are asked for; another document holding
// it in either shape, as draft or published, makes it taken.
test('slug in use: asked in both shapes, taken by any other document', () => {
  assert.deepEqual(slugQueries('slug', 'my post'), [
    'perspective=raw&limit=5&filter[slug][eq]=my%20post',
    'perspective=raw&limit=5&filter[slug.current][eq]=my%20post',
  ])
  assert.equal(takenByOther([{_id: 'drafts.a', _publishedId: 'a'}], 'a'), false) // its own draft
  assert.equal(takenByOther([{_id: 'a'}, {_id: 'drafts.b'}], 'a'), true) // another doc's draft
  assert.equal(takenByOther([], 'a'), false)
})

// A bulk publish asks once per type and slug field for every picked doc, 50 slugs a query
// (both shapes), not once per doc: 300 posts are 12 reads one after another, not 300 at once.
test('bulk publish: one ask per type and field, chunked, and who holds each slug', () => {
  const posts = Array.from({length: 300}, (_, i) => ({_id: `drafts.p${i}`, _publishedId: `p${i}`, _type: 'post', slug: i % 2 ? `s${i}` : {_type: 'slug', current: `s${i}`}}))
  const asks = bulkSlugAsks([...posts, {_id: 'drafts.a1', _publishedId: 'a1', _type: 'author', title: 'no slug'}], (type) => (type === 'post' ? ['slug'] : []))
  assert.equal(asks.length, 1)
  assert.equal(asks[0]!.picked.length, 300)
  assert.deepEqual(asks[0]!.picked[0], {id: 'p0', value: 's0'})
  assert.equal(slugInQueries('slug', asks[0]!.picked.map((p) => p.value)).length, 12)
  assert.deepEqual(slugInQueries('slug', ['a,b', 'c', 'c']), [
    'perspective=raw&limit=1000&filter[slug][in][]=a%2Cb&filter[slug][in][]=c',
    'perspective=raw&limit=1000&filter[slug.current][in][]=a%2Cb&filter[slug.current][in][]=c',
  ])
  const picked = [{id: 'x', value: 'mine'}, {id: 'y', value: 'theirs'}, {id: 'z', value: 'twin'}, {id: 'w', value: 'twin'}]
  const found = [{_id: 'drafts.x', slug: 'mine'}, {_id: 'other', slug: {_type: 'slug', current: 'theirs'}}, {_id: 'drafts.y', slug: 'theirs'}]
  // x: only its own draft; y: another doc has it (Sanity's shape); z and w: picked together with one slug.
  assert.deepEqual([...takenAmong(found, 'slug', picked)].sort(), ['w', 'y', 'z'])
})

// A slug inside an object: Generate reads options.source as a dotted path from the document
// root, and the in-use check finds the slug at any depth through objects (not into arrays),
// asks and reads it by that path, and names it with the objects it sits in.
test('a slug inside an object: source by dotted path, collected, asked and found by its path', () => {
  const seo = {name: 'seo', title: 'SEO', type: 'composite', group: 'meta', fields: [
    {name: 'title', type: 'string'},
    {name: 'slug', title: 'Slug', type: 'slug', options: {source: 'seo.title'}},
    {name: 'deep', type: 'composite', fields: [{name: 'handle', type: 'slug'}]},
  ]}
  const fields = [{name: 'slug', type: 'slug'}, seo, {name: 'items', type: 'arrayOf', of: {name: 'it', type: 'composite', fields: [{name: 'slug', type: 'slug'}]}}]
  assert.deepEqual(slugFieldsOf(fields), [
    {path: 'slug', title: 'slug', parents: []},
    {path: 'seo.slug', title: 'Slug', parents: ['SEO'], group: 'meta'},
    {path: 'seo.deep.handle', title: 'handle', parents: ['SEO', 'deep'], group: 'meta'},
  ])
  const doc = {title: 'Top', seo: {title: 'Blåbær på Ørsta', slug: {_type: 'slug', current: 'taken'}}}
  assert.equal(slugSource(doc, 'seo.title'), 'Blåbær på Ørsta')
  assert.equal(slugSource(doc, 'title'), 'Top')
  assert.equal(slugSource(doc, 'seo.missing.x'), undefined)
  assert.equal(slugSource(doc, undefined), undefined)
  assert.equal(slugSource(null, 'title'), undefined)
  assert.deepEqual(slugQueries('seo.slug', 'taken'), [
    'perspective=raw&limit=5&filter[seo.slug][eq]=taken',
    'perspective=raw&limit=5&filter[seo.slug.current][eq]=taken',
  ])
  const picked = [{_id: 'drafts.a', _publishedId: 'a', _type: 'post', seo: {slug: 'taken'}}, {_id: 'drafts.b', _publishedId: 'b', _type: 'post', seo: {}}]
  assert.deepEqual(bulkSlugAsks(picked, () => ['seo.slug']), [{type: 'post', field: 'seo.slug', picked: [{id: 'a', value: 'taken'}]}])
  assert.deepEqual([...takenAmong([{_id: 'other', seo: {slug: {_type: 'slug', current: 'taken'}}}], 'seo.slug', [{id: 'a', value: 'taken'}])], ['a'])
})

// An edit keeps the stored shape: typing or Generate on an imported {_type: 'slug', current}
// wrote a plain string back, and a site query on slug.current lost the document.
test('an edited slug keeps its stored shape, even when cleared', () => {
  assert.deepEqual(slugWrite({_type: 'slug', current: 'a'}, 'b'), {_type: 'slug', current: 'b'})
  assert.deepEqual(slugWrite({current: 'a'}, 'b'), {_type: 'slug', current: 'b'})
  assert.equal(slugWrite('a', 'b'), 'b')
  assert.equal(slugWrite(undefined, 'b'), 'b')
  assert.deepEqual(slugWrite({current: 'a', extra: 'keep'}, ''), {_type: 'slug', current: '', extra: 'keep'})
  assert.equal(slugWrite('a', ''), undefined)
})

test('clearing and retyping a slug keeps its object wrapper', () => {
  const empty = slugWrite({_type: 'slug', current: 'old-slug'}, '')
  assert.equal(slugText(empty), '')
  assert.deepEqual(slugWrite(empty, 'new-slug'), {_type: 'slug', current: 'new-slug'})
})
