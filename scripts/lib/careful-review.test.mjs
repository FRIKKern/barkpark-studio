// The careful-review list in docs/decisions/0010 is every pinned file and every guard, and nothing else
// (scripts/lib/careful-review.mjs).
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'
import test from 'node:test'

import {carefulGaps, DOC, guards, listed, pinned, repoCareful} from './careful-review.mjs'

const repo = repoCareful()
const gaps = (change) => carefulGaps({...repo, ...change})

test('the careful-review list is every pinned file and every guard, and each listed file is one of them', () => {
  assert.deepEqual(gaps({}), [])
  for (const p of ['scripts/sync-act.sh', 'scripts/lib/keyed-jobs.json', 'scripts/lib/keyed-jobs.test.mjs', 'scripts/lib/workflow-keys.mjs', '.github/workflows/sync-pack.yml', 'scripts/lib/careful-review.test.mjs'])
    assert.ok(repo.list.includes(p), p)
})

test('a pinned file or a guard missing from the list is red', () => {
  const without = (p) => repo.list.filter((x) => x !== p)
  assert.deepEqual(gaps({list: without('scripts/sync-act.sh')}), [`scripts/sync-act.sh: pinned, but not on the careful-review list in ${DOC}`])
  assert.deepEqual(gaps({list: without('scripts/lib/key-shims.mjs')}), [`scripts/lib/key-shims.mjs: a guard, but not on the careful-review list in ${DOC}`])
  // A file newly pinned to a keyed job, or a new module importing a guard: red until it is listed.
  assert.deepEqual(gaps({pinnedFiles: [...repo.pinnedFiles, 'scripts/lib/new-push.sh']}), [`scripts/lib/new-push.sh: pinned, but not on the careful-review list in ${DOC}`])
  const g = guards({'scripts/lib/a.mjs': "import {keyShims} from './key-shims.mjs'\n", 'scripts/b.mjs': "const a = await import('./lib/a.mjs')\n", 'scripts/lib/c.mjs': "import x from './pack.mjs'\n"})
  assert.deepEqual(g.sort(), ['scripts/b.mjs', 'scripts/lib/a.mjs', 'scripts/lib/key-shims.mjs', 'scripts/lib/workflow-keys.mjs'], 'a guard by import, also at one remove')
})

