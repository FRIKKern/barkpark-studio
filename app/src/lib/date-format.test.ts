import {test} from 'node:test'
import assert from 'node:assert/strict'
import {formatDate, onTimeStep, parseDate} from './date-format.ts'

// The field-type matrix's dateFormat/timeFormat: what is shown is what reads back, and a
// day that doesn't exist never lands (a silent wrong date is the risk here).
test('formats and reads back Sanity formats', () => {
  const d = new Date(2026, 9, 13, 9, 5)
  for (const f of ['YYYY-MM-DD HH:mm', 'DD.MM.YYYY HH:mm', 'D/M/YY h:mm A', '[at] HH:mm [on] DD.MM.YYYY'])
    assert.equal(parseDate(formatDate(d, f), f)?.getTime(), d.getTime(), f)
  assert.equal(formatDate(d, 'DD.MM.YYYY'), '13.10.2026')
  // Sanity's schedule dialog (task-7821e8da66b7d5a9).
  assert.equal(formatDate(new Date(2026, 9, 16, 18, 47), 'MMM D, YYYY HH:mm'), 'Oct 16, 2026 18:47')
  assert.equal(parseDate('oct 16, 2026 18:47', 'MMM D, YYYY HH:mm')?.getTime(), new Date(2026, 9, 16, 18, 47).getTime())
  assert.equal(parseDate('Okt 16, 2026 18:47', 'MMM D, YYYY HH:mm'), undefined)
  assert.equal(formatDate(new Date(2026, 9, 13, 15, 30), 'h:mm a'), '3:30 pm')
})

test('refuses text that is not in the format, or a day that does not exist', () => {
  assert.equal(parseDate('2026-10-13', 'DD.MM.YYYY'), undefined)
  assert.equal(parseDate('31.02.2026', 'DD.MM.YYYY'), undefined)
  assert.equal(parseDate('13.10.2026 25:00', 'DD.MM.YYYY HH:mm'), undefined)
  assert.equal(parseDate('13/10/26 13:30 PM', 'D/M/YY h:mm A'), undefined)
  assert.equal(parseDate('13/10/26 0:30 AM', 'D/M/YY h:mm A'), undefined)
  assert.equal(parseDate('13/10/26 12:30 AM', 'D/M/YY h:mm A')?.getTime(), new Date(2026, 9, 13, 0, 30).getTime())
})

// A full month name, an ordinal day and a weekday (Sanity's 'MMMM Do YYYY'): shown and read back.
test('full month, ordinal day and weekday show and read back', () => {
  const d = new Date(2026, 9, 4)
  assert.equal(formatDate(d, 'MMMM Do YYYY'), 'October 4th 2026')
  assert.equal(parseDate('October 4th 2026', 'MMMM Do YYYY')?.getTime(), d.getTime())
  assert.equal(formatDate(d, 'dddd D. MMMM'), 'Sunday 4. October')
  assert.equal(formatDate(parseDate('Sunday 4. October', 'dddd D. MMMM')!, 'dddd D. MMMM'), 'Sunday 4. October')
  assert.equal(formatDate(new Date(2026, 9, 1), 'ddd Do'), 'Thu 1st')
  assert.equal(formatDate(new Date(2026, 9, 12), 'Do'), '12th')
  assert.equal(formatDate(new Date(2026, 9, 23), 'Do'), '23rd')
  for (const f of ['MMMM Do YYYY', 'dddd D. MMMM YYYY', 'ddd, MMM Do YYYY HH:mm'])
    assert.equal(parseDate(formatDate(new Date(2026, 9, 13, 9, 5), f), f)?.getTime(), new Date(2026, 9, 13, 9, 5).getTime(), f)
  // 4 October 2026 is a Sunday; a wrong weekday or month name is refused, not stored.
  assert.equal(parseDate('Monday 4. October 2026', 'dddd D. MMMM YYYY'), undefined)
  assert.equal(parseDate('Oktober 4th 2026', 'MMMM Do YYYY'), undefined)
})

// task-08d777306df00a8d: a typed or picked time lands on the step's grid, as Sanity's.
test('a time steps down to the grid; no step keeps the minute', () => {
  const at = (h: number, m: number) => new Date(2026, 9, 14, h, m)
  assert.equal(onTimeStep(at(9, 7), 15).getTime(), at(9, 0).getTime())
  assert.equal(onTimeStep(at(14, 37), 15).getTime(), at(14, 30).getTime())
  assert.equal(onTimeStep(at(9, 45), 15).getTime(), at(9, 45).getTime())
  assert.equal(onTimeStep(at(9, 7)).getTime(), at(9, 7).getTime())
})
