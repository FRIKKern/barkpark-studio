// The file picker said the list could not be loaded, and offered nothing: the person had to close it and
// open it again. It has the image picker's Retry now (ImageInput.tsx AssetPicker). The real FileInput and
// AssetPicker, mounted in happy-dom as in file-fields-mount.test.ts; `server` answers for the studio.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, beforeEach, test} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h, type ReactElement} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'

register('./tsx.hooks.mjs', import.meta.url)
/** What a list call answers (undefined: it fails), and every call asked. */
let server: (url: string) => unknown
let asked: string[] = []
/** The list calls only: the field asks for its own file's name too, and again by itself after a second. */
const lists = () => asked.filter((url) => url.startsWith('/api/media/files'))
globalThis.fetch = (async (url: string) => {
  asked.push(url)
  const body = server(url)
  return body ? Response.json(body) : new Response('down', {status: 503})
}) as typeof fetch
const win = new Window({url: 'http://localhost/structure/fieldTypes;f1'})
const g = globalThis as Record<string, unknown>
for (const k of Object.getOwnPropertyNames(win)) {
  if (k in globalThis) continue
  try {
    g[k] = (win as unknown as Record<string, unknown>)[k]
  } catch {}
}
for (const k of ['window', 'document', 'location', 'getSelection', 'requestAnimationFrame', 'cancelAnimationFrame']) Object.defineProperty(globalThis, k, {configurable: true, writable: true, value: k === 'window' ? win : (win as unknown as Record<string, unknown>)[k]})
g.IS_REACT_ACT_ENVIRONMENT = true
after(() => win.happyDOM.close())

const {FileInput} = await import('../components/FileInput.tsx')
const {AssetPicker} = await import('../components/ImageInput.tsx')
const {createRoot} = await import('react-dom/client')

const file = (id: string, name: string) => ({id, name, size: 1000, mimeType: 'application/pdf', createdAt: '2026-12-01T12:00:00Z'})
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))))
beforeEach(() => {
  asked = []
  server = () => undefined
})

