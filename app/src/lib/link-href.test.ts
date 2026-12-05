import assert from 'node:assert/strict'
import {test} from 'node:test'
import {annotationHref, linkHref, refusedUrl, safeLinks, storedHref} from './link-href.ts'

// J10: a script or data address never reaches the canvas from the toolbar's link input.
test('J10: the link input takes only the reader allowlist', () => {
  for (const bad of ['javascript:alert(1)', ' JAVASCRIPT:alert(1)', 'java\tscript:alert(1)', 'data:text/html,<b>x</b>', '//evil.example/x', 'vbscript:x', ''])
    assert.equal(linkHref(bad), null, JSON.stringify(bad))
  for (const good of ['https://example.com', 'http://a.b', 'mailto:a@b.co', 'tel:+47123', '/papers/x', '#top', './x'])
    assert.equal(linkHref(good), good, good)
  assert.equal(linkHref('  https://example.com  '), 'https://example.com')
})

// A stored address the allowlist refuses is drawn as words in the read view and Review changes.
test('stored links: refused addresses lose their href, allowed ones keep it', () => {
  for (const bad of ['javascript:alert(1)', 'data:text/html,<script>x</script>', '//evil.example', undefined, null, ''])
    assert.equal(storedHref(bad), undefined, JSON.stringify(bad))
  for (const good of ['https://example.com', 'mailto:a@b.co', 'tel:+47123', '/papers/x', '#top']) assert.equal(storedHref(good), good, good)
})

// Rich text (Portable Text) links: the annotation dialog and an HTML paste go through the same
// allowlist as the toolbar's link input. A javascript: or data: href is never stored.
test('an annotation\'s href: cleaned, or refused', () => {
  assert.deepEqual(annotationHref({href: ' https://example.com '}), {href: 'https://example.com'})
  assert.deepEqual(annotationHref({blank: true}), {blank: true})
  assert.deepEqual(annotationHref({href: ''}), {href: ''})
  for (const bad of ['javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,<script>x</script>', '//evil.example', 7]) assert.equal(annotationHref({href: bad}), null, JSON.stringify(bad))
})

test('pasted blocks lose a link whose href may not be linked; its words stay', () => {
  const block = (href: string) => ({_type: 'block', _key: 'b', markDefs: [{_type: 'link', _key: 'm1', href}, {_type: 'link', _key: 'm2', href: 'https://ok.example'}], children: [{_type: 'span', _key: 's1', text: 'bad', marks: ['m1', 'strong']}, {_type: 'span', _key: 's2', text: 'ok', marks: ['m2']}]})
  const ok = [block('https://fine.example')]
  assert.equal(safeLinks(ok), ok)
  const [out] = safeLinks([block('javascript:alert(1)')]) as ReturnType<typeof block>[]
  assert.deepEqual(out!.markDefs.map((d) => d._key), ['m2'])
  assert.deepEqual(out!.children.map((c) => c.marks), [['strong'], ['m2']])
  assert.deepEqual(out!.children.map((c) => c.text), ['bad', 'ok'])
  // Inside a table's cells too.
  const table = [{_type: 'table', _key: 't', rows: [{_key: 'r', cells: [{_key: 'c', value: [block('data:text/html,x')]}]}]}]
  const cleaned = JSON.stringify(safeLinks(table))
  assert.ok(!cleaned.includes('data:text/html'), cleaned)
})

test('a url field under any name is an address too: in the dialog, on an annotation, on an inline object', () => {
  // A custom annotation whose address field is `target` (schema type url), not `href`.
  assert.equal(refusedUrl({target: 'javascript:alert(1)'}, ['target']), 'target')
  assert.equal(refusedUrl({target: 'https://ok.example', href: 'data:x'}, ['target']), 'href')
  assert.equal(refusedUrl({target: 'https://ok.example'}, ['target']), null)
  assert.equal(annotationHref({target: 'javascript:alert(1)'}, ['target']), null)
  assert.deepEqual(annotationHref({target: ' https://ok.example '}, ['target']), {target: 'https://ok.example'})
  // Not a url field: not judged as an address.
  assert.deepEqual(annotationHref({note: 'javascript: is a word'}, ['target']), {note: 'javascript: is a word'})
  const urls = (type: string) => (type === 'ext' ? ['target'] : type === 'cta' ? ['link'] : [])
  const block = {
    _type: 'block', _key: 'b',
    markDefs: [{_type: 'ext', _key: 'm1', target: 'javascript:alert(1)'}, {_type: 'ext', _key: 'm2', target: 'https://ok.example'}],
    children: [{_type: 'span', _key: 's1', text: 'bad', marks: ['m1']}, {_type: 'cta', _key: 'i1', label: 'Go', link: 'data:text/html,x'}, {_type: 'span', _key: 's2', text: 'ok', marks: ['m2']}],
  }
  const [out] = safeLinks([block], urls) as (typeof block)[]
  assert.deepEqual(out!.markDefs.map((d) => d._key), ['m2'])
  assert.deepEqual(out!.children[0]!.marks, [])
  // The inline object stays, without its refused address.
  assert.deepEqual(out!.children[1], {_type: 'cta', _key: 'i1', label: 'Go'})
  // Without the schema's url fields, `target` is not known as an address: only href is.
  assert.equal(safeLinks([block])[0], block)
  // A block object with a refused url field keeps itself too.
  assert.deepEqual(safeLinks([{_type: 'cta', _key: 'c', label: 'x', link: 'javascript:x'}], urls), [{_type: 'cta', _key: 'c', label: 'x'}])
})

