// An upload ends a while after it began. What is typed meanwhile stays (an image's alt, a file's note,
// a list's other items), and the new file goes where its field is by then: a moved list item, nowhere
// for a removed one, whether the item's dialog is open or closed. The real document pane on the real
// save (offline: nothing is sent), mounted in happy-dom; the library's answer to an upload's first
// question (/api/media/by-sha1) is held until the test lets it go. Last, an image's hotspot and crop.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h, type ReactNode} from 'react'
import {notifyManager, QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import type {Doc, Field, Schema} from './data.ts'

register('./tsx.hooks.mjs', import.meta.url)
const href = '/structure/post;p1'
const win = new Window({url: `http://localhost${href}`})
const globals = globalThis as Record<string, unknown>
for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globals)) globals[name] = (win as unknown as Record<string, unknown>)[name]
}
class Quiet extends EventTarget { close() {} }
/** Lets the held upload go: the library has the file, as asset-new. */
let answer: (() => void) | undefined
const network = (url: unknown, init?: {signal?: AbortSignal}) =>
  new Promise((resolve, reject) => {
    if (!String(url).startsWith('/api/media/by-sha1')) return reject(new Error('no network in this test'))
    init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
    answer = () => resolve({ok: true, json: async () => ({ref: 'asset-new'})})
  })
for (const [name, value] of Object.entries({window: win, document: win.document, location: win.location, CSS: win.CSS, getSelection: win.getSelection, requestAnimationFrame: (frame: FrameRequestCallback) => win.setTimeout(() => frame(win.performance.now()), 16), cancelAnimationFrame: win.clearTimeout, EventSource: Quiet, fetch: network, Worker: undefined, BroadcastChannel: undefined, IS_REACT_ACT_ENVIRONMENT: true})) {
  Object.defineProperty(globalThis, name, {configurable: true, writable: true, value})
}
Object.defineProperty(globalThis.navigator, 'onLine', {configurable: true, value: false})
const interval = globalThis.setInterval
// The studio's page-wide clock should not keep the test process alive.
globalThis.setInterval = ((...args: Parameters<typeof interval>) => interval(...args).unref()) as typeof interval
after(() => win.happyDOM.close())

const {DocumentPane} = await import('../components/DocumentPane.tsx')
const {BlockObjectDialog} = await import('../components/BlockObjectDialog.tsx')
const {loadDocEditors} = await import('../components/DocEditors.tsx')
const {docQuery, schemasQuery} = await import('./data.ts')
const {fileInfoQuery} = await import('./file-info.ts')
const {meQuery} = await import('./session.ts')
const {edit, forgetEdits} = await import('./edits.ts')
const {undo} = await import('./edits.ts')
const {createRoot} = await import('react-dom/client')
await loadDocEditors()

const alt: Field = {name: 'alt', title: 'Alternative text', type: 'string'}
const picture: Field = {name: 'image', type: 'image', fields: [alt]}
const gallery: Field = {name: 'gallery', title: 'Gallery', type: 'arrayOf', of: picture}
const schema: Schema = {name: 'post', title: 'Post', fields: [
  {name: 'cover', title: 'Cover', type: 'image', fields: [alt], options: {hotspot: true}} as Field,
  {name: 'paper', title: 'Paper', type: 'file', fields: [{name: 'note', title: 'Note', type: 'string'}]},
  gallery,
  {name: 'cards', title: 'Cards', type: 'arrayOf', of: {name: 'card', type: 'composite', fields: [
    {name: 'heading', title: 'Heading', type: 'string'},
    {name: 'photo', title: 'Photo', type: 'image'},
    {name: 'shots', title: 'Shots', type: 'arrayOf', of: picture},
  ]}},
]}
const OLD = {_type: 'reference', _ref: 'asset-old'}
const NEW = {_type: 'reference', _ref: 'asset-new'}
const placed = {hotspot: {x: 0.2, y: 0.2, width: 0.4, height: 0.4}, crop: {top: 0.1, bottom: 0, left: 0, right: 0}}
const cover = {_type: 'image', asset: OLD, alt: 'Old', ...placed}
const a = {_key: 'a', ...cover}
const b = {_key: 'b', ...cover}
const card = {_key: 'c', _type: 'card', heading: 'Old', photo: {_type: 'image', asset: OLD}, shots: []}
const post: Doc = {
  _id: 'drafts.p1', _publishedId: 'p1', _type: 'post', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '',
  cover, paper: {_type: 'file', asset: OLD, note: 'Old'}, gallery: [a, b], cards: [card],
}

