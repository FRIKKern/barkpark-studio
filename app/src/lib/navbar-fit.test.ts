import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fitTools} from './navbar-fit.ts'

// Structure, Dashboard, Presentation, Vision, Media, a custom tool, Releases.
const widths = [80, 90, 100, 60, 60, 70, 75]
const total = widths.reduce((a, b) => a + b, 0)

test('fitTools: with room for every tab, all stay and no More menu', () => {
  assert.deepEqual(fitTools(widths, total, 32, 0), {shown: [0, 1, 2, 3, 4, 5, 6], folded: []})
  assert.deepEqual(fitTools(widths, 2000, 32, -1), {shown: [0, 1, 2, 3, 4, 5, 6], folded: []})
  assert.deepEqual(fitTools([], 0, 32, -1), {shown: [], folded: []})
})

test('fitTools: the last two fold into More, which takes its own room', () => {
  // 80+90+100+60+60 = 390, plus More 32 = 422: the custom tool and Releases go.
  assert.deepEqual(fitTools(widths, 430, 32, 0), {shown: [0, 1, 2, 3, 4], folded: [5, 6]})
  // One px short of all: Releases folds, and More takes its place.
  assert.deepEqual(fitTools(widths, total - 1, 32, 1), {shown: [0, 1, 2, 3, 4, 5], folded: [6]})
})

test('fitTools: the active tool stays in the bar when it would fold', () => {
  // Releases open (75): it stays, the tabs before it give way from the end (430 - 32 - 75 = 323 = 80+90+100+53).
  assert.deepEqual(fitTools(widths, 430, 32, 6), {shown: [0, 1, 2, 6], folded: [3, 4, 5]})
  // The custom tool open (70): 430 - 32 - 70 = 328, Vision's 60 no longer fits after 270.
  assert.deepEqual(fitTools(widths, 430, 32, 5), {shown: [0, 1, 2, 5], folded: [3, 4, 6]})
  // An active tool already in the bar changes nothing.
  assert.deepEqual(fitTools(widths, 430, 32, 2), {shown: [0, 1, 2, 3, 4], folded: [5, 6]})
})

test('fitTools: no room at all keeps only the active tool; with none open, everything folds', () => {
  assert.deepEqual(fitTools(widths, 50, 32, 3), {shown: [3], folded: [0, 1, 2, 4, 5, 6]})
  assert.deepEqual(fitTools(widths, 50, 32, -1), {shown: [], folded: [0, 1, 2, 3, 4, 5, 6]})
})
