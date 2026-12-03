import {test} from 'node:test'
import assert from 'node:assert/strict'
import fields from '../i18n/nb/fields.ts'
import {dayName, monthGrid, weekdayInitials, weekdayLong, weekdayShort, weekStart} from './calendar-days.ts'

// The Releases calendar and the date picker share one week: Sunday first in English (Sanity's),
// Monday first in Norwegian, with the calendar keys' words.
const nb = (k: string) => (fields as Record<string, string>)[k] ?? k.slice(k.indexOf('\u0004') + 1)
const en = (k: string) => k.slice(k.indexOf('\u0004') + 1)
const key = (d: Date) => d.toISOString().slice(0, 10)

test('nb grid starts Monday; en on Sunday; whole weeks the month touches', () => {
  assert.equal(weekStart('nb-NO'), 1)
  assert.equal(weekStart('en'), 0)
  // October 2026: the 1st is a Thursday.
  const nbOct = monthGrid(2026, 9, 'nb-NO')
  assert.equal(key(nbOct[0]!), '2026-09-28')
  assert.equal(nbOct[0]!.getUTCDay(), 1)
  assert.equal(nbOct.length, 35)
  assert.equal(key(nbOct.at(-1)!), '2026-11-01')
  const enOct = monthGrid(2026, 9, 'en')
  assert.equal(key(enOct[0]!), '2026-09-27')
  assert.equal(enOct[0]!.getUTCDay(), 0)
  assert.equal(enOct.length, 35)
  // February 2026 starts on a Sunday: English needs four weeks, Norwegian five (the 1st ends its first week).
  assert.equal(monthGrid(2026, 1, 'en').length, 28)
  assert.equal(key(monthGrid(2026, 1, 'nb-NO')[0]!), '2026-01-26')
  assert.equal(monthGrid(2026, 1, 'nb-NO').length, 35)
  // A month whose 1st is a Monday opens on it in Norwegian (June 2026).
  assert.equal(key(monthGrid(2026, 5, 'nb-NO')[0]!), '2026-06-01')
})

test('weekday heads: Norwegian initials and names, Monday first; English as before', () => {
  assert.deepEqual(weekdayInitials('nb-NO', nb), ['M', 'T', 'O', 'T', 'F', 'L', 'S'])
  assert.deepEqual(weekdayShort('nb-NO', nb), ['Man', 'Tir', 'Ons', 'Tor', 'Fre', 'Lør', 'Søn'])
  assert.deepEqual(weekdayInitials('en', en), ['S', 'M', 'T', 'W', 'T', 'F', 'S'])
  assert.deepEqual(weekdayShort('en', en), ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'])
  // The column headers' names stay in the same order as the letters.
  assert.deepEqual(weekdayLong('nb-NO'), ['mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag', 'søndag'])
  assert.deepEqual(weekdayLong('en'), ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'])
})

test("a day's button name: Norwegian words, English as toDateString, the day itself", () => {
  assert.equal(dayName(2026, 8, 28, 'nb-NO'), 'mandag 28. september 2026')
  assert.equal(dayName(2026, 8, 28, 'en'), 'Mon Sep 28 2026')
  assert.equal(dayName(2026, 8, 5, 'en'), new Date(2026, 8, 5).toDateString())
  // Every cell names its own day, whatever this computer's zone.
  for (const d of monthGrid(2026, 9, 'nb-NO')) assert.match(dayName(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 'nb-NO'), new RegExp(`^\\S+ ${d.getUTCDate()}\\. `))
})