type Box = ReturnType<typeof win.document.createElement>
const byId = (box: Box, id: string) => [...box.querySelectorAll('[id]')].find((el) => el.id === id)
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
async function until<T>(read: () => T | undefined, message: string): Promise<T> {
  for (let i = 0; i < 300; i++) {
    const result = read()
    if (result !== undefined) return result
    await act(async () => { await pause(10) })
  }
  assert.fail(message)
}
async function click(box: Box, selector: string) {
  const el = box.querySelector(selector)
  assert.ok(el, `${selector} is there`)
  await act(async () => { el.dispatchEvent(new win.MouseEvent('click', {bubbles: true})) })
}
async function write(box: Box, id: string, text: string) {
  const input = await until(() => byId(box, id), `${id} is drawn`)
  await act(async () => {
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new win.Event('input', {bubbles: true}))
  })
}
/** Opens a list item's dialog from its row, as a click does. */
async function open(box: Box, item: string) {
  const row = [...box.querySelectorAll('.array-row')].find((el) => el.getAttribute('data-presence-path') === item)
  const button = row?.querySelector('button.array-item-preview')
  assert.ok(button, `${item} has a row`)
  await act(async () => { button.dispatchEvent(new win.MouseEvent('click', {bubbles: true})) })
}
const close = (box: Box) => click(box, '.item-dialog:not([data-block-object]) button[aria-label="Close dialog"]')
const newFile = () => new File(['a new picture'], 'new.jpg', {type: 'image/jpeg'})
/** The upload is on its way: it ends when the function this gives back is called. */
async function underWay(begin: () => void) {
  answer = undefined
  await act(async () => begin())
  const end = await until(() => answer, 'the upload asks the library for the file')
  return () => act(async () => { end(); await pause(20) })
}
/** Chooses a new file in the image or file field at `id`. */
async function upload(box: Box, id: string) {
  const chooser = await until(() => byId(box, id)?.querySelector('input[type="file"]') ?? undefined, `${id} takes a file`)
  Object.defineProperty(chooser, 'files', {configurable: true, value: [newFile()]})
  return underWay(() => void chooser.dispatchEvent(new win.Event('change', {bubbles: true})))
}
/** Drops a new file on the list at `id`, whose last item is then its row. `fails`: the library does not have the file, and it can't be sent (offline). */
async function dropOn(box: Box, id: string, fails: boolean) {
  const list = await until(() => byId(box, id)?.closest('.array-drop') ?? undefined, `${id} takes a drop`)
  const drop = Object.assign(new win.Event('drop', {bubbles: true, cancelable: true}), {dataTransfer: {types: ['Files'], files: [newFile()]}})
  const library = globalThis.fetch
  if (fails) globalThis.fetch = ((...args: Parameters<typeof fetch>) => library(...args).then(() => ({ok: false}))) as unknown as typeof fetch
  const end = await underWay(() => void list.dispatchEvent(drop))
  globalThis.fetch = library
  return end
}

async function render(node: ReactNode, initial = post) {
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  qc.setQueryData(schemasQuery.queryKey, [schema])
  qc.setQueryData(docQuery('post', 'p1').queryKey, initial)
  qc.setQueryData(meQuery.queryKey, {canWrite: true, canPublish: true, signIn: 'shared'} as never)
  for (const id of ['asset-old', 'asset-new']) qc.setQueryData(fileInfoQuery(id).queryKey, {id, name: id, width: 1400, size: 1, mimeType: 'image/jpeg', createdAt: ''})
  const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc, scope: {current: null}}, history: createMemoryHistory({initialEntries: [href]})})
  router.navigate = async () => {}
  await router.load()
  const box = win.document.createElement('div')
  win.document.body.append(box)
  const root = createRoot(box as unknown as Element)
  await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never, node))))
  const saved = () => qc.getQueryData<Doc>(docQuery('post', 'p1').queryKey)!
  return {
    box, saved,
    /** Another change to the list meanwhile, as a drag or Remove makes it: the whole list. */
    setGallery: (next: unknown[]) => act(async () => assert.notEqual(edit(qc, saved(), 'gallery', next), false)),
    /** A text written at a path, as its input does. */
    change: (path: string, text: string) => act(async () => assert.notEqual(edit(qc, saved(), path, text), false)),
    undo: (back = true) => act(async () => void undo(qc, 'p1', back)),
    done: async () => { await act(async () => root.unmount()); box.remove(); forgetEdits(); qc.clear() },
  }
}
const pane = (initial = post) => render(h(DocumentPane, {panes: [{kind: 'doc' as const, type: 'post', id: 'p1'}], index: 0, closeHref: '/structure/post', header: 'Post', closeIcon: null}), initial)
const LIMIT = {timeout: 20_000}

