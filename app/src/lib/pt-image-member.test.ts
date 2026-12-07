// An image member of a rich-text field declared as Sanity usually writes it, {type: 'image'} with
// no name, still gets its minWidth warning when the image in the text is too narrow.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {validate, errorsOf} from './validation.ts'
import type {WidthOf} from './image-min-width.ts'

const img = (key: string, ref: string) => ({_type: 'image', _key: key, asset: {_type: 'reference', _ref: ref}})
const widths: Record<string, {width?: number; mimeType?: string}> = {
  'image-narrow': {width: 400, mimeType: 'image/jpeg'},
  'image-wide': {width: 1000, mimeType: 'image/jpeg'},
}
const widthOf: WidthOf = (ref) => widths[ref]
const schema = {
  name: 'post',
  title: 'Post',
  fields: [{name: 'body', title: 'Body', type: 'richText', blocks: {of: [{type: 'image', options: {minWidth: 800}}]}}],
} as never
const doc = (body: unknown[]) => ({_id: 'p', _publishedId: 'p', _type: 'post', _draft: true, _rev: 'r', _updatedAt: '', body}) as never
const found = (body: unknown[]) => validate(doc(body), schema, undefined, undefined, undefined, widthOf)

test("a 400 px image under a nameless image member with minWidth 800 gives one warning at the image block's keyed path", () => {
  const problems = found([{_type: 'block', _key: 't', children: [{_type: 'span', text: 'Hi'}]}, img('i', 'image-narrow')])
  assert.deepEqual(problems.map((p) => [p.level, p.path, p.message]), [['warning', 'body[_key=="i"]', 'The image is under 800 pixels wide. It may look blurry.']])
  assert.deepEqual(errorsOf(problems), [], 'never blocks Publish')
})

test('a wide enough image under the same member gives none', () => {
  assert.deepEqual(found([img('i', 'image-wide')]), [])
})
