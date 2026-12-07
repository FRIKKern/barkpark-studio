// Exercise the document menu with a pre-existing clipboard, and check what a new copy writes.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {Window, type HTMLElement as HappyHTMLElement} from 'happy-dom'
import {act, createElement as h} from 'react'
import type {Clip} from './clipboard.ts'
import type {Doc, Schema} from './data.ts'
import {meOf} from './me-of.ts'

register('./tsx.hooks.mjs', import.meta.url)
const win = new Window({url: 'http://localhost'})
for (const [key, value] of Object.entries({
  window: win,
  document: win.document,
  navigator: win.navigator,
  localStorage: win.localStorage,
  ClipboardItem: win.ClipboardItem,
  Blob: win.Blob,
  matchMedia: win.matchMedia.bind(win),
  IS_REACT_ACT_ENVIRONMENT: true,
  fetch: async () => { throw new Error('no network in this test') },
})) Object.defineProperty(globalThis, key, {configurable: true, writable: true, value})
after(() => win.happyDOM.close())

const {createRoot} = await import('react-dom/client')
const {DocHeaderMenu} = await import('../components/DocHeaderMenu.tsx')
const {copy, isEmpty, SANITY_TYPE} = await import('./clipboard.ts')
const {schemasQuery} = await import('./data.ts')
const {currentScopeQuery} = await import('./scope-switch.ts')
const {meQuery} = await import('./session.ts')
const {workspaceRolesQuery} = await import('./workspace-roles-query.ts')

const schema: Schema = {name: 'post', title: 'Post', fields: [{name: 'title', type: 'string'}, {name: 'slug', type: 'slug'}]}
const emptySlug = {_type: 'slug', current: ''}
const copiedTitle = {name: 'title', sig: 'string', value: 'Copied title'}
const clip: Clip = {kind: 'document', docType: schema.name, fields: [copiedTitle, {name: 'slug', sig: 'slug', value: emptySlug}]}
const clipboard = win.navigator.clipboard

for (const [shape, slug] of [['an object', {_type: 'slug', current: 'keep'}], ['a string', 'keep']] as const) {
  test(`Paste document skips a cleared slug when the target slug is ${shape}`, async () => {
    const legacyItem = {type: 'sanityClipboardItem', isDocument: true, barkpark: clip}
    await clipboard.write([new win.ClipboardItem({[SANITY_TYPE]: JSON.stringify(legacyItem)})])
    const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
    qc.setQueryData(schemasQuery.queryKey, [schema])
    qc.setQueryData(workspaceRolesQuery.queryKey, [])
    qc.setQueryData(currentScopeQuery.queryKey, {workspace: 'test', project: 'test', dataset: 'test'})
    qc.setQueryData(meQuery.queryKey, meOf({mode: 'shared', cloud: false, editor: null, self: undefined, name: null, presenceName: null, editorKey: null}))
    const doc: Doc = {_id: 'drafts.target', _publishedId: 'target', _type: 'post', _rev: 'r1', _updatedAt: '', _draft: true, title: 'Target title', slug}
    const writes: [string, unknown][] = []
    const box = win.document.createElement('div')
    win.document.body.appendChild(box)
    const root = createRoot(box as unknown as Element)
    const noop = () => {}
    try {
      await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(DocHeaderMenu, {
        doc, schema, readOnly: false, inline: false, onEdit: (name, value) => writes.push([name, value]),
        onInspect: noop, onHistory: noop, onIncoming: noop, onInline: noop,
      }))))
      await act(async () => box.querySelector<HappyHTMLElement>('[data-doc-actions]')!.click())
      const paste = [...box.querySelectorAll<HappyHTMLElement>('[role="menuitem"]')].find((item) => item.textContent.trim() === 'Paste document')
      assert.ok(paste)
      await act(async () => paste.click())
      assert.deepEqual(writes, [['title', 'Copied title']])
    } finally {
      await act(async () => root.unmount())
      box.remove()
      qc.clear()
    }
  })
}

test('Copy document leaves cleared slugs out of the clipboard payloads', async () => {
  const filledSlug = {name: 'handle', sig: 'slug', value: {_type: 'slug', current: 'filled'}}
  await copy({...clip, fields: [...clip.fields, filledSlug]})
  const [item] = await clipboard.read()
  const payload = JSON.parse(await (await item!.getType(SANITY_TYPE)).text())
  assert.deepEqual(payload.value, {_type: 'post', title: 'Copied title', handle: filledSlug.value})
  assert.deepEqual(payload.barkpark, {...clip, fields: [copiedTitle, filledSlug]})
  assert.deepEqual(JSON.parse(win.localStorage.getItem('studio.clipboard')!), payload.barkpark)
})

test('a typed slug wrapper is enough to recognize an empty slug without a signature', () => {
  assert.equal(isEmpty(emptySlug), true)
  assert.equal(isEmpty({_type: 'slug', current: 'filled'}), false)
  assert.equal(isEmpty({current: ''}), false)
})