test('the alt typed while an image uploads stays; the old hotspot and crop go', LIMIT, async () => {
  const p = await pane()
  try {
    const end = await upload(p.box, 'cover')
    await write(p.box, 'cover.alt', 'Typed meanwhile')
    await end()
    assert.deepEqual(p.saved().cover, {_type: 'image', asset: NEW, alt: 'Typed meanwhile'})
  } finally {
    await p.done()
  }
})

const legacy = {assetId: 'old', url: '/old.jpg', alt: 'Old', caption: 'At dawn', ...placed}
const replaced = {asset: {_ref: 'asset-new'}, assetId: 'new', url: '/new.jpg', alt: 'Old', caption: 'At dawn'}

/** The upload has returned a ref. Hold the separate request for the URL the site reads. */
async function replacingCover(t: TestContext) {
  const p = await pane({...post, cover: legacy})
  const library = globalThis.fetch
  const requests: ((response: Response) => void)[] = []
  globalThis.fetch = (input, init) => String(input) === '/api/media/new/info' ? new Promise<Response>((resolve) => requests.push(resolve)) : library(input, init)
  t.after(async () => {
    globalThis.fetch = library
    await p.done()
  })
  const end = await upload(p.box, 'cover')
  await end()
  assert.equal(requests.length, 1, 'the new URL was requested')
  const reply = async (response: Response) => {
    const send = requests.shift()
    assert.ok(send, 'a lookup is pending')
    await act(async () => { send(response); await pause(20) })
  }
  return {...p, reply}
}

for (const failure of ['unavailable', 'missing URL'] as const)
  test(`an image lookup fails (${failure}): keep the old image and offer Retry without uploading again`, LIMIT, async (t) => {
    const p = await replacingCover(t)
    await p.reply(failure === 'unavailable' ? new Response(null, {status: 503}) : Response.json({url: '  '}))
    assert.deepEqual(p.saved().cover, legacy)
    const alert = byId(p.box, 'cover')!.querySelector('[role="alert"]')
    assert.match(alert?.textContent ?? '', /Could not get the new image URL/)
    assert.equal(alert?.querySelector('button')?.textContent?.trim(), 'Retry')
    await click(p.box, '[id="cover"] [role="alert"] button')
    await p.reply(Response.json({url: '/new.jpg'}))
    assert.deepEqual(p.saved().cover, replaced)
    assert.equal(byId(p.box, 'cover')!.querySelector('[role="alert"]'), null)
  })

test('a replacement writes the ref, assetId and URL together and keeps the latest words', LIMIT, async (t) => {
  const p = await replacingCover(t)
  assert.deepEqual(p.saved().cover, legacy)
  await p.change('cover.alt', 'Typed meanwhile')
  await p.reply(Response.json({url: '/new.jpg'}))
  assert.deepEqual(p.saved().cover, {...replaced, alt: 'Typed meanwhile'})
})

test('clearing the image during the lookup keeps it cleared when the URL arrives', LIMIT, async (t) => {
  const p = await replacingCover(t)
  await click(p.box, '[id="cover"] [data-act="menu"]')
  const clear = await until(() => win.document.querySelector('.field-image-menu .danger') ?? undefined, 'the menu opens')
  await act(async () => void clear.dispatchEvent(new win.MouseEvent('click', {bubbles: true})))
  assert.equal(p.saved().cover, undefined)
  await p.reply(Response.json({url: '/new.jpg'}))
  assert.equal(p.saved().cover, undefined)
})

