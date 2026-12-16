// shard-files --update with no run ids refuses: it would record every spec as 0 s and wipe the
// times CI shards by. Runs a copy of the script in a temp tree, so the real e2e/durations.json is never at risk.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'

const repo = new URL('../', import.meta.url)

test('shard-files --update with no run ids exits non-zero, names <run>:<attempt>, and leaves durations.json as it was', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'shard-files-'))
  t.after(() => rmSync(root, {recursive: true, force: true}))
  for (const d of ['scripts/lib', 'e2e/journeys']) mkdirSync(join(root, d), {recursive: true})
  for (const f of ['scripts/shard-files.mjs', 'scripts/lib/shard-plan.mjs', 'e2e/time-cap.mjs']) copyFileSync(new URL(f, repo), join(root, f))
  writeFileSync(join(root, 'e2e/journeys/a.spec.ts'), '')
  const durations = `${JSON.stringify({'a.spec.ts': 12.3}, null, 2)}\n`
  writeFileSync(join(root, 'e2e/durations.json'), durations)

  const r = spawnSync(process.execPath, [join(root, 'scripts/shard-files.mjs'), '--update'], {encoding: 'utf8'})
  assert.notEqual(r.status, 0, `exited ${r.status}: ${r.stdout}`)
  assert.match(r.stderr, /usage: .*--update <run>(:<attempt>)?/)
  assert.match(r.stderr, /<run>:<attempt>/)
  assert.equal(readFileSync(join(root, 'e2e/durations.json'), 'utf8'), durations)
})
