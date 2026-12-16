// With BARKPARK_SCHEMA_SOURCE=fixtures, a type with no fixture file has no schema: the rig says
// undefined (as the Barkpark branch does), so a spec's schemaHasField skips instead of throwing
// ENOENT (task-6ae2af2e9abf711a). Any other read error still throws.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, relative} from 'node:path'
import {fileURLToPath} from 'node:url'

process.env.BARKPARK_SCHEMA_SOURCE = 'fixtures'
const {schemaHasField, studioSchema} = await import('./schema.ts')

const fixtureDir = fileURLToPath(new URL('../../fixtures/barkpark-schema/', import.meta.url))
/** A type name that points the rig's fixture read at `file` (written outside the repo). */
const typeFor = (file: string) => relative(fixtureDir, file).replace(/\.json$/, '')

test('a type with no fixture file has no schema', async () => {
  assert.equal(await studioSchema('noSuchType'), undefined)
  assert.equal(await schemaHasField('noSuchType', 'title'), false)
})

test('a type with a fixture file still reads it', async () => {
  const schema = await studioSchema('author')
  assert.equal(schema?.name, 'author')
  assert.ok(schema?.fields?.length)
  assert.equal(await schemaHasField('author', 'name'), true)
})

test('a fixture that cannot be read or parsed still throws', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rig-schema-'))
  try {
    writeFileSync(join(dir, 'broken.json'), '{not json')
    mkdirSync(join(dir, 'folder.json'))
    await assert.rejects(studioSchema(typeFor(join(dir, 'broken.json'))), SyntaxError)
    await assert.rejects(studioSchema(typeFor(join(dir, 'folder.json'))), {code: 'EISDIR'})
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
})