test('a URL edited during lookup wins even when the asset id is unchanged', LIMIT, async (t) => {
  const p = await replacingCover(t)
  await p.change('cover.url', '/edited.jpg')
  await p.reply(Response.json({url: '/new.jpg'}))
  assert.deepEqual(p.saved().cover, {...legacy, url: '/edited.jpg'})
})

test('starting another replacement retires the first lookup even before the second upload finishes', LIMIT, async (t) => {
  const p = await replacingCover(t)
  const end = await upload(p.box, 'cover')
  await p.reply(Response.json({url: '/first.jpg'}))
  assert.deepEqual(p.saved().cover, legacy)
  await end()
  await p.reply(Response.json({url: '/new.jpg'}))
  assert.deepEqual(p.saved().cover, replaced)
})

test('the last image chosen in a reopened list item wins even when the first URL arrives first', LIMIT, async (t) => {
  const path = 'gallery[_key=="a"]'
  const item = {_key: 'a', _type: 'image', ...legacy}
  const p = await pane({...post, gallery: [item, b]})
  const library = globalThis.fetch
  const refs = ['asset-first', 'asset-new']
  const requests = new Map<string, (response: Response) => void>()
  globalThis.fetch = (input, init) => {
    const url = String(input)
    if (url.startsWith('/api/media/by-sha1')) return library(input, init).then(() => Response.json({ref: refs.shift()}))
    if (url === '/api/media/first/info' || url === '/api/media/new/info') return new Promise<Response>((resolve) => requests.set(url, resolve))
    return library(input, init)
  }
  t.after(async () => {
    globalThis.fetch = library
    await p.done()
  })
  await open(p.box, path)
  const first = await upload(p.box, path)
  await first()
  assert.ok(requests.has('/api/media/first/info'))
  await close(p.box)
  await open(p.box, path)
  const second = await upload(p.box, path)
  await second()
  assert.ok(requests.has('/api/media/new/info'))
  await act(async () => { requests.get('/api/media/first/info')!(Response.json({url: '/first.jpg'})); await pause(20) })
  const afterFirst = p.saved().gallery
  await act(async () => { requests.get('/api/media/new/info')!(Response.json({url: '/new.jpg'})); await pause(20) })
  assert.deepEqual(afterFirst, [item, b])
  assert.deepEqual(p.saved().gallery, [{_key: 'a', _type: 'image', ...replaced}, b])
})

test("a file's own field typed while it uploads stays", LIMIT, async () => {
  const p = await pane()
  try {
    const end = await upload(p.box, 'paper')
    await write(p.box, 'paper.note', 'Typed meanwhile')
    await end()
    assert.deepEqual(p.saved().paper, {_type: 'file', asset: NEW, note: 'Typed meanwhile'})
  } finally {
    await p.done()
  }
})

test("a list item's upload that ends after its dialog closed: every text typed stays, the file in its own item where that was moved", LIMIT, async () => {
  const p = await pane()
  try {
    await open(p.box, 'gallery[_key=="a"]')
    const end = await upload(p.box, 'gallery[_key=="a"]')
    await write(p.box, 'gallery[_key=="a"].alt', 'A typed meanwhile')
    await close(p.box)
    await open(p.box, 'gallery[_key=="b"]')
    await write(p.box, 'gallery[_key=="b"].alt', 'B typed meanwhile')
    await close(p.box)
    await p.setGallery([...(p.saved().gallery as unknown[])].reverse())
    await end()
    assert.deepEqual(p.saved().gallery, [{...b, alt: 'B typed meanwhile'}, {_key: 'a', _type: 'image', asset: NEW, alt: 'A typed meanwhile'}])
  } finally {
    await p.done()
  }
})

test('a list item removed while its file uploads does not come back', LIMIT, async () => {
  const p = await pane()
  try {
    await open(p.box, 'gallery[_key=="a"]')
    const end = await upload(p.box, 'gallery[_key=="a"]')
    await close(p.box)
    await p.setGallery([b])
    const before = p.saved()
    await end()
    assert.deepEqual(p.saved().gallery, [b])
    assert.equal(p.saved(), before, 'nothing is written')
  } finally {
    await p.done()
  }
})

