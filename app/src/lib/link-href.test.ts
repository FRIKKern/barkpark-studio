import assert from 'node:assert/strict'
import {test} from 'node:test'
import {annotationHref, linkHref, safeLinks, storedHref} from './link-href.ts'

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
