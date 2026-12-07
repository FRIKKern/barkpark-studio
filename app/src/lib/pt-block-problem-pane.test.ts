import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h, useSyncExternalStore} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import type {Doc, Schema} from './data.ts'

register('./tsx.hooks.mjs', import.meta.url)
const win = new Window({url: 'http://localhost/'})
const globals = globalThis as Record<string, unknown>
const browser = win as unknown as Record<string, unknown>
for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globals)) globals[name] = browser[name]
}
class Quiet extends EventTarget { close() {} }
const offline = async () => { throw new Error('no network in this test') }
for (const [name, value] of Object.entries({window: win, document: win.document, location: win.location, CSS: win.CSS, getSelection: win.getSelection, requestAnimationFrame: (frame: FrameRequestCallback) => win.setTimeout(() => frame(win.performance.now()), 16), cancelAnimationFrame: win.clearTimeout, EventSource: Quiet, fetch: offline, BroadcastChannel: undefined, IS_REACT_ACT_ENVIRONMENT: true})) {
  Object.defineProperty(globalThis, name, {configurable: true, writable: true, value})
}
Object.defineProperty(win, 'EventSource', {value: Quiet})
Object.defineProperty(win, 'fetch', {value: offline})
Object.defineProperty(globalThis.navigator, 'onLine', {configurable: true, value: false})
const interval = globalThis.setInterval
// The studio's page-wide clock should not keep the test process alive.
globalThis.setInterval = ((...args: Parameters<typeof interval>) => interval(...args).unref()) as typeof interval
;(Object.getPrototypeOf(new win.DOMParser().parseFromString('<p></p>', 'text/html')) as {evaluate: unknown}).evaluate = () => ({snapshotLength: 0, snapshotItem: () => null, iterateNext: () => null})

const scrolled: InstanceType<typeof win.HTMLElement>[] = []
win.HTMLElement.prototype.scrollIntoView = function () { scrolled.push(this) }

const {DocumentPane} = await import('../components/DocumentPane.tsx')
const {docQuery, schemasQuery} = await import('./data.ts')
const {fileInfoQuery} = await import('./file-info.ts')
const {meQuery} = await import('./session.ts')
const {panesPath, parsePanes, withParams} = await import('./panes.ts')
const {forgetEdits} = await import('./edits.ts')
const {reportParseError} = await import('./parse-errors.ts')
const {createRoot} = await import('react-dom/client')
after(() => win.happyDOM.close())

const schema: Schema = {name: 'side', title: 'Side', fields: [
  {name: 'innhold', title: 'Innhold', type: 'richText', format: 'portableText', blocks: {of: [
    {name: 'bildeblokk', title: 'Bildeblokk', fields: [
      {name: 'tittel', title: 'Tittel', type: 'string'},
      {name: 'bilder', title: 'Bilder', type: 'arrayOf', of: {name: 'image', type: 'image', options: {minWidth: 1200, minWidthMessage: 'Bildet er for smalt'}}},
    ]},
    {name: 'kortblokk', title: 'Kort', fields: [
      {name: 'tittel', title: 'Tittel', type: 'string'},
      {name: 'kort', title: 'Kortet', type: 'composite', options: {collapsed: true}, fields: [
        {name: 'bilde', title: 'Kortbilde', type: 'image', options: {minWidth: 1200, minWidthMessage: 'Kortbildet er for smalt'}},
      ]},
    ]},
  ]}},
]}
const image = (_key: string, _ref: string) => ({_key, _type: 'image', asset: {_type: 'reference', _ref}})
const doc: Doc = {_id: 'drafts.side-1', _publishedId: 'side-1', _type: 'side', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '', innhold: [
  {_key: 'bb', _type: 'bildeblokk', tittel: 'Sibling block', bilder: [image('k2', 'asset-wide')]},
  {_key: 'b', _type: 'bildeblokk', tittel: 'Target block', bilder: [image('k1', 'asset-wide'), image('k2', 'asset-narrow')]},
  {_key: 'c', _type: 'kortblokk', tittel: 'Card block', kort: {bilde: image('card', 'asset-narrow')}},
]}
const block = 'innhold[_key=="b"]'
const sibling = 'innhold[_key=="bb"]'
const target = `${block}.bilder[_key=="k2"]`
const initial = parsePanes('side;side-1,inspect=validation')