test("an object item's other fields, typed while an image in it uploads, stay", LIMIT, async () => {
  const p = await pane()
  try {
    await open(p.box, 'cards[_key=="c"]')
    const end = await upload(p.box, 'cards[_key=="c"].photo')
    await write(p.box, 'cards[_key=="c"].heading', 'Typed meanwhile')
    await end()
    assert.deepEqual(p.saved().cards, [{...card, heading: 'Typed meanwhile', photo: {_type: 'image', asset: NEW}}])
  } finally {
    await p.done()
  }
})

test('a cancelled upload changes nothing, neither in a field nor of a file dropped on a list in an item', LIMIT, async () => {
  const p = await pane()
  try {
    await upload(p.box, 'cover')
    await write(p.box, 'cover.alt', 'Typed meanwhile')
    await click(p.box, '[id="cover"] .upload-cancel')
    await act(async () => { await pause(20) })
    assert.deepEqual(p.saved().cover, {...cover, alt: 'Typed meanwhile'})

    await open(p.box, 'cards[_key=="c"]')
    const list = await until(() => byId(p.box, 'cards[_key=="c"].shots')?.closest('.array-drop') ?? undefined, 'the list takes a drop')
    const drop = Object.assign(new win.Event('drop', {bubbles: true, cancelable: true}), {dataTransfer: {types: ['Files'], files: [newFile()]}})
    await underWay(() => void list.dispatchEvent(drop))
    await write(p.box, 'cards[_key=="c"].heading', 'Typed meanwhile')
    await click(p.box, '.array-item-uploading .upload-cancel')
    await act(async () => { await pause(20) })
    assert.deepEqual(p.saved().cards, [{...card, heading: 'Typed meanwhile'}])
  } finally {
    await p.done()
  }
})

test("a rich-text object's dialog, whose value is its own until it closes: the same for a list in it", LIMIT, async () => {
  const at = 'body[_key=="x"]'
  let value: unknown
  const request = {type: 'card', title: 'Card', inline: false, error: null, fields: [gallery], value: {type: 'card', gallery: [a, b]}}
  const p = await render(h('div', {className: 'doc-main'}, h(BlockObjectDialog, {request, path: at, openRef: () => ({href: '#', selected: false, active: false}), onDone: (v: unknown) => void (value = v)})))
  try {
    await until(() => byId(p.box, `${at}.gallery`), 'the dialog shows the list')
    await open(p.box, `${at}.gallery[_key=="a"]`)
    const end = await upload(p.box, `${at}.gallery[_key=="a"]`)
    await write(p.box, `${at}.gallery[_key=="a"].alt`, 'A typed meanwhile')
    await close(p.box)
    await open(p.box, `${at}.gallery[_key=="b"]`)
    await write(p.box, `${at}.gallery[_key=="b"].alt`, 'B typed meanwhile')
    await close(p.box)
    await end()
    await click(p.box, '[data-block-object] button[aria-label="Close dialog"]')
    assert.deepEqual(value, {type: 'card', gallery: [{_key: 'a', _type: 'image', asset: NEW, alt: 'A typed meanwhile'}, {...b, alt: 'B typed meanwhile'}]})
  } finally {
    await p.done()
  }
})

// A dropped file's row shows only its progress, but its dialog opens from a link or a problem in the
// Validation panel, and another pane or person can write in it.
for (const how of ['cancelled', 'failed'] as const)
  test(`a ${how} upload of a dropped file leaves its row when something was written in it`, LIMIT, async () => {
    const p = await pane()
    try {
      const end = await dropOn(p.box, 'gallery', how === 'failed')
      const {_key} = (p.saved().gallery as {_key: string}[]).at(-1)!
      await p.change(`gallery[_key=="${_key}"].alt`, 'Typed meanwhile')
      if (how === 'failed') await end()
      else await click(p.box, '.array-item-uploading .upload-cancel')
      await act(async () => { await pause(20) })
      assert.deepEqual(p.saved().gallery, [a, b, {_key, _type: 'image', alt: 'Typed meanwhile'}])
    } finally {
      await p.done()
    }
  })

