import {test} from 'node:test'
import assert from 'node:assert/strict'
import {formOrder, markedAt, validate} from './validation.ts'
import type {Doc, Schema} from './data.ts'

// Sanity's Rule.regex as Barkpark declares it (`validation: {pattern, message}`), single
// or in a list, on text and on a slug's current; a bad regex is skipped.
const SLUG = '^[a-z0-9]+(?:-[a-z0-9]+)*$'
const schema: Schema = {
  name: 'post',
  title: 'Post',
  fields: [
    {name: 'slug', type: 'slug', validation: [{required: true}, {pattern: SLUG, message: 'Lowercase words joined by dashes'}]},
    {name: 'code', type: 'string', validation: {pattern: '^[A-Z]{3}$'}},
    {name: 'note', type: 'string', validation: {pattern: '^ok', level: 'warning'}},
    {name: 'broken', type: 'string', validation: {pattern: '('}},
    {name: 'tags', type: 'arrayOf', of: {name: 'tag', type: 'reference', refType: 'tag'}, validation: {unique: true}},
    {name: 'pairs', type: 'arrayOf', of: {name: 'pair', type: 'composite', fields: [{name: 'a', type: 'string'}, {name: 'b', type: 'string'}]}, validation: {unique: true}},
  ],
}
const doc = (fields: Record<string, unknown>) => ({_id: 'p', _publishedId: 'p', _type: 'post', _draft: true, _rev: 'r', _updatedAt: '', ...fields}) as Doc
const messages = (fields: Record<string, unknown>) => validate(doc(fields), schema).map((p) => `${p.path} ${p.level}: ${p.message}`)

test('pattern: its message, or Sanity\'s; on a slug\'s current; a warning level', () => {
  assert.deepEqual(messages({slug: {current: 'Bad Slug'}, code: 'abc', note: 'nope', broken: 'x'}), [
    'slug error: Lowercase words joined by dashes',
    'code error: Does not match "/^[A-Z]{3}$/"-pattern',
    'note warning: Does not match "/^ok/"-pattern',
  ])
  assert.deepEqual(messages({slug: 'good-slug-2', code: 'ABC', note: 'ok then'}), [])
  assert.deepEqual(messages({}), ['slug error: Required'])
})

test('unique: an arrayOf with the same reference or value twice', () => {
  assert.deepEqual(messages({slug: 'a', tags: [{_key: 'a', _ref: 't1'}, {_key: 'b', _ref: 't1'}]}), ['tags[_key=="a"] error: Can\'t be a duplicate', 'tags[_key=="b"] error: Can\'t be a duplicate'])
  assert.deepEqual(messages({slug: 'a', tags: [{_key: 'a', _ref: 't1'}, {_key: 'b', _ref: 't2'}]}), [])
})

test('unique: each duplicated row is marked, the other row is not', () => {
  const problems = validate(doc({slug: 'a', tags: [{_key: 'a', _ref: 't1'}, {_key: 'b', _ref: 't1'}, {_key: 'c', _ref: 't2'}]}), schema)
  assert.deepEqual(problems.map((p) => p.path), ['tags[_key=="a"]', 'tags[_key=="b"]'])
  assert.ok(problems.every((p) => markedAt(p, 'tags')))
  assert.ok(!problems.some((p) => markedAt(p, 'tags[_key=="c"]')))
  // An item without a key is marked by its index.
  assert.deepEqual(validate(doc({slug: 'a', tags: ['t1', 't2', 't1']}), schema).map((p) => p.path), ['tags[0]', 'tags[2]'])
})

test('unique: two object items alike but for key order are a duplicate', () => {
  assert.deepEqual(messages({slug: 'a', pairs: [{_key: 'x', a: '1', b: '2'}, {_key: 'y', b: '2', a: '1'}]}), ['pairs[_key=="x"] error: Can\'t be a duplicate', 'pairs[_key=="y"] error: Can\'t be a duplicate'])
  assert.deepEqual(messages({slug: 'a', pairs: [{_key: 'x', a: '1', b: '2'}, {_key: 'y', b: '1', a: '2'}]}), [])
})


