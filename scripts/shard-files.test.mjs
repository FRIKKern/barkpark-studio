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

// --update books each shard's cold start (browser launch, first page load) apart, as _coldStart,
// not to whichever spec ran first. Synthetic CI logs, served by a stand-in `gh` on PATH.
const TRUE = {'a.spec.ts': 3.1, 'b.spec.ts': 2, 'c.spec.ts': 4, 'd.spec.ts': 1}
const COLD = 2.8
/** A job's log: the cold start, then each spec's one test in order (t0 + jitter keeps runs apart). */
const jobLog = (cold, order, jitter = 0) => {
  let t = Date.parse('2026-12-01T10:00:00.000Z')
  const at = () => new Date(t).toISOString()
  const lines = [`${at()} Running ${order.length} tests using 1 worker`]
  t += cold * 1000
  order.forEach((f, i) => {
    t += (TRUE[f] + jitter) * 1000
    lines.push(`${at()}   ✓  ${i + 1} [studio] › journeys/${f}:3:1 › runs ${f} (1.0s)`)
  })
  return `${lines.join('\n')}\n`
}
// Two shards ({a, b} and {c, d}); r1 and r2 run a and c first, r3 runs b and d first.
const RUNS = {
  r1: [jobLog(2.8, ['a.spec.ts', 'b.spec.ts']), jobLog(2.6, ['c.spec.ts', 'd.spec.ts'], 0.1)],
  r2: [jobLog(3.0, ['a.spec.ts', 'b.spec.ts'], 0.1), jobLog(2.7, ['c.spec.ts', 'd.spec.ts'])],
  r3: [jobLog(2.9, ['b.spec.ts', 'a.spec.ts']), jobLog(2.8, ['d.spec.ts', 'c.spec.ts'], -0.1)],
}

/** A temp tree with a copy of the script, specs a–d, the runs behind a stand-in gh, and `durations`. */
function tree(t, durations) {
  const root = mkdtempSync(join(tmpdir(), 'shard-files-'))
  t.after(() => rmSync(root, {recursive: true, force: true}))
  for (const d of ['scripts/lib', 'e2e/journeys', 'bin', 'gh/runs', 'gh/jobs']) mkdirSync(join(root, d), {recursive: true})
  for (const f of ['scripts/shard-files.mjs', 'scripts/lib/shard-plan.mjs', 'e2e/time-cap.mjs']) copyFileSync(new URL(f, repo), join(root, f))
  for (const f of Object.keys(TRUE)) writeFileSync(join(root, 'e2e/journeys', f), "test('runs in CI', () => {})\n")
  for (const [run, jobs] of Object.entries(RUNS)) {
    writeFileSync(join(root, 'gh/runs', run), jobs.map((_, i) => `${run}-${i}\n`).join(''))
    jobs.forEach((log, i) => writeFileSync(join(root, 'gh/jobs', `${run}-${i}`), log))
  }
  // gh api repos/{owner}/{repo}/actions/runs/<run>/jobs -q … | gh api …/actions/jobs/<job>/logs
  writeFileSync(join(root, 'bin/gh'), `#!${process.execPath}
const {readFileSync} = require('node:fs')
const path = process.argv[3]
const m = /actions\\/runs\\/([^/]+)(?:\\/attempts\\/\\d+)?\\/jobs$/.exec(path) ?? /actions\\/jobs\\/([^/]+)\\/logs$/.exec(path)
process.stdout.write(readFileSync(${JSON.stringify(join(root, 'gh'))} + (path.endsWith('/logs') ? '/jobs/' : '/runs/') + m[1], 'utf8'))
`, {mode: 0o755})
  writeFileSync(join(root, 'e2e/durations.json'), `${JSON.stringify(durations, null, 2)}\n`)
  return root
}
const update = (root, runs) => {
  const r = spawnSync(process.execPath, [join(root, 'scripts/shard-files.mjs'), '--update', ...runs], {encoding: 'utf8', env: {...process.env, PATH: `${join(root, 'bin')}:${process.env.PATH}`}})
  assert.equal(r.status, 0, `--update ${runs.join(' ')} exited ${r.status}: ${r.stderr}`)
  return JSON.parse(readFileSync(join(root, 'e2e/durations.json'), 'utf8'))
}
const near = (got, want, what) => assert.ok(Math.abs(got - want) <= 0.5, `${what}: ${got} s, want ${want} s ± 0.5`)
// A record from before the cold start was kept apart: each shard's first spec carries it.
const LEGACY = {'a.spec.ts': 5.9, 'b.spec.ts': 2, 'c.spec.ts': 6.8, 'd.spec.ts': 1}

test('--update from runs that ran a spec first and later books the cold start apart, not to the spec', (t) => {
  const got = update(tree(t, LEGACY), ['r1', 'r2', 'r3'])
  for (const [f, s] of Object.entries(TRUE)) near(got[f], s, f)
  near(got._coldStart, COLD, '_coldStart')
})

test('re-records from runs with different shard orders give each spec the same time within 0.5 s', (t) => {
  const clean = update(tree(t, LEGACY), ['r1', 'r2', 'r3'])
  const aFirst = update(tree(t, clean), ['r1'])
  const bFirst = update(tree(t, clean), ['r3'])
  for (const f of Object.keys(TRUE)) near(aFirst[f], bFirst[f], `${f}, a and c first against b and d first`)
})