for (const how of ['ends', 'fails'] as const)
  test(`a drop undone before its upload ${how}: nothing is written, and Redo still brings the row back`, LIMIT, async () => {
    const p = await pane()
    try {
      const end = await dropOn(p.box, 'gallery', how === 'fails')
      const dropped = p.saved().gallery
      await p.undo()
      assert.deepEqual(p.saved().gallery, [a, b], 'the drop is undone')
      const before = p.saved()
      await end()
      const unwritten = p.saved() === before
      await p.undo(false)
      assert.deepEqual(p.saved().gallery, dropped, 'Redo brings the row back')
      assert.ok(unwritten, 'nothing is written')
    } finally {
      await p.done()
    }
  })

test("a failed upload takes its empty row away, never another row of the same key that something is written in", LIMIT, async () => {
  const p = await pane()
  try {
    const end = await dropOn(p.box, 'gallery', true)
    const empty = (p.saved().gallery as {_key: string}[]).at(-1)!
    const written = {...empty, alt: 'Written'}
    await p.setGallery([a, b, written, empty])
    await end()
    assert.deepEqual(p.saved().gallery, [a, b, written])
  } finally {
    await p.done()
  }
})

// Hotspot and crop are two parts of one image, written at the same moment. A rich-text image's dialog holds
// the image itself: the second part must go on top of the first, and neither may bring an older image back.
const framed = {_type: 'image', asset: OLD, alt: 'Old', hotspot: {x: 0.5, y: 0.5, width: 0.4, height: 0.4}, crop: {top: 0.1, bottom: 0, left: 0, right: 0}}
const movedSpot = {...framed.hotspot, x: 0.505}
const movedCrop = {...framed.crop, top: 0.095, bottom: 0.005}
/** An image block's dialog, as the Portable Text input opens it (lib/pt-value.ts dialogFields); `closed` closes it and gives what it answers. */
async function imageBlock(image: Record<string, unknown> = framed) {
  let answer: unknown = 'not closed'
  const field: Field = {name: 'image', title: 'Image', type: 'image', fields: [alt], options: {hotspot: true}} as Field
  const request = {type: 'image', title: 'Image', inline: false, error: null, fields: [field], value: {type: 'image', image}}
  const p = await render(h('div', {className: 'doc-main'}, h(BlockObjectDialog, {request, path: 'body.image', openRef: () => ({href: '#', selected: false, active: false}), onDone: (v: unknown) => void (answer = v)})))
  return {...p, closed: async () => { await click(p.box, '[data-block-object] button[aria-label="Close dialog"]'); return answer }}
}
async function openHotspot(box: Box, id: string) {
  await until(() => byId(box, id)?.querySelector('input[type="file"]') ?? undefined, `${id} is live`)
  await click(box, `[id="${id}"] [data-act="edit"]`)
  await until(() => box.querySelector('.hotspot-dialog') ?? undefined, 'the hotspot dialog opens')
}
const arrow = (box: Box, handle: 'hotspot' | 'crop', key: string) =>
  act(async () => void box.querySelector(`[data-handle="${handle}"]`)!.dispatchEvent(new win.KeyboardEvent('keydown', {key, bubbles: true, cancelable: true})))
const closeHotspot = (box: Box) => click(box, '.hotspot-dialog button[aria-label="Close dialog"]')

for (const [what, moves, wanted] of [
  ['the hotspot moved alone', [['hotspot', 'ArrowRight']], {hotspot: movedSpot}],
  ['the crop moved alone', [['crop', 'ArrowUp']], {crop: movedCrop}],
  ['the hotspot moved, then at once the crop', [['hotspot', 'ArrowRight'], ['crop', 'ArrowUp']], {hotspot: movedSpot, crop: movedCrop}],
  ['the crop moved, then at once the hotspot', [['crop', 'ArrowUp'], ['hotspot', 'ArrowRight']], {hotspot: movedSpot, crop: movedCrop}],
] as const)
  test(`a rich-text image keeps both its hotspot and its crop: ${what}`, LIMIT, async () => {
    const p = await imageBlock()
    try {
      await openHotspot(p.box, 'body.image.image')
      for (const [handle, key] of moves) await arrow(p.box, handle, key)
      await closeHotspot(p.box)
      assert.deepEqual(await p.closed(), {type: 'image', image: {...framed, ...wanted}})
    } finally {
      await p.done()
    }
  })

