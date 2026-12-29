// Sanity's relative times (useRelativeTime, minimal with its temporal phrase), in English and Norwegian.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {relativeTime} from './relative-time.ts'

const now = Date.parse('2026-10-20T12:00:00Z')
const back = (sec: number) => new Date(now - sec * 1000).toISOString()

test('relative time: just now, Intl short phrases, yesterday and last week, then the date', () => {
  const cases: [number, string | null, string | null][] = [
    [5, null, null],
    [11, '11 sec. ago', 'for 11 sek siden'],
    [180, '3 min. ago', 'for 3 min siden'],
    [5 * 3600, '5 hr. ago', 'for 5 t siden'],
    [86_400, 'yesterday', 'i går'],
    [3 * 86_400, '3 days ago', 'for 3 d. siden'],
    [8 * 86_400, 'last week', 'forrige uke'],
    [20 * 86_400, '2 wk. ago', 'for 2 u. siden'],
    [45 * 86_400, 'Sep 5', '5. sep.'],
    [400 * 86_400, 'Sep 15, 2025', '15. sep. 2025'],
  ]
  for (const [sec, en, nb] of cases) {
    assert.equal(relativeTime(back(sec), 'en-US', now), en, `en ${sec}s`)
    assert.equal(relativeTime(back(sec), 'nb-NO', now), nb, `nb ${sec}s`)
  }
})

test('relative time: a date reads the given zone (UTC while hydrating, the browser after)', () => {
  const at = '2026-09-05T20:00:00Z'
  assert.equal(relativeTime(at, 'en-US', now), 'Sep 5')
  assert.equal(relativeTime(at, 'en-US', now, 'Pacific/Kiritimati'), 'Sep 6')
  assert.equal(relativeTime(at, 'nb-NO', now, 'Pacific/Kiritimati'), '6. sep.')
})

test("relative time, not minimal (Sanity's comments): long phrases, and the date with its time", () => {
  assert.equal(relativeTime(back(5 * 3600), 'en-US', now, 'UTC', false), '5 hours ago')
  assert.equal(relativeTime(back(180), 'nb-NO', now, 'UTC', false), 'for 3 minutter siden')
  assert.equal(relativeTime(back(86_400), 'en-US', now, 'UTC', false), 'yesterday')
  assert.equal(relativeTime(back(45 * 86_400), 'en-US', now, 'UTC', false), 'Sep 5, 2026, 12:00 PM')
})

test('relative time: an empty or unreadable date gives no phrase instead of throwing', () => {
  for (const iso of ['', 'not a date']) {
    assert.equal(relativeTime(iso, 'en-US', now), null, JSON.stringify(iso))
    assert.equal(relativeTime(iso, 'nb-NO', now, 'UTC', false), null, JSON.stringify(iso))
  }
})

test('relative time: days and weeks follow the displayed calendar once 24 hours have passed', () => {
  const zone = 'Europe/Oslo'
  const at = '2026-12-30T22:30:00Z'
  const nextYear = Date.parse('2026-12-31T23:30:00Z') // Jan 1 in Oslo, still Dec 31 in UTC
  assert.equal(relativeTime(at, 'en-US', nextYear, 'UTC'), 'yesterday')
  assert.equal(relativeTime(at, 'nb-NO', nextYear, 'UTC'), 'i går')
  assert.equal(relativeTime(at, 'en-US', nextYear, zone), '2 days ago')
  assert.equal(relativeTime(at, 'nb-NO', nextYear, zone), new Intl.RelativeTimeFormat('nb-NO', {style: 'short', numeric: 'auto'}).format(-2, 'day'))
  assert.equal(relativeTime('2026-12-25T22:30:00Z', 'nb-NO', nextYear, zone), 'forrige uke')
  assert.equal(relativeTime('2026-12-31T21:30:00Z', 'en-US', nextYear, zone), '2 hr. ago')
})

test('relative time: a short or long day in Oslo still counts as one calendar day', () => {
  const zone = 'Europe/Oslo'
  // Noon to noon across the spring change takes only 47 hours over two dates.
  assert.equal(relativeTime('2026-03-28T11:00:00Z', 'en-US', Date.parse('2026-03-30T10:00:00Z'), zone, false), '2 days ago')
  // In autumn, 00:30 on Saturday to 23:30 on Sunday takes 48 hours.
  const sunday = Date.parse('2026-10-25T22:30:00Z')
  assert.equal(relativeTime('2026-10-23T22:30:00Z', 'nb-NO', sunday, zone), 'i går')
  assert.equal(relativeTime('2026-10-24T22:30:00Z', 'en-US', sunday, zone), '24 hr. ago')
})
