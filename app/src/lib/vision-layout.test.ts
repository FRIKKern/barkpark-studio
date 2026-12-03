// Vision's dividers: their sizes clamped, and the kept layout read back safely.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {clampSize, EDITOR_MIN_HEIGHT, parseLayout, QUERY_MIN_WIDTH} from './vision-layout.ts'

test('layout: a size stays between its minimum and the room there is, in whole pixels', () => {
  assert.equal(clampSize(500, 240, 800), 500)
  assert.equal(clampSize(100, 240, 800), 240)
  assert.equal(clampSize(1200, 240, 800), 800)
  assert.equal(clampSize(300.6, 240, 800), 301)
  // A narrow window has no room for both: the minimum wins.
  assert.equal(clampSize(500, 240, 100), 240)
})

test('layout: the kept sizes come back; anything else is the default', () => {
  assert.deepEqual(parseLayout('{"queryWidth": 480, "queryHeight": 300}'), {queryWidth: 480, queryHeight: 300})
  assert.deepEqual(parseLayout('{"queryWidth": 480.4}'), {queryWidth: 480})
  assert.deepEqual(parseLayout(null), {})
  assert.deepEqual(parseLayout(undefined), {})
  assert.deepEqual(parseLayout(''), {})
  assert.deepEqual(parseLayout('{oops'), {})
  assert.deepEqual(parseLayout('[480]'), {})
  assert.deepEqual(parseLayout('480'), {})
  assert.deepEqual(parseLayout('{"queryWidth": "480", "queryHeight": null}'), {})
  assert.deepEqual(parseLayout('{"queryWidth": 1e999}'), {})
  assert.deepEqual(parseLayout(`{"queryWidth": ${QUERY_MIN_WIDTH - 1}, "queryHeight": ${EDITOR_MIN_HEIGHT - 1}}`), {})
  assert.deepEqual(parseLayout('{"queryHeight": 200, "other": 1}'), {queryHeight: 200})
})