// Sanity's types validate their own shape (url, email, integer, date), as errors.
test('type rules: a url, an email, a whole number, a date of the wrong shape', () => {
  const typed: Schema = {
    name: 'contact',
    title: 'Contact',
    fields: [
      {name: 'site', type: 'url'},
      {name: 'mail', type: 'email'},
      {name: 'count', type: 'integer'},
      {name: 'day', type: 'date'},
    ],
  }
  const of = (fields: Record<string, unknown>) => validate(doc(fields), typed).map((p) => `${p.path} ${p.level}: ${p.message}`)
  assert.deepEqual(of({site: 'not a url', mail: 'nobody', count: 2.5, day: 'soon'}), [
    'site error: Not a valid URL',
    'mail error: Must be a valid email address',
    'count error: Must be an integer',
    'day error: Must be a valid ISO-8601 formatted date string',
  ])
  assert.deepEqual(of({site: 'https://example.com/a', mail: 'a@b.no', count: 3, day: '2026-10-11'}), [])
})

// An array's item count as you type (Sanity's Rule.min/max on an array), with its level.
test('array count: min and max items, as you type', () => {
  const listed: Schema = {
    name: 'post',
    title: 'Post',
    fields: [
      {name: 'tags', type: 'arrayOf', of: {name: 'tag', type: 'string'}, validation: {max: 3, level: 'warning'}},
      {name: 'authors', type: 'arrayOf', of: {name: 'a', type: 'string'}, validation: {min: 2}},
    ],
  }
  const of = (fields: Record<string, unknown>) => validate(doc(fields), listed).map((p) => `${p.path} ${p.level}: ${p.message}`)
  assert.deepEqual(of({tags: ['a', 'b', 'c', 'd'], authors: ['x']}), ['tags warning: Must have at most 3 items', 'authors error: Must have at least 2 items'])
  assert.deepEqual(of({tags: ['a', 'b', 'c'], authors: ['x', 'y']}), [])
})

// Sanity's url type takes http and https only, and no credentials in the URL (probed on Sanity 6.17).
test('url: http(s) only, no username or password, absolute', () => {
  const linked: Schema = {name: 'post', title: 'Post', fields: [{name: 'site', type: 'url'}]}
  const of = (site: string) => validate(doc({site}), linked).map((p) => p.message)
  assert.deepEqual(of('mailto:a@b.no'), ['Does not match allowed protocols/schemes'])
  assert.deepEqual(of('ftp://x.com/a'), ['Does not match allowed protocols/schemes'])
  assert.deepEqual(of('https://user:pw@x.com'), ['Username/password not allowed'])
  assert.deepEqual(of('/relative'), ['Not a valid URL'])
  assert.deepEqual(of('http://x.com'), [])
})

// Sanity's Rule.uri({scheme, allowRelative}) as Barkpark keeps it: `validation: {uri: {scheme, allowRelative}}`.
// A url field that names its schemes takes those instead of http and https.
test('url: a declared scheme list replaces http(s); a relative address only when allowed', () => {
  const field = (uri: object): Schema => ({name: 'post', title: 'Post', fields: [{name: 'site', type: 'url', validation: {uri}}]})
  const of = (schema: Schema, site: string) => validate(doc({site}), schema).map((p) => p.message)
  const mail = field({scheme: ['mailto']})
  assert.deepEqual(of(mail, 'mailto:post@example.org'), [])
  assert.deepEqual(of(mail, 'ftp://x'), ['Does not match allowed protocols/schemes'])
  assert.deepEqual(of(mail, 'https://x.com'), ['Does not match allowed protocols/schemes'])
  assert.deepEqual(of(mail, '/om-oss'), ['Not a valid URL'])
  // Scheme names match whatever their case, with or without the colon.
  assert.deepEqual(of(field({scheme: 'MAILTO:'}), 'MailTo:post@example.org'), [])
  const wide = field({scheme: ['http', 'https', 'mailto', 'tel'], allowRelative: true})
  for (const ok of ['mailto:post@example.org', 'tel:+4712345678', '/om-oss', '/om-oss?a=1#b', 'https://x.com']) assert.deepEqual(of(wide, ok), [], ok)
  assert.deepEqual(of(wide, 'javascript:alert(1)'), ['Does not match allowed protocols/schemes'])
  assert.deepEqual(of(wide, 'ftp://x'), ['Does not match allowed protocols/schemes'])
  // A protocol-relative address points at another host: it is never a relative one.
  for (const bad of ['//evil.com', '/\\evil.com', '\\\\evil.com']) assert.deepEqual(of(wide, bad), ['Not a valid URL'], bad)
  assert.deepEqual(of(wide, 'https://user:pw@x.com'), ['Username/password not allowed'])
  // allowRelative alone keeps http and https.
  const rel = field({allowRelative: true})
  assert.deepEqual(of(rel, '/om-oss'), [])
  assert.deepEqual(of(rel, 'mailto:post@example.org'), ['Does not match allowed protocols/schemes'])
  // The rule's own message and level speak for it.
  const worded: Schema = {name: 'post', title: 'Post', fields: [{name: 'site', type: 'url', validation: {uri: {scheme: ['mailto']}, message: 'E-post only', level: 'warning'}}]}
  assert.deepEqual(validate(doc({site: 'ftp://x'}), worded).map((p) => [p.message, p.level]), [['E-post only', 'warning']])
})

