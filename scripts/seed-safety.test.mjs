import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {test} from 'node:test'

const root = new URL('../', import.meta.url)
const productionInputs = [undefined, 'production', 'PrOdUcTiOn', ' \tproduction\n']
const removeType = ['--remove-type', 'retired', '--with-docs']

// Intercept requests, child processes and token-cache writes before loading the actual entry point.
function run(entry, {args = [], barkpark, sanity, exercise = ''} = {}) {
  const script = new URL(entry, root).href
  const source = `
    import fs from 'node:fs'
    import childProcess from 'node:child_process'
    import {registerHooks, syncBuiltinESMExports} from 'node:module'
    import {fileURLToPath} from 'node:url'
    const effects = []
    process.on('exit', () => console.log('EFFECTS:' + JSON.stringify(effects)))
    fs.mkdirSync = () => effects.push('mkdir')
    fs.writeFileSync = () => effects.push('writeFile')
    fs.readFileSync = new Proxy(fs.readFileSync, {apply(read, self, args) {
      if (args[0] === process.env.STUDIO_DEV_TOKENS_FILE) throw new Error('no cached token')
      return Reflect.apply(read, self, args)
    }})
    childProcess.spawnSync = (_exe, args) => {
      effects.push('spawn ' + args.join(' '))
      return {status: 0}
    }
    syncBuiltinESMExports()
    globalThis.setTimeout = (callback) => queueMicrotask(callback)
    globalThis.fetch = async (url, options = {}) => {
      const {host, pathname} = new URL(url)
      const method = options.method ?? 'GET'
      const body = typeof options.body === 'string' ? JSON.parse(options.body) : {}
      const ops = (body.mutations ?? body.actions ?? []).map((op) => op.actionType ?? Object.keys(op)[0])
      effects.push([method, host, pathname, [...new Set(ops)]])
      let result = {}
      if (pathname.includes('/v1/data/query/')) {
        const ids = {post: ['drafts.post-02', 'outside-seed'], retired: ['retired-doc']}[pathname.split('/').at(-1)] ?? []
        result = {documents: ids.map((_id) => ({_id, _publishedId: _id.replace(/^drafts\\./, '')}))}
      } else if (pathname.endsWith('/upload')) result = {id: 'uploaded'}
      else if (pathname.includes('/v1/media/')) result = {assets: []}
      // I6014: Barkpark's signed review of the stored draft (Core #37156), what the seed's publishes confirm.
      else if (pathname.includes('/v1/data/publish-review/')) return Response.json({id: body.id, type: body.type, review: 'signed:' + body.id}, {status: 200})
      return Response.json({result, token: 'fake-editor-token'}, {status: 200})
    }
    registerHooks({resolve(specifier, context, next) {
      if (specifier === '@playwright/test') return {url: 'data:text/javascript,export const test = {}', shortCircuit: true}
      if (specifier === './seed-asset-cache') return next('./seed-asset-cache.ts', context)
      return next(specifier, context)
    }})
    const script = ${JSON.stringify(script)}
    process.argv = [process.execPath, fileURLToPath(script), ...${JSON.stringify(args)}]
    const entry = await import(script)
    ${exercise}
  `
  const result = spawnSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '--eval', source], {
    encoding: 'utf8',
    timeout: 5000,
    env: {...process.env, NODE_OPTIONS: undefined, CI: undefined, BARKPARK_URL: 'https://example.invalid',
      BARKPARK_WORKSPACE: 'seed-test', BARKPARK_PROJECT: 'default', BARKPARK_TOKEN: 'test',
      BARKPARK_DATASET: barkpark, SANITY_STUDIO_DATASET: sanity, SANITY_TOKEN: 'test',
      STUDIO_DEV_TOKENS_FILE: '/dev/null/seed-test-token-cache'},
  })
  assert.ifError(result.error)
  return {...result, effects: JSON.parse(result.stdout.match(/^EFFECTS:(.*)$/m)?.[1] ?? 'null')}
}

function refuses(result, variable) {
  assert.deepEqual(result.effects, [], result.stderr)
  assert.equal(result.status, 1, result.stdout)
  assert.match(result.stderr, new RegExp(`${variable}.*production`, 'i'))
}

