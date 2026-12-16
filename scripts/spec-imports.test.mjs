import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readdirSync, readFileSync} from 'node:fs'

// Every e2e spec takes `test` from e2e/rig/test.ts, whose fixture fails a test on an
// uncaught page error or the studio's error screen; one taken from @playwright/test skips it.
test('e2e specs import test from rig/test, not @playwright/test', () => {
  const dir = new URL('../e2e/journeys/', import.meta.url)
  const files = [...readdirSync(dir).filter((f) => f.endsWith('.spec.ts')).map((f) => new URL(f, dir)), new URL('../e2e/baseline.spec.ts', import.meta.url)]
  const direct = files.filter((f) => /^import [^\n]*from '@playwright\/test'/m.test(readFileSync(f, 'utf8'))).map((f) => f.pathname.split('/').pop())
  assert.deepEqual(direct, [])
})

// e2e/rig/test.ts wraps expect.poll with 100/250 ms steps; a rig helper that takes `expect` straight
// from @playwright/test polls on Playwright's 1 s steps instead (task-c3220d5f53ff835d).
test('rig helpers import expect from rig/test, not @playwright/test', () => {
  const dir = new URL('../e2e/rig/', import.meta.url)
  const files = readdirSync(dir).filter((f) => /\.(ts|mts|js|mjs)$/.test(f) && f !== 'test.ts')
  const direct = files.filter((f) =>
    [...readFileSync(new URL(f, dir), 'utf8').matchAll(/^import\s+(?!type\b)\{([^}]*)\}\s*from\s*'@playwright\/test'/gm)]
      .some(([, names]) => names.split(',').some((n) => n.trim().split(/\s+as\s+/)[0] === 'expect')))
  assert.deepEqual(direct.sort(), [])
})
