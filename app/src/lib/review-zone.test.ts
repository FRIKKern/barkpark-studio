import {test} from 'node:test'
import assert from 'node:assert/strict'
import {reviewText} from './review-value.ts'

// Review changes shows a datetime on the clock its field shows: the field's own zone, not the editor's.

test('review changes: a datetime reads in the field displayTimeZone, as the input shows it', () => {
  const field = {type: 'datetime', options: {displayTimeZone: 'America/New_York'}}
  const text = reviewText(field, '2026-07-01T13:00:00.000Z')!
  assert.ok(text.startsWith('2026-07-01 09:00'), text)
  // The editor's own pick wins over the field's zone.
  assert.ok(reviewText(field, '2026-07-01T13:00:00.000Z', 'Asia/Tokyo')!.startsWith('2026-07-01 22:00'))
  // Switching off: an old pick doesn't count.
  const fixed = {type: 'datetime', options: {displayTimeZone: 'America/New_York', allowTimeZoneSwitch: false}}
  assert.ok(reviewText(fixed, '2026-07-01T13:00:00.000Z', 'Asia/Tokyo')!.startsWith('2026-07-01 09:00'))
})