test('the plan counts one cold start per shard that has a spec', async () => {
  const {plan} = await import(new URL('lib/shard-plan.mjs', import.meta.url))
  const specs = Object.keys(TRUE)
  const p = plan(3, {_coldStart: COLD, ...TRUE}, specs, () => true)
  assert.deepEqual(p.groups.map((g) => g.files.length), [1, 1, 2])
  for (const g of p.groups) {
    const own = g.files.reduce((s, f) => s + TRUE[f.replace('journeys/', '')], 0)
    assert.ok(Math.abs(g.secs - (own + COLD)) < 1e-6, `${g.files.join(' + ')} plans ${g.secs} s, its specs ${own} s + one ${COLD} s cold start`)
  }
  assert.equal(p.median, 3.1, 'the cold start is not a spec: the median is of specs only')
  assert.deepEqual(plan(5, {_coldStart: COLD, ...TRUE}, specs, () => true).groups.map((g) => g.secs).at(-1), 0, 'a shard with no spec pays no cold start')
})

// error-listener.spec's test.fail() tests pass by failing, and the list reporter marks them ✘
// like a real failure. Those count; a real failure (one the reporter numbers, "1) [studio] › …")
// does not. The lines are from CI's e2e run 49817951069 (ci-1): 0.9 s of wall time, 0.2 s
// recorded when every ✘ was left out.
const at = (s) => `2026-12-16T14:19:${s}Z`
const result = (s, mark, n, where, title) => `${at(s)}   ${mark}  ${n} [studio] › journeys/${where} › ${title}`
const ERROR_LISTENER = [
  `${at('42.7134928')} Running 19 tests using 1 worker`,
  result('47.1213353', '✓', 1, 'dashboard.spec.ts:9:1', 'dashboard: widgets show their rows (4.3s)'),
  result('47.4010310', '✘', 2, 'error-listener.spec.ts:14:6', 'rig: an uncaught page error fails the test (226ms)'),
  result('47.6510234', '✘', 3, 'error-listener.spec.ts:20:6', "rig: the studio's error screen fails the test (225ms)"),
  result('47.8215568', '✓', 4, 'error-listener.spec.ts:25:1', 'rig: an error the test allows does not fail it (142ms)'),
  result('48.0561065', '✘', 5, 'error-listener.spec.ts:33:6', 'rig: an error thrown as the test ends fails it (206ms)'),
  result('49.7462835', '✓', 6, 'footer-live.spec.ts:41:1', 'a toast sits in exactly one live region (1.7s)'),
]

test("an expected failure's ✘ (test.fail) counts to its spec: error-listener records its 0.9 s wall time", async () => {
  const {specTimes} = await import(new URL('lib/shard-plan.mjs', import.meta.url))
  const {times} = specTimes(`${ERROR_LISTENER.join('\n')}\n${at('50.0000000')}   19 passed (53.6s)\n`)
  near(times['error-listener.spec.ts'], 0.93, 'error-listener.spec.ts')
  assert.ok(times['error-listener.spec.ts'] >= 0.9, `error-listener.spec.ts: ${times['error-listener.spec.ts']} s, want its 0.9 s wall time, not 0.2 s`)
})

test('a real failure in a failing shard is still left out, an expected failure beside it still counts', async () => {
  const {specTimes} = await import(new URL('lib/shard-plan.mjs', import.meta.url))
  const log = [
    ...ERROR_LISTENER,
    result('59.7462835', '✘', 7, 'save-faults.spec.ts:8:1', 'a save times out (10.0s)'),
    `${at('59.8000000')}   1) [studio] › journeys/save-faults.spec.ts:8:1 › a save times out `,
    `${at('59.8000001')}     Error: Timed out 10000ms`,
    `${at('59.9000000')}   1 failed`,
    `${at('59.9000001')}     [studio] › journeys/save-faults.spec.ts:8:1 › a save times out `,
    `${at('59.9000002')}   18 passed (57.2s)`,
  ].join('\n')
  const {times} = specTimes(log)
  assert.ok(!('save-faults.spec.ts' in times), `a failed test is not its spec's time: ${times['save-faults.spec.ts']} s`)
  assert.ok(times['error-listener.spec.ts'] >= 0.9, `error-listener.spec.ts: ${times['error-listener.spec.ts']} s`)
  near(times['footer-live.spec.ts'], 1.7, 'footer-live.spec.ts')
})

test('a test the global timeout interrupts (listed under "1 interrupted", not numbered) is left out', async () => {
  const {specTimes} = await import(new URL('lib/shard-plan.mjs', import.meta.url))
  const log = [
    ...ERROR_LISTENER,
    result('59.7462835', '✘', 7, 'save-faults.spec.ts:8:1', 'a save times out (10.0s)'),
    `${at('59.9000000')}   1 interrupted`,
    `${at('59.9000001')}     [studio] › journeys/save-faults.spec.ts:8:1 › a save times out `,
    `${at('59.9000002')}   18 passed (60.0s)`,
  ].join('\n')
  const {times} = specTimes(log)
  assert.ok(!('save-faults.spec.ts' in times), `an interrupted test is not its spec's time: ${times['save-faults.spec.ts']} s`)
  assert.ok(times['error-listener.spec.ts'] >= 0.9, `error-listener.spec.ts: ${times['error-listener.spec.ts']} s`)
})
