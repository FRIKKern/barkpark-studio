import {test} from 'node:test'
import assert from 'node:assert/strict'
import {formatDate, formatWall, parseDate, parseWall} from './date-format.ts'
import {instantIn, wallIn} from './field-zone.ts'

// Sanity's timeFormat 'HH:mm:ss': the seconds show, read back and are kept, not a literal 'ss'.
test('a time format with seconds shows and keeps the seconds', () => {
  const d = new Date(2026, 9, 13, 9, 5, 7)
  assert.equal(formatDate(d, 'YYYY-MM-DD HH:mm:ss'), '2026-10-13 09:05:07')
  assert.equal(formatDate(d, 'H:m:s'), '9:5:7')
  assert.equal(parseDate('2026-10-13 09:05:07', 'YYYY-MM-DD HH:mm:ss')?.getSeconds(), 7)
  assert.equal(parseDate('2026-10-13 09:05:07', 'YYYY-MM-DD HH:mm:ss')?.getTime(), d.getTime())
  // A second past 59 is refused; a format with no seconds stays on the minute.
  assert.equal(parseDate('2026-10-13 09:05:61', 'YYYY-MM-DD HH:mm:ss'), undefined)
  assert.equal(parseDate('2026-10-13 09:05:60', 'YYYY-MM-DD HH:mm:ss'), undefined)
  assert.equal(parseDate('2026-10-13 09:05', 'YYYY-MM-DD HH:mm')?.getSeconds(), 0)
  assert.equal(formatWall({year: 2026, month: 10, day: 13, hour: 9, minute: 5}, 'HH:mm:ss'), '09:05:00')
})

test('a field zone keeps the seconds both ways', () => {
  const w = parseWall('2026-07-01 09:00:42', 'YYYY-MM-DD HH:mm:ss')!
  assert.equal(w.second, 42)
  const at = instantIn(w, 'America/New_York')
  assert.equal(at.toISOString(), '2026-07-01T13:00:42.000Z')
  assert.equal(formatWall(wallIn(at, 'America/New_York'), 'HH:mm:ss'), '09:00:42')
})
