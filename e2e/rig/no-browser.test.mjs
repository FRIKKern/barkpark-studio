// The no-browser guard (rig/no-browser.mjs): node only, temp files only, never starts a browser.
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {after, test} from 'node:test'
import {fileURLToPath} from 'node:url'
import {assertBrowserAllowed, NO_BROWSER_MESSAGE} from './no-browser.mjs'

const repo = fileURLToPath(new URL('../../', import.meta.url))
const temp = mkdtempSync(join(tmpdir(), 'studio-no-browser-'))
after(() => rmSync(temp, {recursive: true, force: true}))

const markedHome = () => {
  const home = mkdtempSync(join(temp, 'home-'))
  mkdirSync(join(home, '.config', 'fleet'), {recursive: true})
  writeFileSync(join(home, '.config', 'fleet', 'no-browser'), '')
  return home
}
const runMjs = (home, ...args) =>
  spawnSync(process.execPath, [join(repo, 'e2e/run.mjs'), ...args], {encoding: 'utf8', env: {HOME: home, PATH: process.env.PATH}})

test('a marked machine refuses with FLEET_NO_BROWSER and points to mac-run.sh on the Mac mini', () => {
  const marker = join(markedHome(), '.config', 'fleet', 'no-browser')
  assert.throws(() => assertBrowserAllowed(marker), (e) => e.code === 'FLEET_NO_BROWSER' && e.message === NO_BROWSER_MESSAGE)
  assert.match(NO_BROWSER_MESSAGE, /mac-run\.sh mac-mini/)
})

test('an unmarked machine passes the guard', () => {
  assert.equal(assertBrowserAllowed(join(temp, 'no-marker-here')), undefined)
})

test('run.mjs test on a marked home stops before it spawns Playwright', () => {
  const r = runMjs(markedHome(), 'test')
  assert.notEqual(r.status, 0)
  assert.equal(r.stdout, '')
  assert.ok(r.stderr.includes(NO_BROWSER_MESSAGE), r.stderr)
  assert.match(r.stderr, /FLEET_NO_BROWSER/)
})

test('run.mjs reset opens no browser, so a marked home still gets its usage', () => {
  const r = runMjs(markedHome(), 'reset', '--help')
  assert.equal(r.status, 0, r.stderr)
  assert.doesNotMatch(r.stderr, /FLEET_NO_BROWSER/)
})

// Every tracked file that starts Chrome, a Playwright run or a capture calls the guard itself,
// or imports playwright.config.ts, which does. A new harness can't skip it.
const LAUNCH = /\b(chromium|firefox|webkit|puppeteer)\.launch\(|launchPersistentContext\(|'screencapture'|'simctl'|\bdefineConfig\(|@playwright\/test\/cli\.js|run\.mjs', 'test'/

test('every browser launcher in e2e/ and scripts/ calls assertBrowserAllowed', () => {
  const files = execFileSync('git', ['ls-files', 'e2e', 'scripts'], {cwd: repo, encoding: 'utf8'}).split('\n')
    .filter((file) => /\.(m?js|ts)$/.test(file) && !/\.(test|spec)\.[a-z]+$/.test(file))
  const launchers = files.filter((file) => LAUNCH.test(readFileSync(join(repo, file), 'utf8')))
  for (const known of ['e2e/playwright.config.ts', 'e2e/reference.config.ts', 'e2e/run.mjs', 'e2e/sso-contract.mjs', 'e2e/account-schema-contract.mjs', 'e2e/canvas-candidate-restore.mjs', 'scripts/ci-local.mjs', 'scripts/rehearse-react-body.mjs'])
    assert.ok(launchers.includes(known), `${known} is no longer seen as a launcher`)
  const unguarded = launchers.filter((file) => {
    const text = readFileSync(join(repo, file), 'utf8')
    return !text.includes('assertBrowserAllowed()') && !/from '\.\/playwright\.config'/.test(text)
  })
  assert.deepEqual(unguarded, [])
})
