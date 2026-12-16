#!/usr/bin/env node
// The desk slice's scorecard as one markdown table: the seven rows journeys/desk-slice-sbs.spec.ts
// records, the Phoenix desk and the TanStack Studio side by side. Reads the JSON each side's run
// left (evidence/, where the spec copies it: test-results/ is emptied by the next run). A side
// with no file prints "not run". The checks and their bars come from the files: the spec owns them.
//   node rig/desk-scorecard.mjs [desk.json] [studio.json] > SCORECARD.md
import {existsSync, readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

const here = (f) => fileURLToPath(new URL(`../evidence/${f}`, import.meta.url))
const [deskFile = here('desk-slice-desk.json'), oursFile = here('desk-slice-studio.json')] = process.argv.slice(2)
const read = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null)
const desk = read(deskFile)
const ours = read(oursFile)
const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ')
const verdict = (side, n) => {
  if (!side) return 'not run'
  const row = side.rows?.[n]
  return row ? `${row.pass ? 'PASS' : 'FAIL'}: ${row.summary}` : 'not run'
}

/** Rows 1 and 7 also compare the two sides: the same panes per URL, the same strips per width.
 *  Both ways: a URL or layout only one side recorded is a difference too. */
function alike(n) {
  const a = desk?.rows?.[n]
  const b = ours?.rows?.[n]
  if (!a || !b) return ''
  /** The keys whose value is missing on one side or not the same on both, in first-seen order. */
  const differing = (mine, theirs) => [...new Set([...mine.keys(), ...theirs.keys()])].filter((k) => !mine.has(k) || !theirs.has(k) || mine.get(k) !== theirs.get(k))
  if (n === 1) {
    // Strips are masked: ours draws a strip without its kind.
    const kinds = (u) => (u.kinds ?? []).map((k) => (k.endsWith('(strip)') ? 'strip' : k)).join(' ')
    const byUrl = (side) => new Map((side.urls ?? []).map((u) => [u.url, kinds(u)]))
    const mine = byUrl(a)
    const differ = differing(mine, byUrl(b))
    return differ.length ? `differ: ${differ.join(', ')}` : `same panes, ${mine.size} URLs`
  }
  if (n === 7) {
    const byKey = (side) => new Map((side.layouts ?? []).map((l) => [`${l.url} @${l.width}`, l]))
    const strips = (l) => (l.strips ?? []).join()
    const mine = byKey(a)
    const theirs = byKey(b)
    const toText = (m) => new Map([...m].map(([k, l]) => [k, strips(l)]))
    const differ = differing(toText(mine), toText(theirs))
    const widths = [...new Set(differ.map((k) => `${(mine.get(k) ?? theirs.get(k)).width}px`))]
    return differ.length ? `differ at ${widths.join(', ')}` : `same strips, ${mine.size} layouts`
  }
  return ''
}

const label = (side, file) => (side ? `${side.label} (${side.ran})` : `not run (${file.split('/').pop()})`)
console.log(`Desk slice scorecard. Dataset: ${desk?.dataset ?? ours?.dataset ?? '?'}.\n`)
console.log(`| # | check | pass bar | ${cell(label(desk, deskFile))} | ${cell(label(ours, oursFile))} | the two alike |`)
console.log('|---|---|---|---|---|---|')
for (const n of [1, 2, 3, 4, 5, 6, 7]) {
  const row = desk?.rows?.[n] ?? ours?.rows?.[n]
  console.log(`| ${n} | ${cell(row?.check ?? '')} | ${cell(row?.bar ?? '')} | ${cell(verdict(desk, n))} | ${cell(verdict(ours, n))} | ${cell(alike(n))} |`)
}
