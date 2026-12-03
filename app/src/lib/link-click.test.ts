import assert from 'node:assert/strict'
import {test} from 'node:test'
import {linkPress, structureHref} from './link-click.ts'

const press = (over: Partial<Parameters<typeof linkPress>[0]> = {}) => ({button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...over})

test('a plain left press opens the search result in place', () => {
  assert.equal(linkPress(press()), 'here')
})

test('a modifier press or the middle button leaves the result to the browser (a new tab)', () => {
  for (const mod of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const) assert.equal(linkPress(press({[mod]: true})), 'browser', mod)
  assert.equal(linkPress(press({button: 1})), 'browser')
  assert.equal(linkPress(press({button: 1, metaKey: true})), 'browser')
})

test('the right button (the context menu) and the side buttons do nothing of ours', () => {
  for (const button of [2, 3, 4]) assert.equal(linkPress(press({button})), 'none', String(button))
  assert.equal(linkPress(press({button: 2, ctrlKey: true})), 'none')
})

test("a result's href is its type's list and the document, the id encoded", () => {
  assert.equal(structureHref({_type: 'post', _publishedId: 'abc'}), '/structure/post;abc')
  assert.equal(structureHref({_type: 'post', _publishedId: 'a b;c/d'}), '/structure/post;a%20b%3Bc%2Fd')
})
