// J64: the share menu says when a shared preview link stops working, in English and Norwegian.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {linkExpiry} from './share-expiry.ts'
import presentation from '../i18n/nb/presentation.ts'

const nb: Record<string, string> = presentation
const fill = (s: string, vars?: Record<string, string>) => (vars ? s.replace(/\{(\w+)\}/g, (all, k: string) => vars[k] ?? all) : s)
const en = (s: string, vars?: Record<string, string>) => fill(s, vars)
const no = (s: string, vars?: Record<string, string>) => fill(nb[s] ?? `MISSING ${s}`, vars)

const now = Date.parse('2026-12-02T10:00:00Z')
const at = (ms: number) => new Date(now + ms).toISOString()

test('share expiry: hours left, with the date in the studio zone', () => {
  const left = at(24 * 3_600_000 - 60_000) // a link minted a minute ago
  const line = linkExpiry(left, en, 'en-US', now, 'Europe/Oslo')!
  assert.match(line, /^The link works until Dec 3, 2026, 10:59\sAM \(in 23 hours\)$/)
  assert.match(linkExpiry(left, no, 'nb-NO', now, 'Europe/Oslo')!, /^Lenken virker til 3\. des\. 2026, 10:59 \(om 23 timer\)$/)
  assert.match(linkExpiry(left, en, 'en-US', now, 'UTC')!, /9:59\sAM/)
})

test('share expiry: under one hour reads in minutes, never less than one', () => {
  assert.match(linkExpiry(at(40 * 60_000 + 30_000), en, 'en-US', now)!, /\(in 40 minutes\)$/)
  assert.match(linkExpiry(at(20_000), en, 'en-US', now)!, /\(in 1 minute\)$/)
  assert.match(linkExpiry(at(40 * 60_000), no, 'nb-NO', now)!, /\(om 40 minutter\)$/)
})

test('share expiry: past, and an unreadable date', () => {
  assert.equal(linkExpiry(at(0), en, 'en-US', now), 'The link has stopped working')
  assert.equal(linkExpiry(at(-5_000), no, 'nb-NO', now), 'Lenken har sluttet å virke')
  assert.equal(linkExpiry('', en, 'en-US', now), null)
})
