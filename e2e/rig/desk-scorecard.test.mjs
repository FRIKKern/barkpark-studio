// desk-scorecard (node --test rig/desk-scorecard.test.mjs): the last column ("the two alike")
// compares rows 1 and 7 both ways. DESK_SCORECARD=<path> runs another copy of the script (the old
// one, to see red).
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {after, test} from 'node:test'
import {fileURLToPath} from 'node:url'

const SCRIPT = process.env.DESK_SCORECARD ?? fileURLToPath(new URL('./desk-scorecard.mjs', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'desk-scorecard-'))
after(() => rmSync(dir, {recursive: true, force: true}))
let n = 0

// Synthetic runs in the shape journeys/desk-slice-sbs.spec.ts writes.
const url = (u, kinds) => ({url: u, kinds})
const layout = (u, width, strips) => ({url: u, width, strips})
const side = (label, {urls, layouts}) => ({
  label,
  ran: '2026-12-16T10:00:00.000Z',
  dataset: 'synthetic',
  rows: {
    1: {check: 'panes per URL', bar: 'all', pass: true, summary: 'ok', urls},
    7: {check: 'strips per width', bar: 'all', pass: true, summary: 'ok', layouts},
  },
})
const URLS = [url('/desk/post', ['list', 'editor(strip)']), url('/desk/author', ['list'])]
const LAYOUTS = [layout('/desk/post', 1280, ['list', 'editor']), layout('/desk/post', 800, ['editor'])]

/** Run the scorecard on two sides; return row n's last column. */
function lastColumn(desk, studio, row) {
  const deskFile = join(dir, `desk-${++n}.json`)
  const studioFile = join(dir, `studio-${n}.json`)
  writeFileSync(deskFile, JSON.stringify(desk))
  writeFileSync(studioFile, JSON.stringify(studio))
  const r = spawnSync(process.execPath, [SCRIPT, deskFile, studioFile], {encoding: 'utf8', env: {PATH: process.env.PATH}})
  assert.equal(r.status, 0, r.stderr)
  const line = r.stdout.split('\n').find((l) => l.startsWith(`| ${row} |`))
  assert.ok(line, `row ${row} missing:\n${r.stdout}`)
  return line.split(/(?<!\\)\|/).at(-2).trim()
}

test('the same URLs and layouts on both sides read same', () => {
  const desk = side('desk', {urls: URLS, layouts: LAYOUTS})
  const studio = side('studio', {urls: [url('/desk/post', ['list', 'strip']), URLS[1]], layouts: LAYOUTS})
  assert.equal(lastColumn(desk, studio, 1), 'same panes, 2 URLs')
  assert.equal(lastColumn(desk, studio, 7), 'same strips, 2 layouts')
})

test('a URL only studio.json recorded makes row 1 read differ', () => {
  const desk = side('desk', {urls: URLS, layouts: LAYOUTS})
  const studio = side('studio', {urls: [...URLS, url('/desk/extra', ['list'])], layouts: LAYOUTS})
  assert.equal(lastColumn(desk, studio, 1), 'differ: /desk/extra')
})

test('a layout only studio.json recorded makes row 7 read differ', () => {
  const desk = side('desk', {urls: URLS, layouts: LAYOUTS})
  const studio = side('studio', {urls: URLS, layouts: [...LAYOUTS, layout('/desk/post', 400, ['editor'])]})
  assert.equal(lastColumn(desk, studio, 7), 'differ at 400px')
})

test('a URL or layout only the desk recorded still reads differ', () => {
  const desk = side('desk', {urls: URLS, layouts: LAYOUTS})
  const studio = side('studio', {urls: URLS.slice(0, 1), layouts: LAYOUTS.slice(0, 1)})
  assert.equal(lastColumn(desk, studio, 1), 'differ: /desk/author')
  assert.equal(lastColumn(desk, studio, 7), 'differ at 800px')
})