for (const [mode, args] of [
  ['full reset', ['--production']],
  ['data reset', ['--data', '--production']],
  ['schema upload', ['--schemas', '--production']],
  ['schema upload combined with verify', ['--verify', '--schemas']],
  ['confirmed document and schema deletion', [...removeType, '--yes', '--production', '--verify']],
]) {
  test(`${mode} refuses production before any request, history spawn or file mutation`, () => {
    for (const barkpark of productionInputs) {
      refuses(run('scripts/seed-barkpark.mjs', {barkpark, args}), 'BARKPARK_DATASET')
    }
  })
}

test('an ordinary reset refuses the implicit production fallback', () => {
  refuses(run('scripts/seed-barkpark.mjs'), 'BARKPARK_DATASET')
})

test('seed writes reject an empty dataset or a dataset embedded in URL syntax', () => {
  for (const barkpark of ['', 'product\tion', '%70roduction', 'production?ignored']) {
    const result = run('scripts/seed-barkpark.mjs', {barkpark, args: ['--schemas']})
    assert.deepEqual(result.effects, [])
    assert.equal(result.status, 1)
    assert.match(result.stderr, /BARKPARK_DATASET must be a dataset name/)
  }
})

test('verify queries production and reports missing fixtures without uploading them', () => {
  const result = run('scripts/seed-barkpark.mjs', {args: ['--verify']})
  assert.equal(result.status, 1)
  assert.match(result.stderr, /barkpark: \d+ problem\(s\)/)
  assert.ok(result.effects.some(([, , path]) => path.endsWith('/v1/media/production')))
  assert.ok(result.effects.every(([method]) => method === 'GET'))
})

test('remove-type dry run can inspect production and confirmed removal deletes both on a lane', () => {
  const dryRun = run('scripts/seed-barkpark.mjs', {args: removeType})
  assert.equal(dryRun.status, 0, dryRun.stderr)
  assert.match(dryRun.stdout, /dry run.*1 retired document.*the retired schema.*production/)
  assert.match(dryRun.stdout, /Seed writes to production are refused/)
  assert.equal(dryRun.effects.length, 2)
  assert.ok(dryRun.effects.every(([method]) => method === 'GET'))

  const result = run('scripts/seed-barkpark.mjs', {barkpark: 'e2e-me', args: [...removeType, '--yes']})
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(result.effects.slice(2).map(([method, , path, ops]) => [method, path.split('/v1/')[1], ops]), [
    ['POST', 'data/mutate/e2e-me', ['delete']], ['DELETE', 'schemas/e2e-me/retired', []],
  ])
})

test('an isolated reset still writes media, schemas, documents and prefs and limits production history to Barkpark', () => {
  const result = run('scripts/seed-barkpark.mjs', {barkpark: 'e2e-me', sanity: ' PrOdUcTiOn '})
  assert.match(result.stdout, /reset: dropped 1 drafts, wrote \+ published \d+, deleted 1 others/, result.stderr)
  const requests = result.effects.filter(Array.isArray)
  assert.ok(requests.some(([method, , path]) => method === 'POST' && path.endsWith('/v1/media/e2e-me/upload')))
  assert.ok(requests.some(([method, , path]) => method === 'POST' && path.endsWith('/v1/schemas/e2e-me')))
  const mutations = requests.flatMap(([, , , ops]) => ops)
  for (const op of ['discardDraft', 'createOrReplace', 'publish', 'delete']) assert.ok(mutations.includes(op), op)
  // Each publish goes with its stored draft's review (Core #37156 refuses an identity-only one), asked after the writes.
  const reviews = requests.filter(([method, , path]) => method === 'POST' && path.endsWith('/v1/data/publish-review/e2e-me'))
  assert.match(result.stdout, new RegExp(`wrote \\+ published ${reviews.length},`))
  const at = (op) => requests.findIndex(([, , , ops]) => ops.includes(op))
  assert.ok(at('createOrReplace') < requests.indexOf(reviews[0]) && requests.indexOf(reviews.at(-1)) < at('publish'))
  assert.equal(requests.filter(([method, , path]) => method === 'DELETE' && path.includes('/v1/prefs/e2e-me/')).length, 2)
  assert.match(result.effects.find((item) => typeof item === 'string'), /^spawn .*reference-history\.mjs --barkpark-only$/)
})

