// Mount the list's bulk bar and real dialog, with no referring documents.
import assert from 'node:assert/strict'
import {register, registerHooks} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import type {Doc} from './data.ts'

register('./tsx.hooks.mjs', import.meta.url)
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '../lib/data' && context.parentURL?.endsWith('/components/UnpublishDialog.tsx')) {
      const source = `export * from '${new URL('./data.ts', import.meta.url)}'
        export const ensureBacklinks = async () => true
        export const backlinksQuery = id => ({queryKey: ['backlinks', id], initialData: [], queryFn: async () => []})`
      return {url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true}
    }
    return next(specifier, context)
  },
})
const win = new Window({url: 'http://localhost/structure/post'})
const g = globalThis as Record<string, unknown>
for (const key of Object.getOwnPropertyNames(win)) {
  if (!(key in g)) g[key] = (win as unknown as Record<string, unknown>)[key]
}
Object.assign(g, {
  window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true, BroadcastChannel: undefined,
  fetch: async () => { throw new Error('no network in this test') },
})
after(() => win.happyDOM.close())

const {BulkBar} = await import('../components/BulkBar.tsx')
const {createRoot} = await import('react-dom/client')
const doc = (title: string, published: boolean, draft = !published): Doc => ({
  _id: draft ? 'drafts.' + title : title, _publishedId: title, _type: 'post', _rev: 'r1', _updatedAt: '',
  _draft: draft, _hasPublished: published, title,
})
const birch = doc('Birch', true)
const pine = doc('Pine', true, true) // a draft over a published version
const oak = doc('Oak', false)

async function mount(t: TestContext, initial: Doc[]) {
  const client = new QueryClient({defaultOptions: {queries: {enabled: false, gcTime: Infinity}}})
  const el = document.body.appendChild(document.createElement('div'))
  const root = createRoot(el)
  t.after(async () => { await act(async () => root.unmount()); el.remove(); client.clear() })
  const draw = (picked: Doc[]) => act(async () => {
    root.render(h(QueryClientProvider, {client}, h(BulkBar, {picked, onClear() {}, onKeep() {}})))
  })
  await draw(initial)
  const button = () => [...el.querySelectorAll('button')].find((b) => b.textContent === 'Unpublish selected')!
  const open = () => act(async () => button().click())
  const dialog = () => el.querySelector('[role="dialog"]')
  return {button, open, draw, dialog}
}

test('only drafts: Unpublish selected is disabled and explains why', async (t) => {
  const bar = await mount(t, [oak, doc('Ash', false)])
  assert.equal(bar.button().disabled, true)
  assert.equal(bar.button().title, 'None of the selected documents are published')
  await bar.open()
  assert.equal(bar.dialog(), null)
})

test('a mixed selection names only live documents and counts the ones left alone', async (t) => {
  const bar = await mount(t, [oak, pine, birch])
  await bar.open()
  const text = () => bar.dialog()!.textContent!
  assert.match(text(), /Unpublish 2 documents\?/)
  assert.match(text(), /Pine/)
  assert.match(text(), /Birch/)
  assert.doesNotMatch(text(), /Oak/)
  assert.match(text(), /1 of the 3 selected will be left alone/)
  await bar.draw([oak, pine, doc('Birch', false)])
  assert.match(text(), /Unpublish document\?/)
  assert.match(text(), /Pine/)
  assert.doesNotMatch(text(), /Oak|Birch/)
  assert.match(text(), /2 of the 3 selected will be left alone/)
})

test('all published: the dialog names both documents without a skipped count', async (t) => {
  const bar = await mount(t, [birch, pine])
  assert.equal(bar.button().disabled, false)
  await bar.open()
  const text = bar.dialog()!.textContent!
  assert.match(text, /Unpublish 2 documents\?/)
  assert.match(text, /Birch/)
  assert.match(text, /Pine/)
  assert.doesNotMatch(text, /left alone/)
})

test('losing the last published version closes the dialog and it stays closed', async (t) => {
  const bar = await mount(t, [oak, birch])
  await bar.open()
  assert.match(bar.dialog()!.textContent!, /Birch/)
  await bar.draw([oak, doc('Birch', false)])
  assert.equal(bar.dialog(), null)
  assert.equal(bar.button().disabled, true)
  await bar.draw([oak, birch])
  assert.equal(bar.button().disabled, false)
  assert.equal(bar.dialog(), null)
})