type Box = ReturnType<typeof win.document.createElement>
const byId = (box: Box, id: string) => [...box.querySelectorAll('[id]')].find((el) => el.id === id)
const click = async (el: {dispatchEvent: (event: InstanceType<typeof win.MouseEvent>) => boolean}) =>
  act(async () => { el.dispatchEvent(new win.MouseEvent('click', {bubbles: true})) })
const editInput = async (input: InstanceType<typeof win.Element>, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new win.Event('input', {bubbles: true}))
  })
async function until<T>(read: () => T | undefined, message: string): Promise<T> {
  for (let i = 0; i < 225; i++) {
    const result = read()
    if (result !== undefined) return result
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)) })
  }
  assert.fail(message)
}

async function mount(path?: string) {
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  qc.setQueryData(schemasQuery.queryKey, [schema])
  qc.setQueryData(docQuery('side', doc._publishedId).queryKey, doc)
  qc.setQueryData(meQuery.queryKey, {canWrite: true, canPublish: true, signIn: 'shared'} as never)
  for (const [id, name, width] of [['asset-narrow', 'Target image', 800], ['asset-wide', 'Wide image', 1400]] as const) {
    qc.setQueryData(fileInfoQuery(id).queryKey, {id, name, width, size: 1, mimeType: 'image/jpeg', createdAt: ''})
  }
  const href = path ? withParams(initial, 2, {path}) : panesPath(initial)
  const history = createMemoryHistory({initialEntries: [href]})
  const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc, scope: {current: null}}, history})
  // The Node build of the router disables navigate. Feed the pane's hrefs into memory history.
  router.navigate = async (options) => {
    assert.ok(options.href)
    if (options.replace) history.replace(options.href)
    else history.push(options.href)
  }
  const saved = () => qc.getQueryData<Doc>(docQuery('side', doc._publishedId).queryKey)
  const panesFrom = (pathname: string) => parsePanes(pathname.slice('/structure/'.length))
  function PaneFromUrl() {
    const panes = panesFrom(useSyncExternalStore(history.subscribe, () => history.location.pathname))
    return h(DocumentPane, {panes, index: 2, split: false, closeHref: '/structure/side', header: 'Side', closeIcon: null})
  }
  await router.load()
  const box = win.document.createElement('div')
  win.document.body.append(box)
  const root = createRoot(box as unknown as Element)
  await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never, h(PaneFromUrl)))))
  return {
    box, saved, current: () => panesFrom(history.location.pathname).at(-1),
    go: (path: string) => act(async () => { await router.navigate({href: withParams(initial, 2, {path})}) }),
    done: async () => { await act(async () => root.unmount()); box.remove(); forgetEdits(); qc.clear() },
  }
}

test('clicking a validation problem at innhold[_key=="b"].bilder[_key=="k2"] opens block b and brings its image into view', {timeout: 5000}, async () => {
  // Feed a keyed problem through the pane's input error channel, available on both baselines.
  // The separate width test exercises the real warning producer.
  reportParseError(doc._publishedId, target, 'Problem on the second image')
  const pane = await mount()
  try {
    const row = [...pane.box.querySelectorAll('button.problem')].find((el) => el.textContent?.includes('Problem on the second image'))
    assert.ok(row, 'the Validation panel lists the problem')
    await click(row)
    assert.equal((pane.current() as {path?: string}).path, target)
    const dialog = await until(() => pane.box.querySelector('[role="dialog"][data-block-object="bildeblokk"]') ?? undefined, 'the keyed path opens the bildeblokk dialog')
    assert.equal(dialog.id, block)
    assert.equal(byId(pane.box, `${block}.tittel`)?.getAttribute('value'), 'Target block')
    assert.equal(byId(pane.box, `${sibling}.tittel`), undefined)
    await until(() => byId(pane.box, target), 'the nested image field is rendered at its keyed path')
    await until(() => byId(pane.box, target)?.contains(win.document.activeElement) ? true : undefined, 'focus reaches the nested image field')
    assert.ok(scrolled.some((el) => byId(pane.box, target)?.contains(el)), 'the target field is scrolled into view')
    assert.ok(byId(pane.box, 'innhold-problem'), 'the parent rich-text field still shows a mark')
    const mark = byId(pane.box, target)?.closest('.object-field')?.querySelector('legend .error-icon')
    assert.match(mark?.getAttribute('aria-label') ?? '', /Problem on the second image/)
    const closeImage = byId(pane.box, target)?.closest('[role="dialog"]')?.querySelector('button[aria-label="Close dialog"]')
    assert.ok(closeImage)
    await click(closeImage)
    assert.equal((pane.current() as {path?: string}).path, block)
    await click(row)
    await until(() => byId(pane.box, target), 'the same validation row reopens the image after closing it')
  } finally {
    await pane.done()
    reportParseError(doc._publishedId, target, null)
  }
})

