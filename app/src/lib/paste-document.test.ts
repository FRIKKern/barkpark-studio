import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {Window, type HTMLElement as HappyHTMLElement} from 'happy-dom'
import {act, createElement as h, Fragment} from 'react'
import type {Doc, Schema} from './data.ts'

register('./tsx.hooks.mjs', import.meta.url)
const win = new Window({url: 'http://localhost'})
for (const [key, value] of Object.entries({
  window: win,
  document: win.document,
  navigator: win.navigator,
  ClipboardItem: win.ClipboardItem,
  matchMedia: win.matchMedia.bind(win),
  IS_REACT_ACT_ENVIRONMENT: true,
  fetch: async () => { throw new Error('no network in this test') },
})) Object.defineProperty(globalThis, key, {configurable: true, writable: true, value})
after(() => win.happyDOM.close())

const {createRoot} = await import('react-dom/client')
const {DocHeaderMenu} = await import('../components/DocHeaderMenu.tsx')
const {ToastHost} = await import('../components/Toasts.tsx')
const {default: studio} = await import('../studio.config.tsx')
const {SANITY_TYPE} = await import('./clipboard.ts')
const {schemasQuery} = await import('./data.ts')
const {meQuery} = await import('./session.ts')

const schema: Schema = {name: 'post', title: 'Post', fields: [
  {name: 'title', type: 'string'},
  {name: 'ptBody', title: 'Article body', type: 'richText', format: 'portableText', blocks: {of: ['callout']}},
]}
const callout = {_key: 'callout1', _type: 'callout', text: 'Target callout'}
const doc: Doc = {_id: 'drafts.target', _publishedId: 'target', _type: 'post', _rev: 'r1', _updatedAt: '', _draft: true, title: 'Target title', ptBody: [callout]}
const copiedTitle = 'Copied title'
const copiedBody = [{...callout, text: 'Copied callout'}]
const clipboard = {type: 'sanityClipboardItem', isDocument: true, barkpark: {kind: 'document', docType: 'post', fields: [
  {name: 'title', sig: 'string', value: copiedTitle},
  {name: 'ptBody', sig: 'richText', value: copiedBody},
]}}

async function withMenu(run: (qc: QueryClient, paste: () => Promise<void>, writes: [string, unknown][], box: HappyHTMLElement) => Promise<void>) {
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, gcTime: Infinity}}})
  qc.setQueryDefaults(meQuery.queryKey, {enabled: false})
  const writes: [string, unknown][] = []
  const box = win.document.createElement('div')
  win.document.body.appendChild(box)
  const root = createRoot(box as unknown as Element)
  const noop = () => {}
  try {
    await win.navigator.clipboard.write([new win.ClipboardItem({[SANITY_TYPE]: JSON.stringify(clipboard)})])
    await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(Fragment, {}, h(DocHeaderMenu, {
      doc, schema, readOnly: false, inline: false, onEdit: (name, value) => writes.push([name, value]),
      onInspect: noop, onHistory: noop, onIncoming: noop, onInline: noop,
    }), h(ToastHost)))))
    await run(qc, async () => {
      await act(async () => box.querySelector<HappyHTMLElement>('[data-doc-actions]')!.click())
      const item = [...box.querySelectorAll<HappyHTMLElement>('[role="menuitem"]')].find((item) => item.textContent.trim() === 'Paste document')
      assert.ok(item)
      await act(async () => item.click())
    }, writes, box)
  } finally {
    await act(async () => {
      for (const close of box.querySelectorAll<HappyHTMLElement>('.toast-close')) close.click()
      root.unmount()
    })
    box.remove()
    qc.clear()
  }
}

function failingSchemas(qc: QueryClient) {
  let rejectSchemas!: (error: Error) => void
  const pending = new Promise<Schema[]>((_, reject) => { rejectSchemas = reject })
  const failed = assert.rejects(qc.fetchQuery({...schemasQuery, queryFn: () => pending}), /schemas offline/)
  return () => act(async () => {
    rejectSchemas(new Error('schemas offline'))
    await failed
    assert.equal(qc.getQueryState(schemasQuery.queryKey)?.status, 'error')
  })
}

test('Paste document without form.conditions writes a post with a named block while schemas fail', async () => {
  assert.equal(studio.form?.conditions, undefined)
  await withMenu(async (qc, paste, writes, box) => {
    const fail = failingSchemas(qc)
    let writesWhilePending: [string, unknown][]
    try {
      await paste()
      writesWhilePending = writes.slice()
    } finally {
      await fail()
    }
    writes.length = 0
    await paste()
    const expected = [['title', copiedTitle], ['ptBody', copiedBody]]
    assert.deepEqual({writesWhilePending, writesAfterFailure: writes}, {writesWhilePending: expected, writesAfterFailure: expected})
    assert.equal(box.querySelector('[role="alert"]'), null)
  })
})

test('when Paste document is refused, its error toast names the field that stopped it', async () => {
  const form = studio.form
  studio.form = {...form, conditions: {'post.ptBody.callout.text': {readOnly: ({currentUser}) => currentUser?.roles[0]?.name !== 'administrator'}}}
  try {
    await withMenu(async (qc, paste, writes, box) => {
      const fail = failingSchemas(qc)
      try {
        await paste()
      } finally {
        await fail()
      }
      assert.deepEqual(writes, [])
      const alert = box.querySelector('[role="alert"]')
      assert.ok(alert, 'the refused paste shows an error toast')
      assert.match(alert.textContent, /Article body/)
    })
  } finally {
    studio.form = form
  }
})
