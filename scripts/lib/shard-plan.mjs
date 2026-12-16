// How CI's e2e groups are planned (scripts/shard-files.mjs prints one group's spec files; the
// unit test scripts/lib/shard-plan.test.mjs holds every group at or under PLAN_LINE_S, written beside
// the 60 s cap in e2e/time-cap.mjs).
import {readdirSync, readFileSync} from 'node:fs'

export {PLAN_LINE_S} from '../../e2e/time-cap.mjs'

const DIR = new URL('../../e2e/journeys/', import.meta.url)
export const DURATIONS = new URL('../../e2e/durations.json', import.meta.url)

// e2e/durations.json's one key that is not a spec: the seconds each shard pays once before its
// first spec's first result (browser launch, first page load). Booked to whichever spec ran first,
// it made that spec's record drift with shard order (array-tools 5.9 s first, 3.1 s otherwise).
// The plan adds it once to each shard that gets a spec; a file without it counts 0.
export const COLD_START = '_coldStart'
// Before any run has measured it: the middle of what first specs ran over (1.3–2.9 s).
export const COLD_START_DEFAULT_S = 2
const isSpec = (k) => k.endsWith('.spec.ts')
const mid = (vs) => {
  const sorted = [...vs].sort((a, b) => a - b)
  return sorted[Math.floor((sorted.length - 1) / 2)]
}
const tenths = (v) => Math.round(v * 10) / 10

/**
 * Each spec's seconds in one job's log (CI's list reporter, one worker): from the line before a
 * test's result to that result, a failed test left out. A failed test is one the reporter reports
 * ("1) [studio] › journeys/…") or lists under "N failed" / "N interrupted"; a ✘ alone is not one:
 * a test.fail() test that fails as expected passes with a ✘ (error-listener.spec's three were
 * 0.7 s booked to no spec). The first spec's first segment starts at "Running N tests" and carries
 * the shard's cold start; that spec comes back as `first`.
 */
export function specTimes(log) {
  const times = {}
  let last = null
  let first = null
  const failed = new Set([...log.matchAll(/^\uFEFF?\S+ +(?:\d+\) )?\[studio\] › journeys\/([^:]+:\d+:\d+) › /gm)].map((m) => m[1]))
  for (const line of log.split('\n')) {
    const at = /^\uFEFF?(\d{4}-\d\d-\d\dT[\d:.]+Z) /.exec(line)
    if (!at) continue
    const t = Date.parse(at[1]) / 1000
    if (/Running \d+ tests? using/.test(line)) last = t
    const m = /([✓✘-]) +\d+ \[studio\] › journeys\/(([^:]+):\d+:\d+) › /.exec(line)
    if (!m || last === null) continue
    first ??= m[3]
    if (!(m[1] === '✘' && failed.has(m[2]))) times[m[3]] = (times[m[3]] ?? 0) + (t - last)
    last = t
  }
  return {times, first: first !== null && first in times ? first : null}
}

/**
 * The record from runs, each a list of its jobs' logs: every spec in `specs` (0 when no run ran a
 * CI test of it), plus COLD_START. A spec's time is its median over the runs, from the jobs where
 * it did not run first when there are any. The cold start is the median of what first specs ran
 * over their own time: from these runs when they also ran later in a shard, else from `prev` (the
 * last record) when it already kept the cold start apart; with neither, `prev`'s cold start or
 * COLD_START_DEFAULT_S. A spec seen only first is that time less the cold start, so no shard order
 * books the cold start to a spec.
 */
export function record(runs, specs, prev = {}) {
  const later = {}
  const first = {}
  for (const jobs of runs) {
    const inRun = {}
    const firstInRun = {}
    for (const log of jobs) {
      const {times, first: f} = specTimes(log)
      for (const [spec, v] of Object.entries(times)) {
        if (spec === f) firstInRun[spec] = (firstInRun[spec] ?? 0) + v
        else inRun[spec] = (inRun[spec] ?? 0) + v
      }
    }
    for (const [spec, v] of Object.entries(inRun)) (later[spec] ??= []).push(v)
    for (const [spec, v] of Object.entries(firstInRun)) (first[spec] ??= []).push(v)
  }
  // A record from before COLD_START booked it to first specs: no reference then.
  const clean = COLD_START in prev
  const own = (spec) => (later[spec] ? mid(later[spec]) : clean && prev[spec] > 0 ? prev[spec] : undefined)
  const over = Object.entries(first).flatMap(([spec, vs]) => (own(spec) === undefined ? [] : vs.map((v) => v - own(spec))))
  const cold = Math.max(0, over.length ? mid(over) : prev[COLD_START] ?? COLD_START_DEFAULT_S)
  const secs = Object.fromEntries(specs.map((f) => [f, 0]))
  for (const spec of new Set([...Object.keys(later), ...Object.keys(first)])) {
    secs[spec] = tenths(later[spec] ? mid(later[spec]) : Math.max(0, mid(first[spec]) - cold))
  }
  return {[COLD_START]: tenths(cold), ...Object.fromEntries(Object.entries(secs).sort())}
}

/** The spec files CI shards (e2e/journeys/*.spec.ts). */
export const specFiles = () => readdirSync(DIR).filter((f) => f.endsWith('.spec.ts'))

// A spec recorded as 0 s had no CI test then. One with a CI test now (a test whose title names
// none of @local, @evidence, @baseline) counts as unrecorded until it is recorded: counted 0,
// media-library.spec's first CI test (#1061) went to a full shard and ran it past the 60 s cap.
const hasCiTest = (f) => [...readFileSync(new URL(f, DIR), 'utf8').matchAll(/^\s*test\(\s*(['"`])(.*?)\1/gm)].some((m) => !/@local|@evidence|@baseline/.test(m[2]))

/**
 * The plan: `of` groups, each {secs, files}. Heaviest first, each onto the lightest group so far
 * (ties: the lower group, then by name). `unknown`: the specs counted as `median` seconds, not
 * recorded yet (or recorded 0 s with a CI test now); they count as the median recorded spec.
 * A group's secs include one cold start (COLD_START) once it has a spec.
 */
export function plan(of, secs = JSON.parse(readFileSync(DURATIONS, 'utf8')), specs = specFiles(), ciTest = hasCiTest) {
  const cold = secs[COLD_START] ?? 0
  const ran = Object.entries(secs).flatMap(([k, v]) => (isSpec(k) && v > 0 ? [v] : [])).sort((a, b) => a - b)
  const median = ran.length ? ran[Math.floor(ran.length / 2)] : 3
  const timeOf = (f) => (secs[f] === 0 && ciTest(f) ? undefined : secs[f])
  const unknown = specs.filter((f) => timeOf(f) === undefined)
  const groups = Array.from({length: of}, () => ({secs: 0, files: []}))
  for (const f of [...specs].sort((a, b) => (timeOf(b) ?? median) - (timeOf(a) ?? median) || a.localeCompare(b))) {
    const group = groups.reduce((min, g) => (g.secs < min.secs ? g : min))
    if (!group.files.length) group.secs += cold
    group.secs += timeOf(f) ?? median
    group.files.push(`journeys/${f}`)
  }
  return {groups, unknown, median}
}
