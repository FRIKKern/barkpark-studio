// The fix on the 'Invalid Portable Text value' card (lib/pt-fix.ts): the editor's resolution
// patches applied to the stored value, and the card's words (node --test).
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {applyFix, fixWords, FIX_WORDS} from './pt-fix.ts'
import fields from '../i18n/nb/fields.ts'

const span = (k: string, text?: string) => ({_type: 'span', _key: k, ...(text === undefined ? {} : {text}), marks: []})
const block = (k: string, extra: Record<string, unknown> = {}) => ({_type: 'block', _key: k, style: 'normal', markDefs: [], children: [span(`${k}s`, 'Hi')], ...extra})

test('a block missing markDefs gets them; the other blocks stay as stored', () => {
  const {markDefs: _, ...bare} = block('b2')
  const value = [block('b1'), bare]
  const fixed = applyFix(value, [{type: 'setIfMissing', path: [{_key: 'b2'}, 'markDefs'], value: []}])
  assert.deepEqual(fixed, [block('b1'), {...bare, markDefs: []}])
  assert.equal((fixed as unknown[])[0], value[0])
  assert.equal('markDefs' in bare, false, 'the stored value is not changed in place')
})

test('a span without text gets empty text (the editor sets the span whole)', () => {
  const value = [block('b1', {children: [span('s1', 'One'), span('s2')]})]
  const patch = {type: 'set', path: [{_key: 'b1'}, 'children', {_key: 's2'}], value: {...span('s2'), text: ''}}
  assert.deepEqual(applyFix(value, [patch]), [block('b1', {children: [span('s1', 'One'), span('s2', '')]})])
})

test('a block with empty or no children gets an empty span', () => {
  const add = (k: string) => [
    {type: 'setIfMissing', path: [{_key: k}, 'children'], value: []},
    {type: 'insert', path: [{_key: k}, 'children', 0], position: 'after' as const, items: [span('new', '')]},
  ]
  assert.deepEqual(applyFix([block('b1', {children: []})], add('b1')), [block('b1', {children: [span('new', '')]})])
  const {children: _, ...none} = block('b2')
  assert.deepEqual(applyFix([none], add('b2')), [{...none, children: [span('new', '')]}])
})

test('a block by index, a removed block, the value unset', () => {
  const {_key: _, ...nokey} = block('b1')
  assert.deepEqual(applyFix([nokey], [{type: 'set', path: [0], value: {...nokey, _key: 'k'}}]), [{...nokey, _key: 'k'}])
  assert.deepEqual(applyFix([block('a'), {_type: 'x', _key: 'b'}, block('c')], [{type: 'unset', path: [{_key: 'b'}]}]), [block('a'), block('c')])
  assert.equal(applyFix('text', [{type: 'unset', path: []}]), undefined)
})

test('a patch that cannot apply gives null, never a half-fixed value', () => {
  assert.equal(applyFix([block('b1')], [{type: 'set', path: [{_key: 'gone'}, 'children'], value: []}]), null)
  assert.equal(applyFix([block('b1')], [{type: 'diffMatchPatch', path: [{_key: 'b1'}, 'children', 0, 'text'], value: '@@'}]), null)
})

test("the card's words: the editor's kind in the studio's words, a position from 1, nb for each", () => {
  const r = (kind: string, values: Record<string, string | number | string[]>) => ({
    description: 'editor text',
    action: 'editor action',
    i18n: {description: `inputs.portable-text.invalid-value.${kind}.description`, values},
  })
  assert.deepEqual(fixWords(r('invalid-span-text', {key: 'b1', childKey: 's2'})), {description: FIX_WORDS['invalid-span-text'][0], action: 'Set empty text value', vars: {key: 'b1', childKey: 's2'}})
  assert.equal(fixWords(r('missing-key', {index: 0})).vars.index, 1)
  assert.equal(fixWords(r('orphaned-mark-defs', {key: 'b', unusedMarkDefs: ['m1', 'm2']})).vars.unusedMarkDefs, 'm1, m2')
  assert.deepEqual(fixWords(r('a-new-kind', {})), {description: 'editor text', action: 'editor action', vars: {}})
  const nb = fields as Record<string, string>
  for (const [d, a] of Object.values(FIX_WORDS)) assert.ok(nb[d] && nb[a], `nb for "${d}" and "${a}"`)
  for (const s of ['Invalid Portable Text value', 'Ignore']) assert.ok(nb[s], `nb for "${s}"`)
})
