// Mount the list's bulk bar and real dialog with controlled reads and writes.
import assert from 'node:assert/strict'
import {register, registerHooks} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import type {Backlink, Doc} from './data.ts'

register('./tsx.hooks.mjs', import.meta.url)
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '../lib/data' && context.parentURL?.endsWith('/components/UnpublishDialog.tsx')) {
      const source = `export * from '${new URL('./data.ts', import.meta.url)}'
        export const ensureBacklinks = async () => true
        export const backlinksQuery = id => ({queryKey: ['backlinks', id], initialData: globalThis.refs, queryFn: () => globalThis.readRefs(id)})
        export const disconnectReferences = ({data}) => globalThis.disconnect(data.id)`
      return {url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true}
    }
    if (specifier === './edits.ts' && context.parentURL?.endsWith('/lib/bulk-publish.ts')) {
      const source = `export * from '${new URL('./edits.ts', import.meta.url)}'
        export const unpublish = async (_, doc) => {
          globalThis.unpublished.push(doc._publishedId)
          await globalThis.response
        }`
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
const {ToastHost} = await import('../components/Toasts.tsx')
const {createRoot} = await import('react-dom/client')
const doc = (title: string, published: boolean, draft = !published): Doc => ({
  _id: draft ? 'drafts.' + title : title, _publishedId: title, _type: 'post', _rev: 'r1', _updatedAt: '',
  _draft: draft, _hasPublished: published, title,
})
const birch = doc('Birch', true)
const pine = doc('Pine', true, true) // a draft over a published version
const oak = doc('Oak', false)

async function mount(t: TestContext, initial: Doc[], refs: Backlink[] = [], response?: Promise<void>) {
  const unpublished: string[] = []
  Object.assign(g, {refs, readRefs: async () => refs, unpublished, response})
  const router = createRouter({routeTree: createRootRoute({}), context: {}, history: createMemoryHistory({initialEntries: ['/']})})
  await router.load()
  const client = new QueryClient({defaultOptions: {queries: {enabled: false, gcTime: Infinity}}})
  const el = document.body.appendChild(document.createElement('div'))
  const root = createRoot(el)
  t.after(async () => { await act(async () => root.unmount()); el.remove(); client.clear() })
  const draw = (picked: Doc[]) => act(async () => {
    const bar = h(BulkBar, {picked, onClear() {}, onKeep() {}})
    root.render(h(QueryClientProvider, {client}, h(RouterContextProvider, {router} as never, bar), response && h(ToastHost)))
  })
  await draw(initial)
  const button = () => [...el.querySelectorAll('button')].find((b) => b.textContent === 'Unpublish selected')!
  const open = () => act(async () => button().click())
  const dialog = () => el.querySelector('[role="dialog"]')
  return {button, open, draw, dialog, unpublished}
}

test('only drafts: Unpublish selected is disabled and explains why', async (t) => {
  const bar = await mount(t, [oak, doc('Ash', false)])
  assert.equal(bar.button().disabled, true)
  assert.equal(bar.button().title, 'None of the selected documents are published')
  await bar.open()
  assert.equal(bar.dialog(), null)
})

test('a mixed selection names only live documents and counts those that will not be unpublished', async (t) => {
  const bar = await mount(t, [oak, pine, birch])
  await bar.open()
  const text = () => bar.dialog()!.textContent!
  assert.match(text(), /Unpublish 2 documents\?/)
  assert.match(text(), /Pine/)
  assert.match(text(), /Birch/)
  assert.doesNotMatch(text(), /Oak/)
  assert.match(text(), /1 of the 3 selected will not be unpublished/)
  await bar.draw([oak, pine, doc('Birch', false)])
  assert.match(text(), /Unpublish document\?/)
  assert.match(text(), /Pine/)
  assert.doesNotMatch(text(), /Oak|Birch/)
  assert.match(text(), /2 of the 3 selected will not be unpublished/)
})

test('all published: the dialog names both documents without a skipped count', async (t) => {
  const bar = await mount(t, [birch, pine])
  assert.equal(bar.button().disabled, false)
  await bar.open()
  const text = bar.dialog()!.textContent!
  assert.match(text, /Unpublish 2 documents\?/)
  assert.match(text, /Birch/)
  assert.match(text, /Pine/)
  assert.doesNotMatch(text, /left alone|will not be unpublished/)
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

const ref = {from_doc_id: 'Oak', type: 'post', title: 'Oak', via_field: 'link'}
const drafts = [oak, doc('Birch', false)]

for (const fails of [true, false]) {
  test('the last published version disappears during a disconnect that ' + (fails ? 'fails' : 'succeeds'), async (t) => {
    const bar = await mount(t, [oak, birch], [ref])
    const disconnected: string[] = []
    let finish!: () => void
    g.disconnect = (id: string) => new Promise<void>((resolve, reject) => {
      disconnected.push(id)
      finish = fails ? () => reject(new Error('Cannot disconnect Oak')) : resolve
    })
    await bar.open()
    const button = [...bar.dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Disconnect references and unpublish')!
    await act(async () => button.click())
    assert.deepEqual(disconnected, ['Birch'])
    await bar.draw(drafts)
    const stayedOpen = !!bar.dialog()
    assert.deepEqual(bar.unpublished, [])
    await act(async () => finish())
    if (fails) {
      assert.match(bar.dialog()?.querySelector('[role="alert"]')?.textContent ?? '', /Cannot disconnect Oak/)
      assert.deepEqual(bar.unpublished, [])
      assert.ok(!bar.dialog()!.querySelector('.danger:enabled'))
      await act(async () => bar.dialog()!.querySelector<HTMLButtonElement>('footer button')!.click())
    } else assert.deepEqual(bar.unpublished, ['Birch'])
    assert.ok(stayedOpen, 'dialog closed during disconnect')
    assert.equal(bar.dialog(), null)
  })
}

for (const fails of [true, false]) {
  test('losing the last published version during a reference check that ' + (fails ? 'fails' : 'succeeds'), async (t) => {
    const bar = await mount(t, [oak, birch])
    let finish!: () => void
    g.refs = undefined
    g.readRefs = () => new Promise<Backlink[]>((resolve, reject) => {
      finish = fails ? () => reject(new Error('Offline')) : () => resolve([ref])
    })
    await bar.open()
    assert.match(bar.dialog()!.textContent!, /Looking for documents/)
    await bar.draw(drafts)
    const stayedOpen = !!bar.dialog()
    await act(async () => {
      finish()
      await new Promise((resolve) => setTimeout(resolve, 10)) // React Query notifications
    })
    if (fails) assert.match(bar.dialog()?.querySelector('[role="alert"]')?.textContent ?? '', /Could not check/)
    else assert.equal(bar.dialog(), null)
    assert.ok(stayedOpen, 'dialog closed during the reference check')
    assert.deepEqual(bar.unpublished, [])
  })
}

const ash = doc('Ash', false)
async function disconnectBirch(t: TestContext) {
  const bar = await mount(t, [birch, oak, ash], [{...ref, from_doc_id: 'Elm', title: 'Elm'}])
  const disconnected: string[] = []
  let finish!: () => void
  g.disconnect = (id: string) => new Promise<void>((resolve) => {
    disconnected.push(id)
    finish = resolve
  })
  await bar.open()
  const button = [...bar.dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Disconnect references and unpublish')!
  await act(async () => button.click())
  assert.deepEqual(disconnected, ['Birch'])
  return {bar, finish: () => act(async () => finish()), disconnected}
}

for (const [change, picked] of Object.entries({
  published: [birch, doc('Oak', true), ash],
  'published with a newer draft': [birch, doc('Oak', true, true), ash],
  deleted: [birch, ash],
})) {
  test('disconnect keeps the confirmed names and counts when Oak is ' + change, async (t) => {
    const {bar, finish, disconnected} = await disconnectBirch(t)
    await bar.draw(picked)
    const dialog = bar.dialog()!
    const heading = dialog.querySelector('h2')!.textContent
    const text = dialog.textContent!
    const count = dialog.querySelector('.dialog-body > .warning')!.textContent
    assert.deepEqual(bar.unpublished, [])
    await finish()
    assert.deepEqual(disconnected, ['Birch'])
    assert.deepEqual(bar.unpublished, ['Birch'])
    assert.equal(bar.dialog(), null)
    assert.equal(heading, 'Unpublish document?')
    assert.match(text, /Birch/)
    assert.doesNotMatch(text, /Oak|Ash/)
    assert.match(count!, /2 of the 3 selected will not be unpublished/)
  })
}

test('Cancel closes the dialog without stopping a disconnect already sent', async (t) => {
  const {bar, finish} = await disconnectBirch(t)
  const cancel = [...bar.dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!
  await act(async () => cancel.click())
  assert.equal(bar.dialog(), null)
  assert.deepEqual(bar.unpublished, [])
  await finish()
  assert.deepEqual(bar.unpublished, ['Birch'])
  assert.equal(bar.dialog(), null)
})

test('a slow unpublish closes the dialog on send and reports refusal in an eight-second alert', async (t) => {
  let refuse!: (error: Error) => void
  const response = new Promise<void>((_, reject) => { refuse = reject })
  const bar = await mount(t, [birch, oak, ash], [], response)
  await bar.open()
  await act(async () => bar.dialog()!.querySelector<HTMLButtonElement>('.danger')!.click())
  assert.deepEqual(bar.unpublished, ['Birch'])
  assert.equal(bar.dialog(), null)
  assert.equal(document.querySelector('.toast[role="alert"]'), null)
  await act(async () => refuse(new Error('Birch refused')))
  const alert = document.querySelector<HTMLElement>('.toast[role="alert"]')!
  assert.match(alert.textContent!, /1 failed.*Birch refused/)
  assert.equal(alert.style.getPropertyValue('--toast-ms'), '8000ms')
  assert.equal(bar.dialog(), null)
})