test('url: no scheme declared stays http(s) only, absolute', () => {
  const linked: Schema = {name: 'post', title: 'Post', fields: [{name: 'site', type: 'url', validation: {required: true}}]}
  const of = (site: string) => validate(doc({site}), linked).map((p) => p.message)
  for (const bad of ['mailto:a@b.no', 'tel:+4712345678', 'ftp://x', 'javascript:alert(1)']) assert.deepEqual(of(bad), ['Does not match allowed protocols/schemes'], bad)
  for (const bad of ['/om-oss', '//evil.com']) assert.deepEqual(of(bad), ['Not a valid URL'], bad)
  assert.deepEqual(of('https://x.com'), [])
})

test("an array item's fields are checked, named as Sanity's (Links / External link / URL)", () => {
  const links: Schema = {
    name: 'post',
    title: 'Post',
    fields: [
      {
        name: 'links',
        title: 'Links',
        type: 'arrayOf',
        of: {
          name: 'link',
          type: 'composite',
          options: {typeField: 'kind', fieldsByType: {externalLink: ['title', 'url'], docLink: ['title']}},
          fields: [
            {name: 'kind', type: 'select', options: [{value: 'externalLink', title: 'External link'}]},
            {name: 'title', type: 'string', validation: {max: 5}},
            {name: 'url', title: 'URL', type: 'url'},
          ],
        },
      },
      {name: 'sites', type: 'arrayOf', of: {name: 'site', type: 'url'}},
    ],
  }
  const got = validate(doc({links: [{_key: 'l1', kind: 'externalLink', title: 'ok', url: 'not a url'}, {_key: 'l2', kind: 'docLink', url: 'not a url either'}], sites: ['https://ok.example', '/relative']}), links)
  assert.deepEqual(
    got.map((p) => `${p.path} ${[...(p.parents ?? []), p.title].join(' / ')}: ${p.message}`),
    ['links[_key=="l1"].url Links / External link / URL: Not a valid URL', 'sites[1] sites: Not a valid URL'],
  )
})

// task-79f70acdb29bc226: the panel lists problems in the form's order, nested fields too:
// Sanity's "SEO / Meta title" before "SEO / Meta description"; a document rule first.
test('problems sort in the form order, nested fields by their own order', () => {
  const schema = {name: 'post', title: 'Post', fields: [
    {name: 'excerpt', type: 'text'},
    {name: 'tags', type: 'array'},
    {name: 'seo', type: 'object', fields: [{name: 'metaTitle', type: 'string'}, {name: 'metaDescription', type: 'text'}]},
  ]} as unknown as Schema
  const paths = ['seo.metaDescription', 'tags', 'seo.metaTitle', '', 'excerpt']
  assert.deepEqual([...paths].sort((a, b) => formOrder(schema, a, b)), ['', 'excerpt', 'tags', 'seo.metaTitle', 'seo.metaDescription'])
})

