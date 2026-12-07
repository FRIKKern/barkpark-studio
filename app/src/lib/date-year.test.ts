import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseDate} from './date-format.ts'

// A YY date reads as Sanity's moment reads it: a birth or archive date in the 1900s must not land in the 2000s.
test('a two-digit year: 69-99 is the 1900s, 00-68 the 2000s', () => {
  assert.equal(parseDate('15.03.85', 'DD.MM.YY')?.getFullYear(), 1985)
  assert.equal(parseDate('15.03.68', 'DD.MM.YY')?.getFullYear(), 2068)
  assert.equal(parseDate('01.01.69', 'DD.MM.YY')?.getFullYear(), 1969)
  assert.equal(parseDate('01.01.00', 'DD.MM.YY')?.getFullYear(), 2000)
})