for (const [target, args, variable] of [
  ['Barkpark', ['--barkpark-only'], 'BARKPARK_DATASET'],
  ['Sanity', ['--sanity-only'], 'SANITY_STUDIO_DATASET'],
]) {
  test(`history refuses production ${target} before writes, even when the other target is a lane`, () => {
    for (const dataset of variable === 'BARKPARK_DATASET' ? productionInputs : [...productionInputs, '']) {
      const targets = variable === 'BARKPARK_DATASET' ? {barkpark: dataset, sanity: 'e2e-local'} : {barkpark: 'e2e-me', sanity: dataset}
      refuses(run('scripts/reference-history.mjs', {...targets, args}), variable)
      refuses(run('scripts/reference-history.mjs', targets), variable)
    }
  })
}

test('history dry run can print production targets without requests or token-cache writes', () => {
  const result = run('scripts/reference-history.mjs', {args: ['--dry-run']})
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /sanity .*\/production and barkpark .* dataset production/)
  assert.deepEqual(result.effects, [])
})

test('history still creates, edits, publishes and deletes on a lane', () => {
  const result = run('scripts/reference-history.mjs', {barkpark: 'e2e-me', sanity: 'e2e-local'})
  assert.equal(result.status, 0, result.stderr)
  const ops = result.effects.filter(Array.isArray).flatMap(([, , , ops]) => ops)
  for (const op of ['delete', 'createOrReplace', 'patch', 'publish', 'unpublish']) assert.ok(ops.includes(op), op)
  for (const op of ['delete', 'create', 'edit', 'publish', 'unpublish']) assert.ok(ops.includes(`sanity.action.document.${op}`), op)
  assert.ok(result.effects.includes('writeFile'))
})

const assetDocs = `[{file: {_sanityAsset: 'file@file://./assets/fixture-attachment.txt'}}]`
const assetTarget = `{base: 'https://example.invalid', token: 'test', dataset: process.env.BARKPARK_DATASET}`

test('the shared asset helper refuses production before listing files if uploads are enabled', () => {
  const exercise = `await entry.seedAssets(${assetDocs}, ${assetTarget})`
  for (const barkpark of productionInputs.slice(1)) {
    refuses(run('scripts/lib/seed-assets.mjs', {barkpark, exercise}), 'BARKPARK_DATASET')
  }
})

test('the shared asset helper can look up absent production assets in read-only mode', () => {
  const exercise = `
    const docs = ${assetDocs}
    const resolve = await entry.seedAssets(docs, {...${assetTarget}, upload: false})
    console.log(resolve(docs[0].file))
  `
  const result = run('scripts/lib/seed-assets.mjs', {barkpark: 'production', exercise})
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /asset-missing:fixture-attachment\.txt/)
  assert.deepEqual(result.effects, [['GET', 'example.invalid', '/v1/media/production', []]])
})

for (const [description, exercise, variable] of [
  ['Barkpark fixture reset', `await entry.target({project: {name: 'studio'}}).resetDoc('post-02', 'post')`, 'BARKPARK_DATASET'],
  ['Barkpark native fixture reset', `await entry.resetNative('siteSettings', 'siteSettings')`, 'BARKPARK_DATASET'],
  ['Barkpark asset deletion', `await entry.deleteAsset('fixture')`, 'BARKPARK_DATASET'],
  ['Sanity fixture reset', `await entry.target({project: {name: 'sanity'}}).resetDoc('post-02')`, 'SANITY_STUDIO_DATASET'],
]) {
  test(`the e2e rig refuses ${description} on production`, () => {
    for (const dataset of productionInputs) {
      const targets = variable === 'BARKPARK_DATASET' ? {barkpark: dataset} : {sanity: dataset}
      refuses(run('e2e/rig/targets.ts', {...targets, exercise}), variable)
    }
  })
}