test('url fields nested in objects and arrays of urls are addresses too, at any depth', () => {
  const cta = {name: 'cta', type: 'composite', fields: [{name: 'label', type: 'string'}, {name: 'link', type: 'composite', fields: [{name: 'url', type: 'url'}, {name: 'note', type: 'string'}]}]}
  const urls = {name: 'mirrors', type: 'arrayOf', of: {name: 'u', type: 'url'}}
  const sources = {name: 'sources', type: 'arrayOf', of: [{name: 'source', type: 'composite', fields: [{name: 'at', type: 'url'}]}]}
  const spec = [cta, urls, sources]
  // The dialog: the first refused address, by its path.
  assert.equal(refusedUrl({cta: {label: 'Go', link: {url: 'javascript:alert(1)'}}}, spec), 'cta.link.url')
  assert.equal(refusedUrl({mirrors: ['https://a.example', 'data:text/html,x']}, spec), 'mirrors[1]')
  assert.equal(refusedUrl({sources: [{_type: 'source', _key: 's', at: 'vbscript:x'}]}, spec), 'sources[0].at')
  assert.equal(refusedUrl({cta: {link: {url: 'https://ok.example', note: 'javascript: is a word'}}, mirrors: ['/a', 'mailto:x@y.example']}, spec), null)
  assert.equal(annotationHref({cta: {link: {url: 'javascript:x'}}}, spec), null)
  assert.deepEqual(annotationHref({cta: {link: {url: ' https://ok.example '}}}, spec), {cta: {link: {url: 'https://ok.example'}}})
  // A paste: an object loses only the refused address (the field, or that item), at any depth.
  const types = (type: string) => (type === 'promo' ? spec : [])
  const promo = {_type: 'promo', _key: 'p', cta: {label: 'Go', link: {url: 'javascript:alert(1)', note: 'n'}}, mirrors: ['https://a.example', 'data:text/html,x', '/b'], sources: [{_type: 'source', _key: 's', at: 'javascript:y'}, {_type: 'source', _key: 't', at: 'https://ok.example'}]}
  assert.deepEqual(safeLinks([promo], types), [{_type: 'promo', _key: 'p', cta: {label: 'Go', link: {note: 'n'}}, mirrors: ['https://a.example', '/b'], sources: [{_type: 'source', _key: 's'}, {_type: 'source', _key: 't', at: 'https://ok.example'}]}])
  const clean = [{...promo, cta: {label: 'Go'}, mirrors: ['https://a.example'], sources: []}]
  assert.equal(safeLinks(clean, types), clean)
  // Inline, in a text block's children; an annotation with a nested refused address comes off.
  const block = {_type: 'block', _key: 'b', markDefs: [{_type: 'promo', _key: 'm', cta: {link: {url: 'data:x'}}}], children: [{_type: 'span', _key: 's', text: 'w', marks: ['m']}, {...promo, _key: 'i'}]}
  const [out] = safeLinks([block], types) as (typeof block)[]
  assert.deepEqual(out!.markDefs, [])
  assert.deepEqual(out!.children[0]!.marks, [])
  assert.deepEqual((out!.children[1] as typeof promo).mirrors, ['https://a.example', '/b'])
  // href is an address whatever the schema calls it: a site draws it as a link.
  assert.equal(refusedUrl({href: 'javascript:x'}, [{name: 'href', type: 'string'}]), 'href')
  // An item of an array that names none of its members is judged by all of them.
  const two = [{name: 'blocks', type: 'arrayOf', of: [{name: 'a', type: 'composite', fields: [{name: 'at', type: 'url'}]}, {name: 'b', type: 'composite', fields: [{name: 'to', type: 'url'}]}]}]
  assert.equal(refusedUrl({blocks: [{_type: 'zzz', _key: 'z', at: 'javascript:x'}]}, two), 'blocks[0].at')
  assert.equal(refusedUrl({blocks: [{_key: 'z', to: 'data:x'}]}, two), 'blocks[0].to')
  // An array of arrays of urls.
  const grid = [{name: 'grid', type: 'arrayOf', of: {name: 'row', type: 'arrayOf', of: {name: 'u', type: 'url'}}}]
  assert.equal(refusedUrl({grid: [['https://a.example'], ['/b', 'javascript:x']]}, grid), 'grid[1][1]')
  assert.deepEqual(annotationHref({grid: [[' https://a.example ']]}, grid), {grid: [['https://a.example']]})
})
