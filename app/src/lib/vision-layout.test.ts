// Vision's dividers: sizes stay in bounds, and what was kept reads back or falls back.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {clampHeight, clampWidth, fitLayout, parseLayout} from './vision-layout.ts'

test('vision layout: the query column keeps 240 px, and leaves the result 240 px', () => {
  assert.equal(clampWidth(500, 1200), 500)
  assert.equal(clampWidth(100, 1200), 240)
  assert.equal(clampWidth(1100, 1200), 960)
  assert.equal(clampWidth(400.6, 1200), 401)
  // Too little room for both: the query keeps its minimum.
  assert.equal(clampWidth(300, 400), 240)
  assert.equal(clampWidth(500, NaN), 500)
})

test('vision layout: the query editor keeps 64 px, and leaves Params 64 px', () => {
  assert.equal(clampHeight(300, 800), 300)
  assert.equal(clampHeight(10, 800), 64)
  assert.equal(clampHeight(790, 800), 736)
})

test('vision layout: a kept size reads back; anything else is the default', () => {
  assert.deepEqual(parseLayout('{"width": 520, "height": 300}'), {width: 520, height: 300})
  assert.deepEqual(parseLayout(null), {})
  assert.deepEqual(parseLayout('not json'), {})
  assert.deepEqual(parseLayout('[1, 2]'), {})
  assert.deepEqual(parseLayout('null'), {})
  assert.deepEqual(parseLayout('{"width": "wide", "height": null}'), {})
  assert.deepEqual(parseLayout('{"width": 1e999}'), {})
  assert.deepEqual(parseLayout('{"width": 12, "height": 3}'), {width: 240, height: 64})
})

test('vision layout: a kept size fits the room there is now', () => {
  assert.deepEqual(fitLayout({width: 2000, height: 900}, {width: 1000, height: 600}), {width: 760, height: 536})
  assert.deepEqual(fitLayout({width: 500}, {width: 1000, height: 600}), {width: 500})
  assert.deepEqual(fitLayout({width: 500}, {}), {width: 500})
  assert.deepEqual(fitLayout({}, {width: 1000}), {})
})
