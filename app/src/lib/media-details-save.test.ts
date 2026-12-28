import assert from 'node:assert/strict'
import {register, registerHooks} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'

register('./tsx.hooks.mjs', import.meta.url)
// Keep the library, its query keys and the page's real unsaved check. Only the replies are ours.
const stub = (source: string) => ({url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true})
const media = JSON.stringify(new URL('./media-library.ts', import.meta.url).href)
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('/components/MediaLibrary.tsx')) {
      if (specifier === '../lib/session') return stub(`
        export const useCanWrite = () => ({canWrite: true})
        export const meQuery = {queryKey: ['me'], queryFn: async () => ({email: 'editor@example.test'})}
      `)
      if (specifier === '../lib/media-library') return stub(`
        import * as library from ${media}
        export * from ${media}
        export const collectionsQuery = {...library.collectionsQuery, queryFn: async () => []}
        export const kindCountsQuery = f => ({...library.kindCountsQuery(f), queryFn: async () => null})
        export const assetsQuery = f => ({...library.assetsQuery(f), queryFn: async () => ({assets: Object.values(globalThis.mediaFiles), next: null, total: 2})})
        export const assetQuery = id => ({...library.assetQuery(id), queryFn: async () => globalThis.mediaFiles[id]})
        export const saveAssetMeta = ({data}) => globalThis.writeDetails(data)
      `)
    }
    return next(specifier, context)
  },
})

const win = new Window({url: 'http://localhost/media'})
const g = globalThis as Record<string, unknown>
for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in g)) g[name] = (win as unknown as Record<string, unknown>)[name]
}
Object.assign(g, {window: win, document: win.document, CSS: win.CSS, BroadcastChannel: undefined, IS_REACT_ACT_ENVIRONMENT: true, fetch: async () => Response.json([])})
after(() => win.happyDOM.close())
const {MediaLibrary} = await import('../components/MediaLibrary.tsx')
const {hasUnsaved} = await import('./edits.ts')
const {createRoot} = await import('react-dom/client')

const file = (id: string) => ({id, name: id + '.pdf', mimeType: 'application/pdf', size: 100, canEdit: true, title: 'Original'})
type Write = {id: string; set: {title: string}}

async function saving(t: TestContext) {
  t.mock.timers.enable({apis: ['setTimeout']})
  const files: Record<string, ReturnType<typeof file>> = {a: file('a'), b: file('b')}
  const writes: Write[] = []
  let reply!: (ok: boolean) => void
  const first = new Promise<boolean>((resolve) => { reply = resolve })
  g.mediaFiles = files
  g.writeDetails = async (write: Write) => {
    writes.push(write)
    if (writes.length === 1 && !(await first)) throw new Error('Save refused')
    files[write.id] = {...files[write.id]!, ...write.set}
  }

  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity}}})
  const box = win.document.createElement('div')
  win.document.body.append(box)
  const root = createRoot(box as unknown as Element)
  t.after(async () => {
    await act(async () => {
      reply(false)
      root.unmount()
    })
    box.remove()
    qc.clear()
  })
  // Let React Query deliver its scheduled notifications after each action.
  const settle = () => act(async () => void t.mock.timers.tick(0))
  const click = async (selector: string) => {
    const button = box.querySelector<InstanceType<typeof win.HTMLButtonElement>>(selector)
    assert.ok(button, selector)
    await act(async () => button.click())
    await settle()
  }
  const title = () => box.querySelector<InstanceType<typeof win.HTMLInputElement>>('#media-title')!
  const type = async (value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!.call(title(), value)
      title().dispatchEvent(new win.Event('input', {bubbles: true}))
    })
  }
  const save = () => click('.media-inspector button[type="submit"]')
  const open = (id: string) => click(`[data-asset="${id}"]`)
  const reopen = async () => {
    await click('[aria-label="Close asset"]')
    assert.equal(box.querySelector('.media-inspector'), null)
    await open('a')
  }
  const finish = async (ok = true) => {
    await act(async () => reply(ok))
    await settle()
  }
  await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(MediaLibrary, {search: {}, onSearch: () => {}}))))
  await settle()
  await open('a')
  assert.equal(title().value, 'Original')
  await type('First draft')
  await save()
  assert.deepEqual(writes, [{id: 'a', set: {title: 'First draft'}}])
  return {box, files, writes, title, type, save, open, reopen, finish}
}

test('a correction back to the original title stays unsaved through Close, reopen and the earlier reply', async (t) => {
  const f = await saving(t)
  await f.type('Original')
  assert.equal(hasUnsaved(), true)
  await f.reopen()
  assert.equal(f.box.querySelector('#media-unsaved')?.textContent, 'Not saved')
  assert.equal(hasUnsaved(), true)
  await f.finish()
  assert.equal(f.files.a!.title, 'First draft')
  assert.equal(f.title().value, 'Original')
  assert.equal(hasUnsaved(), true)
  assert.equal(f.box.querySelector('#media-unsaved')?.textContent, 'Not saved')
  await f.save()
  assert.equal(f.files.a!.title, 'Original')
  assert.equal(hasUnsaved(), false)
})

test('reopening cannot start a second write to the same file, even on direct form submission', async (t) => {
  const f = await saving(t)
  await f.type('Second draft')
  await f.reopen()
  const form = f.box.querySelector('.media-inspector form')!
  await act(async () => {
    form.dispatchEvent(new win.Event('submit', {bubbles: true, cancelable: true}))
  })
  assert.equal(f.writes.length, 1)
  assert.ok(form.querySelector('button[type="submit"]')!.hasAttribute('disabled'))
  await f.open('b')
  await f.type('Another file')
  await f.save()
  assert.equal(f.files.b!.title, 'Another file')
  await f.open('a')
  await f.finish()
  assert.equal(f.title().value, 'Second draft')
  await f.save()
  assert.equal(f.files.a!.title, 'Second draft')
  assert.equal(hasUnsaved(), false)
})

test('a failed save leaves the newer words available to retry after reopening', async (t) => {
  const f = await saving(t)
  await f.type('Try again')
  await f.reopen()
  await f.finish(false)
  assert.equal(f.title().value, 'Try again')
  assert.equal(hasUnsaved(), true)
  await f.save()
  assert.equal(f.files.a!.title, 'Try again')
  assert.equal(hasUnsaved(), false)
})