test('a hotspot drag across a replacement keeps the drag but drops the old crop on screen and on release', LIMIT, async (t) => {
  const p = await replacingCover(t)
  await openHotspot(p.box, 'cover')
  const spot = p.box.querySelector('[data-handle="hotspot"]')!
  spot.closest('svg')!.getBoundingClientRect = () => new win.DOMRect(0, 0, 100, 100)
  const pointer = (type: string, clientX: number, clientY: number) => new win.PointerEvent(type, {button: 0, clientX, clientY, bubbles: true, cancelable: true})
  await act(async () => void spot.dispatchEvent(pointer('pointerdown', 20, 20)))
  await act(async () => void win.dispatchEvent(pointer('pointermove', 40, 50)))
  await p.reply(Response.json({url: '/new.jpg'}))
  const cropTop = () => p.box.querySelector('[data-handle="crop"]')!.getAttribute('y')
  const topAtSwap = cropTop()
  await act(async () => void win.dispatchEvent(pointer('pointermove', 50, 50)))
  await act(async () => void win.dispatchEvent(pointer('pointerup', 50, 50)))
  assert.equal(topAtSwap, '0')
  assert.equal(cropTop(), '0')
  assert.deepEqual(p.saved().cover, {...replaced, hotspot: framed.hotspot, crop: {...framed.crop, top: 0}})
})

// The replacement can be in the document a moment before the dialog draws it.
test('a hotspot let go before the replacement is drawn does not bring back the old crop', LIMIT, async (t) => {
  const p = await replacingCover(t)
  // The document is already waiting to save, so the replacement changes no save state that would draw it.
  await p.change('cover.alt', 'Typed meanwhile')
  await openHotspot(p.box, 'cover')
  const spot = p.box.querySelector('[data-handle="hotspot"]')!
  spot.closest('svg')!.getBoundingClientRect = () => new win.DOMRect(0, 0, 100, 100)
  const pointer = (type: string, clientX: number, clientY: number) => new win.PointerEvent(type, {button: 0, clientX, clientY, bubbles: true, cancelable: true})
  const cropTop = () => p.box.querySelector('[data-handle="crop"]')!.getAttribute('y')
  await act(async () => void spot.dispatchEvent(pointer('pointerdown', 20, 20)))
  await act(async () => void win.dispatchEvent(pointer('pointermove', 40, 50)))
  const undrawn: (() => void)[] = []
  const draw = () => {
    notifyManager.setScheduler((notify) => setTimeout(notify, 0))
    undrawn.splice(0).forEach((notify) => notify())
  }
  t.after(draw)
  notifyManager.setScheduler((notify) => void undrawn.push(notify))
  await p.reply(Response.json({url: '/new.jpg'}))
  const swapped = p.saved().cover
  const drawn = cropTop()
  await act(async () => void win.dispatchEvent(pointer('pointerup', 40, 50)))
  const released = p.saved().cover
  await act(async () => { draw(); await pause(20) })
  assert.deepEqual(swapped, {...replaced, alt: 'Typed meanwhile'}, 'the document has the new image')
  assert.equal(drawn, '35', 'the dialog still shows the old one')
  assert.deepEqual(released, {...replaced, alt: 'Typed meanwhile', hotspot: {...placed.hotspot, x: 0.4, y: 0.5}, crop: {...placed.crop, top: 0}})
  assert.equal(cropTop(), '0')
})

