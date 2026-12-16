import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readdirSync, readFileSync} from 'node:fs'
import {createRequire} from 'node:module'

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
// Parsed, not grepped: quotes, comments, line breaks and `type` modifiers all count as written.
const {parse} = createRequire(new URL('../app/package.json', import.meta.url))('@babel/parser')
const RIG_SOURCE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/
const PLAYWRIGHT = '@playwright/test'

// Does this source take a value `expect` (or the whole module) from @playwright/test?
const takesPlaywrightExpect = (source, file = 'x.ts') => {
  const ts = /\.[mc]?tsx?$/.test(file)
  const plugins = ts ? (file.endsWith('x') ? ['typescript', 'jsx'] : ['typescript']) : ['jsx']
  const {program} = parse(source, {sourceType: 'unambiguous', plugins, errorRecovery: false})
  const isExpect = (node) => (node?.name ?? node?.value) === 'expect'
  return program.body.some((node) => {
    if (node.source?.value !== PLAYWRIGHT) return false
    if (node.type === 'ImportDeclaration' && node.importKind !== 'type')
      return node.specifiers.some((s) => s.type === 'ImportNamespaceSpecifier' || (s.type === 'ImportSpecifier' && s.importKind !== 'type' && isExpect(s.imported)))
    if (node.type === 'ExportNamedDeclaration' && node.exportKind !== 'type')
      return node.specifiers.some((s) => s.exportKind !== 'type' && isExpect(s.local))
    return node.type === 'ExportAllDeclaration' && node.exportKind !== 'type'
  })
}

test('the expect-import check reads imports as TypeScript does', () => {
  const takes = (source, file) => takesPlaywrightExpect(source, file)
  assert.equal(takes(`import {expect} from '@playwright/test'`), true)
  assert.equal(takes(`import {expect} from "@playwright/test"`), true)
  assert.equal(takes(`import {expect /* comment */, type Page} from '@playwright/test'`), true)
  assert.equal(takes(`import {\n  type Page,\n  expect,\n} from '@playwright/test'`), true)
  assert.equal(takes(`import {expect as e} from '@playwright/test'`), true)
  assert.equal(takes(`import * as pw from '@playwright/test'`), true)
  assert.equal(takes(`export {expect} from '@playwright/test'`), true)
  assert.equal(takes(`export * from '@playwright/test'`), true)
  assert.equal(takes(`import {expect} from '@playwright/test'`, 'x.mjs'), true)
  assert.equal(takes(`import {expect} from '@playwright/test'\nconst el = <div />`, 'x.tsx'), true)
  assert.equal(takes(`/*\nimport {expect} from '@playwright/test'\n*/`), false)
  assert.equal(takes(`// import {expect} from '@playwright/test'`), false)
  assert.equal(takes(`const s = "import {expect} from '@playwright/test'"`), false)
  assert.equal(takes(`import type {expect} from '@playwright/test'`), false)
  assert.equal(takes(`import {type expect, type Page} from '@playwright/test'`), false)
  assert.equal(takes(`import {test} from '@playwright/test'`), false)
  assert.equal(takes(`import type {Reporter} from '@playwright/test/reporter'`), false)
  assert.equal(takes(`import {expect} from './test'`), false)
})

test('rig helpers import expect from rig/test, not @playwright/test', () => {
  const dir = new URL('../e2e/rig/', import.meta.url)
  const files = readdirSync(dir, {recursive: true}).filter((f) => RIG_SOURCE.test(f) && f !== 'test.ts' && !f.split('/').includes('node_modules'))
  assert.ok(files.length > 10, `only ${files.length} rig files found`)
  const direct = files.filter((f) => takesPlaywrightExpect(readFileSync(new URL(f, dir), 'utf8'), f))
  assert.deepEqual(direct.sort(), [])
})
