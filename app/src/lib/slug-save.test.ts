import {test, after} from 'node:test'
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {QueryClient} from '@tanstack/react-query'
import type {Doc, Field} from './data.ts'
import {setPath} from './paths.ts'
import {slugify} from './slug.ts'
import {slugText, slugWrite} from './slug-shape.ts'

register('./save-flow.hooks.mjs', import.meta.url)
const {isEmpty, transfer} = await import('./clipboard.ts')
const E = await import('./edits.ts')
Object.defineProperty(globalThis.navigator, 'onLine', {value: true, configurable: true})
after(() => E.forgetEdits())

const slugField: Field = {name: 'slug', type: 'slug'}
const slugObject = (current: string) => ({_type: 'slug', current})
const copiedSlug = {name: 'slug', sig: 'slug', value: 'copied-slug'}
const stored = new Map<string, Doc>()
;(globalThis as Record<string, unknown>).saveFlowServer = {
  read: async () => null,
  fetch: async (_page: string, _url: string, init: {body: string}) => {
    const [{patch}] = JSON.parse(init.body).mutations as {patch: {id: string; set: Record<string, unknown>; unset: string[]}}[]
    const {id, set, unset} = patch!
    const previous = stored.get(id)!
    let document = {...previous, ...set, _rev: previous._rev + '-next'}
    for (const path of unset) document = setPath(document, path, undefined)
    stored.set(id, document)
    return {ok: true, status: 200, json: async () => ({transactionId: document._rev, results: [{id, operation: 'update', document}]})}
  },
}

const replacements = {
  retype: (value: unknown) => slugWrite(value, 'new-slug'),
  generate: async (value: unknown) => slugWrite(value, await slugify('Generated slug')),
  paste: (value: unknown) => {
    const pasted = transfer(copiedSlug, slugField, value)
    assert.ok('value' in pasted)
    return pasted.value
  },
}

const expectedText = {retype: 'new-slug', generate: 'generated-slug', paste: 'copied-slug'}
for (const action of ['retype', 'generate', 'paste'] as const) {
  test(`a saved clear keeps the slug object when the next edit is ${action}`, {timeout: 3000}, async () => {
    const id = `slug-${action}`
    const qc = new QueryClient()
    stored.set(id, {_id: `drafts.${id}`, _publishedId: id, _type: 'post', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '', slug: slugObject('old-slug')})
    qc.setQueryData(['doc', id], stored.get(id))
    const writeAndBlur = async (held: Doc, value: unknown) => {
      E.edit(qc, held, 'slug', value)
      E.flush(qc, id)
      await E.whenSaved(id)
    }

    const original = qc.getQueryData<Doc>(['doc', id])!
    await writeAndBlur(original, slugWrite(original.slug, ''))
    const cleared = qc.getQueryData<Doc>(['doc', id])!
    assert.equal(slugText(cleared.slug), '')
    const persistedClear = stored.get(id)!.slug

    await writeAndBlur(cleared, await replacements[action](cleared.slug))
    assert.deepEqual(stored.get(id)!.slug, slugObject(expectedText[action]))
    assert.deepEqual(persistedClear, slugObject(''))
  })
}

test('field copy and paste keep empty slugs empty and accept either nonempty shape', () => {
  assert.equal(isEmpty(slugObject(''), 'slug'), true)
  assert.equal(isEmpty(slugObject('filled'), 'slug'), false)
  assert.deepEqual(transfer(copiedSlug, slugField, 'old-slug'), {value: 'copied-slug'})
  assert.deepEqual(transfer({...copiedSlug, value: slugObject('copied-slug')}, slugField, undefined), {value: slugObject('copied-slug')})
})