/** `tool` in a document's form, with what the picker over it shows. */
async function mount(tool: ReactElement) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el as unknown as Element)
  const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
  await act(async () => root.render(h(QueryClientProvider, {client: qc}, h('div', {className: 'doc-main'}, h('div', {className: 'field'}, tool)))))
  await settle()
  const dialog = () => el.querySelector<HTMLElement>('[role="dialog"]')
  const named = (name: string) => [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent!.trim() === name)
  const press = async (b: HTMLElement | undefined) => {
    assert.ok(b, 'the button is there to press')
    await act(async () => b.click())
    await settle()
  }
  return {el, dialog, named, press, alert: () => dialog()?.querySelector('[role="alert"]') ?? null, done: () => act(async () => root.unmount())}
}
/** A file field holding the file `held`, with fields of its own, its picker opened. */
async function openPicker() {
  const values: unknown[] = []
  const value = {_type: 'file', asset: {_type: 'reference', _ref: 'asset-held'}, description: 'My words'}
  const field = {name: 'attachment', type: 'file', title: 'Attachment', options: {accept: '.pdf'}}
  const f = await mount(h(FileInput, {id: 'attachment', field, value, onChange: (v: unknown) => void values.push(v), openRef: () => {}} as never))
  await f.press(f.el.querySelector<HTMLElement>('[data-act="menu"]')!)
  await f.press([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((b) => b.textContent!.trim() === 'Select'))
  assert.ok(f.dialog(), 'the picker is open')
  return {...f, values}
}

test('a file list that did not load offers Retry, which reads it again in the open picker', async () => {
  const f = await openPicker()
  assert.match(f.alert()!.textContent!, /Could not load the files/)
  assert.ok(f.named('Retry'), 'Retry is offered')
  server = () => ({files: [file('report', 'report.pdf')], nextOffset: null})
  asked = []
  await f.press(f.named('Retry'))
  assert.deepEqual(lists(), ['/api/media/files?offset=0&accept=.pdf'], 'the same list is asked for, once')
  assert.equal(f.alert(), null, 'the message is gone')
  assert.ok(f.named('report.pdf'), 'the files are listed')
  assert.deepEqual(f.values, [], "the field's file and words are as they were")
  await f.press(f.named('report.pdf'))
  assert.deepEqual(f.values, [{_type: 'file', asset: {_type: 'reference', _ref: 'asset-report'}, description: 'My words'}], 'a pick after Retry goes into the field, beside its words')
  await f.done()
})

test('a Retry that fails too says so and can be pressed again', async () => {
  const f = await openPicker()
  asked = []
  await f.press(f.named('Retry'))
  assert.equal(lists().length, 1)
  assert.match(f.alert()!.textContent!, /Could not load the files/)
  assert.ok(f.named('Retry'), 'Retry is still offered')
  assert.deepEqual(f.values, [])
  await f.done()
})

test('a "Load more" that failed keeps the files listed, with Retry', async () => {
  let up = false
  server = (url) => (url.includes('offset=0') ? {files: [file('a', 'first.pdf')], nextOffset: 1} : up ? {files: [file('b', 'second.pdf')], nextOffset: null} : undefined)
  const f = await openPicker()
  await f.press(f.named('Load more'))
  assert.ok(f.named('first.pdf'), 'the files read before stay')
  up = true
  await f.press(f.named('Retry'))
  assert.equal(f.alert(), null)
  assert.ok(f.named('first.pdf'))
  await f.press(f.named('Load more'))
  assert.ok(f.named('second.pdf'), 'the next page is read')
  await f.done()
})

test("the file picker's message is drawn as the image picker's", async () => {
  const f = await openPicker()
  const files = f.alert()!.outerHTML.replace('the files: files →', '')
  await f.done()
  const i = await mount(h(AssetPicker, {title: 'Photo', path: 'photo', openRef: () => ({href: '#', selected: false, active: false}), onPick: () => {}, onClose: () => {}}))
  const images = i.alert()!.outerHTML.replace('the images: media list →', '')
  await i.done()
  assert.equal(files, images)
})

// The list takes Retry's place at once when the answer is quick, so the second press of a double-click
// landed on a file: it replaced the field's, and the picker closed. `detail` is the browser's count of
// the press, `at` when it came (ms).
async function click(b: HTMLElement | undefined, detail: number, at: number, clientX = 80, clientY = 90) {
  assert.ok(b, 'the button is there to press')
  const press = new MouseEvent('click', {bubbles: true, cancelable: true, detail, clientX, clientY})
  Object.defineProperty(press, 'timeStamp', {value: at})
  await act(async () => void b.dispatchEvent(press))
  await settle()
}
for (const [how, detail, at] of [
  ['a double-click', 2, 1200],
  ['a slow double-click', 2, 1800],
  ['two quick taps (a touch screen counts each as one)', 1, 1200],
] as const)
  test(`begun on Retry, ${how} picks no file; a press after that does`, async () => {
    const f = await openPicker()
    server = () => ({files: [file('report', 'report.pdf')], nextOffset: null})
    await click(f.named('Retry'), 1, 1000)
    await click(f.named('report.pdf'), detail, at, 81, 92)
    assert.deepEqual(f.values, [], "the field's file is as it was")
    assert.ok(f.named('report.pdf'), 'the picker is still open')
    await click(f.named('report.pdf'), 1, at + 100)
    assert.equal(f.values.length, 1)
    assert.equal(f.dialog(), null, 'a file picked closes it')
    await f.done()
  })

for (const [how, retry, pick, x, y] of [
  ['a quick click on another row', 1, 1, 80, 230],
  ['a second click elsewhere', 1, 2, 250, 90],
  ['a click after keyboard Retry', 0, 1, 0, 0],
  ['a keyboard choice after a click', 1, 0, 80, 90],
] as const)
  test(`after a failed Load more and Retry, ${how} picks the file right away`, async () => {
    server = (url) => url.includes('offset=0') ? {files: [file('a', 'first.pdf'), file('b', 'second.pdf')], nextOffset: 2} : undefined
    const f = await openPicker()
    await f.press(f.named('Load more'))
    assert.ok(f.named('second.pdf'), 'the file is already visible')
    await click(f.named('Retry'), retry, 1000, retry ? 80 : 0, retry ? 90 : 0)
    await click(f.named('second.pdf'), pick, 1300, x, y)
    assert.deepEqual(f.values, [{_type: 'file', asset: {_type: 'reference', _ref: 'asset-b'}, description: 'My words'}])
    assert.equal(f.dialog(), null)
    await f.done()
  })

test('a second click on a file without Retry picks it', async () => {
  server = () => ({files: [file('report', 'report.pdf')], nextOffset: null})
  const f = await openPicker()
  await click(f.named('report.pdf'), 2, 1000)
  assert.equal(f.values.length, 1)
  await f.done()
})

for (const intervening of [false, true])
  test(`a click where Retry stood works after ${intervening ? 'another click' : 'a pause'}`, async () => {
    const f = await openPicker()
    server = () => ({files: [file('report', 'report.pdf')], nextOffset: null})
    await click(f.named('Retry'), 1, 1000)
    if (intervening) await click(f.dialog()!.querySelector('th')!, 1, 1100, 40, 50)
    await click(f.named('report.pdf'), 1, intervening ? 1300 : 1600)
    assert.equal(f.values.length, 1)
    await f.done()
  })

async function openImages() {
  const values: string[] = []
  const f = await mount(h(AssetPicker, {title: 'Photo', path: 'photo', openRef: () => ({href: '#', selected: false, active: false}), onPick: (ref) => values.push(ref), onClose: () => {}}))
  return {...f, values, tile: () => f.dialog()!.querySelector<HTMLElement>('.asset-pick img')!}
}

const page = (id: string, nextOffset: number | null = null) => ({images: [{id, name: id + '.jpg'}], files: [file(id, id + '.pdf')], nextOffset})

for (const detail of [1, 2])
  test(`Retry followed by a nearby ${detail === 1 ? 'tap' : 'double-click ending on the thumbnail'} picks no image`, async (t) => {
    const f = await openImages()
    t.after(f.done)
    server = () => page('photo')
    await click(f.named('Retry'), 1, 1000)
    await click(f.tile(), detail, detail === 1 ? 1200 : 1800, 82, 91)
    assert.deepEqual(f.values, [])
    await click(f.tile(), 1, 1900)
    assert.deepEqual(f.values, ['asset-photo'])
  })

for (const [how, retry, pick, x, y] of [
  ['a click elsewhere', 1, 2, 240, 90],
  ['a keyboard choice', 1, 0, 80, 90],
  ['a click after keyboard Retry', 0, 1, 0, 0],
] as const)
  test(`after Load more fails, ${how} picks a visible image immediately`, async (t) => {
    server = (url) => url.includes('offset=0') ? page('first', 1) : undefined
    const f = await openImages()
    t.after(f.done)
    await f.press(f.named('Load more'))
    assert.ok(f.tile())
    await click(f.named('Retry'), retry, 1000, retry ? 80 : 0, retry ? 90 : 0)
    await click(pick ? f.tile() : f.tile().closest('button')!, pick, 1300, x, y)
    assert.deepEqual(f.values, ['asset-first'])
  })

for (const [kind, open] of [['image', openImages], ['file', openPicker]] as const) {
  for (const stillFailed of [false, true])
    test(`a triple-click on Retry picks no ${kind} when the ${stillFailed ? 'second' : 'first'} request succeeds`, async (t) => {
      const f = await open()
      t.after(f.done)
      const item = () => f.dialog()!.querySelector<HTMLElement>('.asset-pick img, .file-pick-name')!
      if (!stillFailed) server = () => page('first')
      await click(f.named('Retry'), 1, 1000)
      server = () => page('first')
      await click(stillFailed ? f.named('Retry') : item(), 2, 1100)
      assert.equal(f.values.length, 0)
      await click(item(), 3, 1200, 81, 91)
      assert.equal(f.values.length, 0)
      await click(item(), 1, 1300)
      assert.equal(f.values.length, 1)
    })

  for (const more of [false, true])
    test(`focus stays in the ${kind} picker when Retry disappears after a failed ${more ? 'Load more' : 'first page'}`, async (t) => {
      if (more) server = (url) => url.includes('offset=0') ? page('first', 1) : undefined
      const f = await open()
      t.after(f.done)
      if (more) await f.press(f.named('Load more'))
      server = (url) => more && url.includes('offset=0') ? page('first', 1) : page('last')
      const retry = f.named('Retry')!
      retry.focus()
      assert.ok(document.activeElement === retry)
      await f.press(retry)
      assert.equal(f.alert(), null)
      assert.ok(f.dialog()!.contains(document.activeElement), 'focus stays inside after Retry')
      if (more) {
        f.named('Load more')!.focus()
        await f.press(f.named('Load more'))
        assert.ok(!f.named('Load more'))
        assert.ok(f.dialog()!.contains(document.activeElement), 'focus stays inside after the last page')
      }
    })
}
