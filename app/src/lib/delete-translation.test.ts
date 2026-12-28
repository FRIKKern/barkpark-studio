import assert from 'node:assert/strict'
import {register} from 'node:module'
import {test} from 'node:test'
import {QueryClient} from '@tanstack/react-query'

register('./save-flow.hooks.mjs', import.meta.url)
const {deleteTranslated} = await import('./translations.ts')
const doc = {_id: 'en', _publishedId: 'en', _type: 'post', _draft: false, _rev: 'r1', _updatedAt: ''}
const group = {id: 'languages', type: 'translation.metadata'}
const groupOnly = [group]
const page = {id: 'home', type: 'page'}
const meta = {_id: group.id, _type: group.type, _rev: 'r2', translations: ['en', 'nb'].map((id) => ({_key: id, value: {_ref: id}}))}

// Run the real delete and unlink against a two-language group. Removing one member
// deletes its metadata. An ordinary page still blocks deletion after that write.
function server(referrers: unknown, unreadable = false) {
  const state = {calls: [] as string[], group: structuredClone(meta) as typeof meta | null}
  const refusal = {error: {code: 'document_referenced', details: {referrers}}}
  const onlyGroup = Array.isArray(referrers) && referrers.length && referrers.every((r) => r?.id === group.id)
  const fetch = async (_page: string, url: string, init: {body: string}) => {
    if (url.includes('/data/query/')) {
      if (unreadable) return new Response(null, {status: 503})
      const raw = new URL(url, 'http://localhost').searchParams.get('perspective') === 'raw'
      return Response.json({result: raw ? [{_id: 'en'}, {_id: 'nb'}] : [state.group]})
    }
    const {mutations} = JSON.parse(init.body)
    if (mutations[0].delete?.id === doc._publishedId) {
      state.calls.push('delete')
      if (state.group || !onlyGroup) return Response.json(refusal, {status: 409})
    } else {
      state.calls.push('unlink')
      assert.equal(mutations[0].patch.id, group.id)
      assert.deepEqual(mutations[0].patch.set.translations, meta.translations.slice(1))
      assert.equal(mutations[1].delete.id, group.id)
      state.group = null
    }
    return Response.json({results: []})
  }
  Object.assign(globalThis, {saveFlowServer: {fetch}})
  return state
}

for (const [name, refs, unreadable] of [
  ['an ordinary page', [page]],
  ['both the group and a page', [group, page]],
  ['no names', undefined],
  ['an empty list', []],
  ['an unreadable entry', [group, null]],
  ['metadata without an id', [{type: group.type}]],
  ['a different metadata document', [{...group, id: 'other'}]],
  ['a failed group read', groupOnly, true],
] as const) {
  test(`delete refused by ${name} keeps both translations linked`, async () => {
    const state = server(refs, unreadable)
    await assert.rejects(deleteTranslated(new QueryClient(), doc, true), /document_referenced/)
    assert.deepEqual(state.calls, ['delete'])
    assert.deepEqual(state.group, meta)
  })
}

test('only the translation group blocks deletion — unlink and retry once', async () => {
  const state = server(groupOnly)
  await deleteTranslated(new QueryClient(), doc, true)
  assert.deepEqual(state.calls, ['delete', 'unlink', 'delete'])
  assert.equal(state.group, null)
})