for (const [loader, file, source] of [
  ['require', 'scripts/lib/load.cjs', "require('./key-shims.mjs')"],
  ['createRequire', 'scripts/lib/load.mjs', `
    import {createRequire as makeRequire} from 'node:module'
    const load = makeRequire(import.meta.url)
    load('./workflow-keys.mjs')
  `],
  ['createRequire with another lookup base', 'scripts/lib/load.mjs', `
    import {createRequire} from 'node:module'
    createRequire(new URL('../../app/package.json', import.meta.url))('../scripts/lib/key-shims.mjs')
  `],
  ['createRequire with a directory file URL', 'scripts/lib/load.mjs', `
    import {createRequire} from 'node:module'
    import {pathToFileURL} from 'node:url'
    createRequire(pathToFileURL(import.meta.dirname + '/'))('./key-shims.mjs')
  `],
  ['a bare import', 'scripts/lib/load.mjs', "import './key-shims.mjs'"],
  ['import() with a concatenated path', 'scripts/lib/load.mjs', "await import('./work' + 'flow-keys.mjs')"],
  ['import() with a path in a variable', 'scripts/lib/load.mjs', [
    "const name = 'key-shims'",
    'const guardPath = `./${name}.mjs`',
    'await import(guardPath)',
  ].join('\n')],
  ['import() with a joined path', 'scripts/lib/load.mjs', `
    import {join} from 'node:path'
    await import(join(import.meta.dirname, 'key-shims.mjs'))
  `],
  ['fileURLToPath()', 'scripts/lib/load.mjs', `
    import {join} from 'node:path'
    import {fileURLToPath} from 'node:url'
    await import(join(fileURLToPath(new URL('.', import.meta.url)), 'key-shims.mjs'))
  `],
  ['pathToFileURL()', 'scripts/lib/load.mjs', `
    import {join} from 'node:path'
    import {pathToFileURL} from 'node:url'
    await import(pathToFileURL(join(import.meta.dirname, 'key-shims.mjs')))
  `],
  ['pathToFileURL().href', 'scripts/lib/load.mjs', `
    import {join} from 'node:path'
    import {pathToFileURL} from 'node:url'
    await import(pathToFileURL(join(import.meta.dirname, 'key-shims.mjs')).href)
  `],
  ['path.resolve()', 'app/src/load.mjs', `
    import path from 'node:path'
    await import(path.resolve('scripts/lib', 'key-shims.mjs'))
  `],
  ['path.dirname()', 'scripts/lib/load.mjs', `
    import * as path from 'node:path'
    await import(path.dirname(import.meta.filename) + '/key-shims.mjs')
  `],
  ['import.meta.resolve()', 'scripts/lib/load.mjs', `
    await import(import.meta.resolve('./key-shims.mjs'))
  `],
  ['__dirname', 'scripts/lib/load.cjs', "require(__dirname + '/key-shims.mjs')"],
  ['__filename', 'scripts/lib/load.cjs', `
    const {createRequire} = require('node:module')
    createRequire(__filename)('./key-shims.mjs')
  `],
  ['a let binding', 'scripts/lib/load.mjs', `
    let guardPath = './key-shims.mjs'
    await import(guardPath)
  `],
  ['a var binding', 'scripts/lib/load.cjs', `
    var guardPath = './key-shims.mjs'
    require(guardPath)
  `],
  ['aliases of a createRequire result', 'scripts/lib/load.mjs', `
    import {createRequire} from 'node:module'
    const first = createRequire(import.meta.url)
    let second = first
    var load = second
    load('./key-shims.mjs')
  `],
  ['a TypeScript assertion', 'scripts/lib/load.ts', "void import('./key-shims.mjs' as const)"],
  ['a TypeScript satisfies expression', 'scripts/lib/load.ts', "void import('./key-shims.mjs' satisfies string)"],
  ['a TypeScript non-null assertion', 'scripts/lib/load.ts', `
    const guardPath = './key-shims.mjs'
    void import(guardPath!)
  `],
  ['a parenthesized path', 'scripts/lib/load.ts', "void import(('./key-shims.mjs'))"],
  ['TypeScript import equals', 'scripts/lib/load.cts', "import guard = require('./key-shims.mjs')"],
  ['a destructured node:path helper', 'scripts/lib/load.cjs', `
    const {join: combine} = require('node:path')
    require(combine(__dirname, 'key-shims.mjs'))
  `],
  ['helpers on a CommonJS path binding', 'scripts/lib/load.cjs', `
    const path = require('path')
    require(path.resolve(path.dirname(__filename), 'key-shims.mjs'))
  `],
  ['helpers on a CommonJS module binding', 'scripts/lib/load.cjs', `
    const moduleAPI = require('module')
    moduleAPI.createRequire(__filename)('./key-shims.mjs')
  `],
  ['CommonJS URL helpers', 'scripts/lib/load.cjs', `
    const {fileURLToPath} = require('node:url')
    const url = require('url')
    const {createRequire} = require('module')
    const load = createRequire(fileURLToPath(url.pathToFileURL(__filename)))
    load('./key-shims.mjs')
  `],
  ['a backslash-separated path', 'app/src/load.cjs', "require('..\\\\..\\\\scripts\\\\lib\\\\key-shims.mjs')"],
  ['new URL', 'scripts/lib/load.mjs', "new URL('key-shims.mjs', import.meta.url)"],
]) {
  test(`${loader} makes a file missing from the careful-review list red`, () => {
    const guardFiles = guards({[file]: source})
    assert.deepEqual(gaps({guardFiles: [...repo.guardFiles, ...guardFiles]}), [`${file}: a guard, but not on the careful-review list in ${DOC}`])
  })
}

for (const extension of ['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs']) {
  test(`extensionless imports and requires follow a .${extension} guard through a directory index`, () => {
    const file = `app/src/nested/helper.${extension}`
    const index = `app/src/nested/index.${extension}`
    const guardFiles = guards({
      'app/load.cjs': "require('./src/entry')",
      'app/src/entry.ts': "export * from './nested'",
      [index]: "export * from './helper'",
      [file]: "import '../../../scripts/lib/key-shims.mjs'",
    })
    assert.deepEqual(guardFiles.filter((path) => path.startsWith('app/')).sort(),
      ['app/load.cjs', 'app/src/entry.ts', file, index].sort())
  })
}

for (const [specifier, extension] of [
  ['.js', '.ts'], ['.js', '.tsx'], ['.js', '.mts'], ['.js', '.cts'], ['.js', '.jsx'],
  ['.jsx', '.tsx'], ['.mjs', '.mts'], ['.cjs', '.cts'],
]) {
  test(`an import ending in ${specifier} can reach a ${extension} guard`, () => {
    const guardFiles = guards({
      'app/src/load.ts': `import './helper${specifier}'`,
      [`app/src/helper${extension}`]: "import '../../scripts/lib/key-shims.mjs'",
    })
    assert.ok(guardFiles.includes('app/src/load.ts'))
  })
}

