// CI's e2e shards by recorded time, not test count (Playwright's --shard): the heavy specs
// spread over the shards, the same way every run. e2e/durations.json holds each spec's CI
// seconds (0: it has no CI test, only @local / @evidence ones); a spec not in it yet, or
// recorded 0 but with a CI test now, counts as the median recorded spec until it is recorded (it was 3 s, and new specs on 2026-10-16 ran
// longer: shard 5 past the 60 s cap on #856 and #863), and the log names it.
//   node scripts/shard-files.mjs 2 4                    # the spec files for shard 2 of 4
//   node scripts/shard-files.mjs --update <run> [<run>…] # re-record from CI runs (gh)
//   node scripts/shard-files.mjs --update <run>:1 <run>:2  # …or attempts of one run (a re-run of the same code)
// A spec's time is wall time: from the line before its test's result to that result, so its
// beforeAll / afterAll hooks count (a test's own "(2.1s)" leaves them out: search-quality's
// seeding was 10 s nobody planned for, and ci-4 ran past the 60 s cap). A failed test is
// left out (a timeout is not its time); a test.fail() test that fails as expected counts, though
// the reporter marks it ✘ too (error-listener.spec: 0.9 s, recorded 0.2 s); a skipped one counts
// (a skip after a page load cost translations.spec 2 s, recorded 0). With several runs each spec takes its median, and
// one that did not run in a timed-out shard still counts from the others. Each shard's cold start
// (browser launch, first page load) is recorded apart as _coldStart, not booked to whichever spec
// ran first, and the plan adds it once per shard (scripts/lib/shard-plan.mjs record()).
import {execSync} from 'node:child_process'
import {readFileSync, writeFileSync} from 'node:fs'
import {COLD_START, DURATIONS, plan, record, specFiles} from './lib/shard-plan.mjs'

const USAGE = 'usage: shard-files.mjs <shard> <shards> | --update <run>[:<attempt>] [<run>[:<attempt>]…]'

if (process.argv[2] === '--update') {
  const runs = process.argv.slice(3)
  // No runs would record every spec as 0 s and wipe the times CI shards by.
  if (!runs.length) {
    console.error(`shard-files: --update needs at least one run id (<run> or <run>:<attempt>); e2e/durations.json is unchanged\n${USAGE}`)
    process.exit(1)
  }
  // Every spec is recorded, 0 when CI runs none of its tests; the cold start apart (record()).
  const prev = JSON.parse(readFileSync(DURATIONS, 'utf8'))
  const logs = runs.map((run) => {
    const [id, attempt] = run.split(':')
    const jobs = execSync(`gh api repos/{owner}/{repo}/actions/runs/${id}${attempt ? `/attempts/${attempt}` : ''}/jobs -q '.jobs[] | select(.name|startswith("studio")) | .id'`).toString().split('\n').filter(Boolean)
    // The job's own log (`gh run view --job --log` reads the run's latest attempt, whatever the job).
    return jobs.map((job) => execSync(`gh api repos/{owner}/{repo}/actions/jobs/${job}/logs`, {maxBuffer: 64 << 20}).toString())
  })
  const secs = record(logs, specFiles(), prev)
  writeFileSync(DURATIONS, `${JSON.stringify(secs, null, 2)}\n`)
  console.log(`recorded ${Object.keys(secs).length - 1} specs and a ${secs[COLD_START]} s cold start per shard from run(s) ${runs.join(', ')}`)
  process.exit(0)
}

const [n, of] = process.argv.slice(2).map(Number)
if (!(n >= 1 && n <= of)) throw new Error(USAGE)
const {groups, unknown, median} = plan(of)
if (unknown.length) console.error(`shard-files: not recorded yet (or recorded 0 s, with a CI test now), counted as ${median} s each: ${unknown.join(', ')}`)
console.log(groups[n - 1].files.join(' '))