// Sanity's Rule.min / max holds on an integer or a float field as on a number one.
test('number bounds: min and max on integer and float fields', () => {
  const bounded: Schema = {
    name: 'item',
    title: 'Item',
    fields: [
      {name: 'stars', type: 'integer', validation: {min: 1, max: 5}},
      {name: 'ratio', type: 'float', validation: {max: 1.5}},
    ],
  }
  const of = (fields: Record<string, unknown>) => validate(doc(fields), bounded).map((p) => `${p.path} ${p.level}: ${p.message}`)
  assert.deepEqual(of({stars: 9, ratio: 2}), ['stars error: Must be lower than or equal to 5', 'ratio error: Must be lower than or equal to 1.5'])
  assert.deepEqual(of({stars: 0}), ['stars error: Must be greater than or equal to 1'])
  assert.deepEqual(of({stars: 3, ratio: 1.5}), [])
})

// task-94827583bf3ba96c: an image's own fields (alt, caption) are checked as you type, as
// Sanity's are, but only once the image has a file: an empty image asks nothing of its alt.
const altRules = [{name: 'alt', title: 'Alt', type: 'string', validation: [{required: true}, {max: 10}]}]
const pictured: Schema = {
  name: 'post',
  title: 'Post',
  fields: [
    {name: 'cover', title: 'Cover', type: 'image', fields: altRules},
    {name: 'gallery', title: 'Gallery', type: 'arrayOf', of: {name: 'image', type: 'image', fields: altRules}},
    {name: 'bilder', title: 'Bilder', type: 'arrayOf', of: {name: 'bildeMedAlt', type: 'image', fields: altRules}},
  ],
} as never
const picked = (extra: Record<string, unknown> = {}) => ({_type: 'image', asset: {_type: 'reference', _ref: 'image-a-10x10-jpg'}, ...extra})
const pictures = (fields: Record<string, unknown>) => validate(doc(fields), pictured).map((p) => `${p.path} ${[...(p.parents ?? []), p.title].join(' / ')}: ${p.message}`)

test("an image with a file checks its own fields: an empty required alt is one error at <field>.alt", () => {
  assert.deepEqual(pictures({cover: picked()}), ['cover.alt Cover / Alt: Required'])
  assert.deepEqual(pictures({cover: picked({alt: 'far too long text'})}), ['cover.alt Cover / Alt: Must be at most 10 characters long'])
  assert.deepEqual(pictures({cover: picked({alt: 'A dog'})}), [])
})

test("an image item in a list checks its own fields at the item's path, a plain or a named image member", () => {
  assert.deepEqual(pictures({gallery: [{_key: 'g1', ...picked()}, {_key: 'g2', ...picked({alt: 'ok'})}], bilder: [{_key: 'b1', ...picked({_type: 'bildeMedAlt'})}]}), [
    'gallery[_key=="g1"].alt Gallery / Alt: Required',
    'bilder[_key=="b1"].alt Bilder / Alt: Required',
  ])
  // An item without a key is named by its index.
  assert.deepEqual(pictures({gallery: [picked()]}), ['gallery[0].alt Gallery / Alt: Required'])
})

test('an image with no file asks nothing of its alt, on a field or in a list', () => {
  assert.deepEqual(pictures({cover: {_type: 'image'}, gallery: [{_key: 'g1', _type: 'image'}], bilder: [{_key: 'b1', _type: 'bildeMedAlt', asset: {_type: 'reference'}}]}), [])
  assert.deepEqual(pictures({cover: {_type: 'image', alt: 'far too long text'}}), [])
})

test('a block in a multi-member list with an empty required field is an error at that field', () => {
  const builder: Schema = {
    name: 'page',
    title: 'Page',
    fields: [{name: 'blocks', title: 'Blocks', type: 'arrayOf', of: [
      {name: 'quote', title: 'Quote', type: 'composite', fields: [{name: 'text', title: 'Text', type: 'text', validation: {required: true}}]},
      {name: 'photo', title: 'Photo', type: 'image', fields: altRules},
    ]}],
  } as never
  const got = validate(doc({blocks: [{_key: 'q', _type: 'quote', text: ''}, {_key: 'p', ...picked({_type: 'photo'})}, {_key: 'e', _type: 'photo'}]}), builder)
  assert.deepEqual(got.map((p) => `${p.path} ${[...(p.parents ?? []), p.title].join(' / ')}: ${p.message}`), [
    'blocks[_key=="q"].text Blocks / Quote / Text: Required',
    'blocks[_key=="p"].alt Blocks / Alt: Required',
  ])
})