test('an exact import takes precedence over alternate source files', () => {
  const guardFiles = guards({
    'app/src/load.ts': "import './helper.js'",
    'app/src/helper.js': '',
    'app/src/helper.ts': "import '../../scripts/lib/key-shims.mjs'",
  })
  assert.ok(!guardFiles.includes('app/src/load.ts'))
})

test('reassigned bindings, cyclic aliases and shadowed built-ins do not add a guard', () => {
  const file = 'scripts/lib/load.cjs'
  const guardFiles = guards({[file]: `
    let target = './key-shims.mjs'
    target = './other.mjs'
    require(target)
    const first = second
    const second = first
    first('./key-shims.mjs')
    function use(require, __dirname) {
      const {join} = require('node:path')
      import(join(__dirname, 'key-shims.mjs'))
    }
    function load(__filename) {
      require(require('node:path').dirname(__filename) + '/key-shims.mjs')
    }
  `})
  assert.ok(!guardFiles.includes(file))
})

test('a type-only import equals does not add a guard', () => {
  const file = 'scripts/lib/load.cts'
  assert.ok(!guards({[file]: "import type guard = require('./key-shims.mjs')"}).includes(file))
})

test('guard names in comments, strings and calls to a local require function do not add a guard', () => {
  const guardFiles = guards({'scripts/lib/example.mjs': `
    // require('./key-shims.mjs')
    const description = "import './key-shims.mjs'"
    const require = (name) => name
    require('./key-shims.mjs')
  `})
  assert.deepEqual(gaps({guardFiles: [...repo.guardFiles, ...guardFiles]}), [])
})

for (const [file, source] of [
  ['app/src/load.tsx', "import {load} from '../../scripts/lib/workflow-keys.mjs'\nconst view = <div />"],
  ['conformance/deep/load.mjs', "export {load} from '../../scripts/lib/workflow-keys.mjs'"],
]) {
  test(`scanning the repo finds an unlisted guard in ${file}`, (t) => {
    const root = mkdtempSync(join(tmpdir(), 'careful-review-'))
    t.after(() => rmSync(root, {recursive: true, force: true}))
    execFileSync('git', ['init', '--quiet'], {cwd: root})
    const write = (path, text) => {
      mkdirSync(join(root, dirname(path)), {recursive: true})
      writeFileSync(join(root, path), text)
    }
    write(DOC, '- **Careful review**\n  `scripts/lib/` `keyed-jobs.json` `workflow-keys.mjs` `key-shims.mjs`')
    write('scripts/lib/keyed-jobs.json', '{"jobs":[]}')
    write('scripts/lib/workflow-keys.mjs', '')
    write('scripts/lib/key-shims.mjs', '')
    write(file, source)
    assert.deepEqual(carefulGaps(repoCareful(root)), [`${file}: a guard, but not on the careful-review list in ${DOC}`])
  })
}

test('a listed file that is gone, or neither pinned nor a guard, is red', () => {
  assert.deepEqual(gaps({list: [...repo.list, 'scripts/lib/gone.sh']}), ['scripts/lib/gone.sh: on the careful-review list, but gone'])
  assert.deepEqual(gaps({list: [...repo.list, 'scripts/lib/pack.mjs']}), ['scripts/lib/pack.mjs: on the careful-review list, but neither pinned nor a guard'])
  // A job's pin dropped: its workflow and the files only it ran are no longer pinned.
  const pins = {jobs: [{job: 'sync-pack.yml act', runs: {'scripts/sync-act.sh': '', 'scripts/lib/deploy-push.sh': ''}}]}
  assert.deepEqual(gaps({pinnedFiles: pinned(pins)}).sort(), ['.github/workflows/housekeeping.yml', 'scripts/check-docs.mjs', 'scripts/housekeeping-push.sh', 'scripts/lib/roadmap-style.css', 'scripts/lib/svg-check.py']
    .map((p) => `${p}: on the careful-review list, but neither pinned nor a guard`))
})

test("the list is read from the doc's bullet alone: a folder holds the names after it", () => {
  const doc = 'x `not/this.md`\n- **Careful review** for it:\n  `a/` `b.sh` `c.mjs`; `d/e/` `f.json`.\n- `outside.md` next\n'
  assert.deepEqual(listed(doc), ['a/b.sh', 'a/c.mjs', 'd/e/f.json'])
  assert.deepEqual(listed('no list\n'), [])
})