test('copied paths switch same-type blocks, keep pending edits, and an image width warning jumps to its image', {timeout: 5000}, async () => {
  const pane = await mount(`${sibling}.tittel`)
  try {
    const first = await until(() => byId(pane.box, `${sibling}.tittel`), 'a copied URL opens the sibling block')
    assert.equal(first.getAttribute('value'), 'Sibling block')
    await editInput(first, 'Edited sibling')
    assert.equal(first.getAttribute('value'), 'Edited sibling', 'the input accepts the edit')
    await pane.go(`${block}.tittel`)
    const next = await until(() => byId(pane.box, `${block}.tittel`), 'changing the URL opens the target block')
    assert.equal(next.getAttribute('value'), 'Target block')
    assert.equal(byId(pane.box, `${sibling}.tittel`), undefined)
    await until(() => (pane.saved()?.innhold as {_key: string; tittel: string}[])?.find((item) => item._key === 'bb')?.tittel === 'Edited sibling' ? true : undefined, 'the first block keeps its edit when the URL switches blocks')
    const close = next.closest('[role="dialog"]')?.querySelector('button[aria-label="Close dialog"]')
    assert.ok(close)
    await click(close)
    assert.equal((pane.current() as {path?: string}).path, undefined)
    const row = [...pane.box.querySelectorAll('button.problem')].find((el) => el.textContent?.includes('Bildet er for smalt'))
    assert.ok(row, 'the image width warning appears')
    await click(row)
    const image = await until(() => byId(pane.box, target), 'the image width warning opens the second image')
    assert.equal((pane.current() as {path?: string}).path, target)
    assert.ok(image.closest('[role="dialog"]'))
  } finally {
    await pane.done()
  }
})

test('a validation jump opens a fold in a keyed block dialog and the fold stays closed after collapsing it', {timeout: 5000}, async () => {
  const card = 'innhold[_key=="c"]'
  const target = `${card}.kort.bilde`
  const pane = await mount()
  try {
    const row = [...pane.box.querySelectorAll('button.problem')].find((el) => el.textContent?.includes('Kortbildet er for smalt'))
    assert.ok(row, 'the nested image warning appears')
    await click(row)
    assert.equal((pane.current() as {path?: string}).path, target)
    const image = await until(() => byId(pane.box, target), 'the warning opens the fold and renders the image')
    const dialog = image.closest('[role="dialog"]')
    assert.equal(dialog?.id, card)
    const fold = dialog?.querySelector('button.object-toggle')
    assert.ok(fold)
    assert.equal(fold.getAttribute('aria-expanded'), 'true')

    await click(fold)
    assert.equal(fold.getAttribute('aria-expanded'), 'false', 'the fold stays closed after clicking Collapse')
    assert.equal(byId(pane.box, target), undefined)

    const titlePath = `${card}.tittel`
    const title = byId(pane.box, titlePath)
    assert.ok(title)
    await editInput(title, 'Edited card')
    assert.equal(title.getAttribute('value'), 'Edited card')
    assert.equal(fold.getAttribute('aria-expanded'), 'false', 'editing another field leaves the fold closed')

    await pane.go(titlePath)
    await pane.go(target)
    assert.equal(fold.getAttribute('aria-expanded'), 'true', 'a fresh jump to the image opens the fold again')
  } finally {
    await pane.done()
  }
})
