// Run identically in PowerShell, cmd and POSIX shells. Keep the test dataset out
// of the hand-poke production dataset, even when .env names production.
import {existsSync, readFileSync} from 'node:fs'
import {loadEnvFile} from 'node:process'
import {spawnSync} from 'node:child_process'
import {LANE_RESET_USAGE, laneResetRefusal} from '../scripts/lib/seed-plan.mjs'
import {fileURLToPath} from 'node:url'
import {assertBrowserAllowed} from './rig/no-browser.mjs'

const [mode, ...args] = process.argv.slice(2)
if (!['test', 'desk', 'baseline', 'evidence', 'reference', 'recording', 'reset'].includes(mode)) {
  console.error('Usage: node run.mjs test|desk|baseline|evidence|reference|recording|reset [arguments]')
  process.exit(1)
}
// Every mode but `reset` opens a browser: refuse before any server, lock or Sanity CLI starts.
if (mode !== 'reset') assertBrowserAllowed()
// `desk`: the same specs against Barkpark's own Phoenix desk (rig/desk-proxy.mjs), on its
// own lane dataset so a run never meets `pnpm test`'s writes.
if (mode === 'desk') {
  process.env.DESK = '1'
  process.env.BARKPARK_DATASET ||= 'e2e-local-desk'
}
process.env.BARKPARK_DATASET ||= 'e2e-local'
const envFile = fileURLToPath(new URL('../.env', import.meta.url))
if (existsSync(envFile)) loadEnvFile(envFile)
// A reset writes schemas and data: an e2e lane only, checked after .env (it may name production).
// Help (or any flag it doesn't pass on) prints usage and touches nothing.
if (mode === 'reset' && (args.includes('--help') || args.includes('-h'))) {
  console.log(LANE_RESET_USAGE)
  process.exit(0)
}
if (mode === 'desk' && !/^e2e-/.test(process.env.BARKPARK_DATASET)) {
  console.error('run.mjs desk: the desk run writes fixture data: an e2e-* dataset only, never production.')
  process.exit(1)
}
const refused = mode === 'reset' && laneResetRefusal(process.env.BARKPARK_DATASET, args)
if (refused) {
  console.error(`run.mjs reset: refused. ${refused}\n${LANE_RESET_USAGE}`)
  process.exit(1)
}
process.env.SANITY_TOKEN ||= process.env.SANITY_AUTH_TOKEN || ''
// A lane's own member tokens (scripts/lane-token.mjs): the studio server on `app`, the
// specs on `rig`, so neither shares a rate-limit bucket with the other or another lane.
// The .env token stays the studio's service token (schemas).
const laneTokens = fileURLToPath(new URL('../.e2e-lane-tokens.json', import.meta.url))
const lane = existsSync(laneTokens) && JSON.parse(readFileSync(laneTokens, 'utf8'))[process.env.BARKPARK_DATASET]
if (lane?.app && lane?.rig && mode !== 'reset') {
  process.env.BARKPARK_SERVICE_TOKEN = process.env.BARKPARK_TOKEN
  process.env.BARKPARK_APP_TOKEN = lane.app
  process.env.BARKPARK_TOKEN = lane.rig
}
if (mode === 'baseline') process.env.BASELINE = '1'
if (mode === 'evidence') process.env.EVIDENCE = '1'
if (mode === 'reference') {
  if (!args.includes('--list') && !args.includes('--help') && !process.env.SANITY_TOKEN) {
    const cli = fileURLToPath(new URL('../reference/sanity/node_modules/sanity/bin/sanity', import.meta.url))
    if (process.env.REFERENCE_CLI_ATTEMPT || !existsSync(cli)) {
      console.error('Reference recording needs a Sanity CLI login. Install reference/sanity dependencies and run sanity login there, or set SANITY_TOKEN. No servers were started.')
      process.exit(1)
    }
    // The supported CLI command supplies its saved login only to the child
    // environment. Never print the token or write a second copy to .env.
    const result = spawnSync(process.execPath, [cli, 'exec', fileURLToPath(import.meta.url), '--with-user-token', '--', mode, ...args], {
      cwd: fileURLToPath(new URL('../reference/sanity/', import.meta.url)),
      stdio: 'inherit', env: {...process.env, REFERENCE_CLI_ATTEMPT: '1'},
    })
    if (result.error) console.error(result.error.message)
    process.exit(result.status ?? 1)
  }
}
if (mode === 'reference' || mode === 'recording') {
  process.env.RECORDING_RUN_ID = new Date().toISOString().replace(/[:.]/g, '-')
  process.env.RECORDING_TARGET = mode === 'recording' ? 'studio' : 'sanity'
  if (mode === 'recording' && !/^(?:e2e-local(?:-[a-z0-9-]+)?|ci)$/.test(process.env.BARKPARK_DATASET)) {
    console.error('Candidate recordings write fixture data: use e2e-local, an e2e-local-* dataset, or ci, never production.')
    process.exit(1)
  }
}
const cli = mode === 'reset' ? '../scripts/seed-barkpark.mjs' : 'node_modules/@playwright/test/cli.js'
// A lane's reset writes the fixture schemas too (the .env token may; CI's seeds data only,
// in e2e.yml): a --data reset left e2e-freeform's post schema a field and a desk behind
// the fixtures, a warning nobody acted on (2026-10-15).
const flags = mode === 'reset' ? [] : [
  'test',
  ...(mode === 'baseline' || mode === 'evidence' ? ['--grep', `@${mode}`] : []),
  ...(mode === 'reference' || mode === 'recording' ? ['--config', 'reference.config.ts'] : []),
]
// The reference Sanity has one test dataset (e2e-local; its project allows no more), and
// every lane writes it with one robot token: a run that includes the Sanity side waits
// for any other such run (two at once merged each other's typing, J26 2026-10-09). Our
// own project (--project studio) has a dataset per lane and stays parallel.
const projects = args.flatMap((a, i) => (a === '--project' ? [args[i + 1]] : a.startsWith('--project=') ? [a.slice(10)] : []))
const sanitySide = mode === 'reference' || (mode !== 'reset' && mode !== 'recording' && mode !== 'desk' && (!projects.length || projects.includes('sanity')))
const command = [process.execPath, cli, ...flags, ...args]
const result = sanitySide
  ? spawnSync(fileURLToPath(new URL('../scripts/with-lock.sh', import.meta.url)), command, {cwd: fileURLToPath(new URL('.', import.meta.url)), stdio: 'inherit', env: {...process.env, BP_LOCK: '/tmp/barkpark-studio-sanity.lock'}})
  : spawnSync(command[0], command.slice(1), {cwd: fileURLToPath(new URL('.', import.meta.url)), stdio: 'inherit', env: process.env})
if (result.error) console.error(result.error.message)
process.exit(result.status ?? 1)