test('a hotspot let go before the replacement is drawn does not bring back the old crop in a rich-text image', LIMIT, async (t) => {
  const p = await imageBlock({_type: 'image', ...legacy})
  const library = globalThis.fetch
  let known: (() => void) | undefined
  globalThis.fetch = (input, init) => String(input) === '/api/media/new/info' ? new Promise<Response>((resolve) => { known = () => resolve(Response.json({url: '/new.jpg'})) }) : library(input, init)
  t.after(async () => {
    globalThis.fetch = library
    await p.done()
  })
  const end = await upload(p.box, 'body.image.image')
  await end()
  await openHotspot(p.box, 'body.image.image')
  const spot = p.box.querySelector('[data-handle="hotspot"]')!
  spot.closest('svg')!.getBoundingClientRect = () => new win.DOMRect(0, 0, 100, 100)
  const pointer = (type: string, clientX: number, clientY: number) => new win.PointerEvent(type, {button: 0, clientX, clientY, bubbles: true, cancelable: true})
  await act(async () => void spot.dispatchEvent(pointer('pointerdown', 20, 20)))
  await act(async () => void win.dispatchEvent(pointer('pointermove', 40, 50)))
  let drawn: string | null = null
  // One act: the replacement and the release are both queued before the dialog draws again.
  await act(async () => {
    known!()
    await pause(20)
    drawn = p.box.querySelector('[data-handle="crop"]')!.getAttribute('y')
    win.dispatchEvent(pointer('pointerup', 40, 50))
  })
  await closeHotspot(p.box)
  assert.equal(drawn, '35', 'the dialog still shows the old one')
  assert.deepEqual(await p.closed(), {type: 'image', image: {_type: 'image', ...replaced, hotspot: {...placed.hotspot, x: 0.4, y: 0.5}, crop: {...placed.crop, top: 0}}})
})

// Older content also holds the file's url, which its site reads. After a new file it comes a moment later.
test("a rich-text image whose new url comes in the middle of a hotspot drag keeps it", LIMIT, async () => {
  const p = await imageBlock({_type: 'image', assetId: 'old', url: '/old.jpg', alt: 'Old'})
  const library = globalThis.fetch
  let known: (() => void) | undefined
  globalThis.fetch = ((...args: Parameters<typeof fetch>) =>
    String(args[0]) === '/api/media/new/info' ? new Promise((resolve) => { known = () => resolve({ok: true, json: async () => ({url: '/new.jpg'})} as Response) }) : library(...args)) as typeof fetch
  try {
    const end = await upload(p.box, 'body.image.image')
    await end()
    await openHotspot(p.box, 'body.image.image')
    const size = p.box.querySelector('[data-handle="hotspotHandle"]')!
    size.closest('svg')!.getBoundingClientRect = () => new win.DOMRect(0, 0, 100, 100)
    const pointer = (type: string, clientX: number) => new win.PointerEvent(type, {button: 0, clientX, clientY: 50, bubbles: true, cancelable: true})
    await act(async () => void size.dispatchEvent(pointer('pointerdown', 50)))
    await act(async () => { known!(); await pause(20) })
    await act(async () => void win.dispatchEvent(pointer('pointermove', 40)))
    await act(async () => void win.dispatchEvent(pointer('pointerup', 40)))
    await closeHotspot(p.box)
    assert.deepEqual(await p.closed(), {type: 'image', image: {
      _type: 'image', alt: 'Old', asset: {_ref: 'asset-new'}, assetId: 'new', url: '/new.jpg',
      hotspot: {x: 0.5, y: 0.5, width: 0.8, height: 1}, crop: {top: 0, bottom: 0, left: 0, right: 0},
    }})
  } finally {
    globalThis.fetch = library
    await p.done()
  }
})

test('a rich-text image cleared after its hotspot was moved stays cleared', LIMIT, async () => {
  const p = await imageBlock()
  try {
    await openHotspot(p.box, 'body.image.image')
    await arrow(p.box, 'hotspot', 'ArrowRight')
    await closeHotspot(p.box)
    await click(p.box, '[id="body.image.image"] [data-act="menu"]')
    const clear = await until(() => win.document.querySelector('.field-image-menu .danger') ?? undefined, 'the menu opens')
    await act(async () => void clear.dispatchEvent(new win.MouseEvent('click', {bubbles: true})))
    assert.deepEqual(await p.closed(), {type: 'image', image: undefined})
  } finally {
    await p.done()
  }
})

test("an image field's hotspot and crop still go to their own paths", LIMIT, async () => {
  const p = await pane()
  try {
    await p.change('cover', framed as never)
    await openHotspot(p.box, 'cover')
    await arrow(p.box, 'hotspot', 'ArrowRight')
    await p.change('cover.alt', 'Typed meanwhile')
    await arrow(p.box, 'crop', 'ArrowUp')
    await closeHotspot(p.box)
    assert.deepEqual(p.saved().cover, {...framed, alt: 'Typed meanwhile', hotspot: movedSpot, crop: movedCrop})
  } finally {
    await p.done()
  }
})
