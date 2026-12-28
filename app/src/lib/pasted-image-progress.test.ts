// An image pasted into a rich text shows its upload as the image field does: its name, how far it is, and
// Cancel, which puts nothing in and leaves the text alone. Two on their way at once are told apart, and
// land in the order they were pasted. A table's cell holds only text: one pasted there goes after its table.
// The real field in happy-dom; the test answers for the server.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import type {PtBlock} from './pt-value.ts'

register('./tsx.hooks.mjs', import.meta.url)
const win = new Window({url: 'http://localhost/'})
const globals = globalThis as Record<string, unknown>
for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globals)) globals[name] = (win as unknown as Record<string, unknown>)[name]
}
/** The uploads being sent, by file name. */
const sent = new Map<string, Sending>()
class Sending {
  upload: {onprogress?: (e: unknown) => void; onload?: () => void} = {}
  status = 0
  responseText = ''
  aborted = false
  onload?: () => void
  onabort?: () => void
  open() {}
  send(body: FormData) { sent.set((body.get('file') as File).name, this) }
  abort() { this.aborted = true; this.onabort?.() }
  reach(fraction: number) { this.upload.onprogress?.({lengthComputable: true, loaded: fraction * 100, total: 100}) }
  fail() { this.status = 500; this.onload?.() }
  land(ref: string) { this.status = 200; this.responseText = JSON.stringify({ref}); this.onload?.() }
}
for (const [name, value] of Object.entries({window: win, document: win.document, getSelection: win.getSelection, requestAnimationFrame: win.requestAnimationFrame, cancelAnimationFrame: win.cancelAnimationFrame, fetch: async () => ({ok: false}), XMLHttpRequest: Sending, Worker: undefined, IS_REACT_ACT_ENVIRONMENT: true})) {
  Object.defineProperty(globalThis, name, {configurable: true, writable: true, value})
}
Object.defineProperty(globalThis.navigator, 'onLine', {configurable: true, value: true})
// A drag looks its block up by a path with escaped quotes in it, which this DOM's selectors do not read.
for (const name of ['matches', 'querySelector'] as const) {
  const real = win.Element.prototype[name] as (this: unknown, selector: string) => unknown
  Object.defineProperty(win.Element.prototype, name, {configurable: true, writable: true, value(this: unknown, selector: string) {
    return real.call(this, selector.replace(/^\[data-pt-path="(.*)"\]$/, (_, path: string) => `[data-pt-path='${path.replace(/\\(.)/g, '$1')}']`))
  }})
}
after(() => win.happyDOM.close())

const {default: PortableTextInput} = await import('../components/PortableTextInput.tsx')
const {ToastHost} = await import('../components/Toasts.tsx')
const {schemasQuery} = await import('./data.ts')
const {createRoot} = await import('react-dom/client')

const field = {name: 'body', type: 'richText', format: 'portableText', blocks: {of: [{name: 'image'}]}} as never
const block = (key: string, text: string) => ({_type: 'block', _key: key, style: 'normal', markDefs: [], children: [{_type: 'span', _key: `${key}s`, text, marks: []}]})
const words = [block('p0', 'Kettle on.'), block('p1', 'Cups out.')]
const table = {_type: 'table', _key: 't', headerRows: 1, rows: ['Tea', 'Green'].map((text, i) => ({_type: 'row', _key: `r${i}`, cells: [{_type: 'cell', _key: `c${i}`, value: [block(`b${i}`, text)]}]}))}
const pause = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)) })
async function until(check: () => void) {
  for (let i = 0; i < 200; i++) {
    try {
      return check()
    } catch {
      await pause(10)
    }
  }
  check()
}

async function setup(t: TestContext, start: PtBlock[] = words, caret = true) {
  sent.clear()
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  qc.setQueryData(schemasQuery.queryKey, [])
  const box = win.document.createElement('div')
  win.document.body.append(box)
  const root = createRoot(box as unknown as HTMLElement)
  t.after(async () => {
    await act(async () => root.unmount())
    qc.clear()
    box.remove()
  })
  let body = start
  let writes = 0
  const draw = () => act(async () => root.render(h(QueryClientProvider, {client: qc}, h(PortableTextInput, {
    id: 'body', field, value: body, onChange: (v: unknown) => (writes++, (body = v as PtBlock[])),
    openRef: () => ({href: '', selected: false, active: false}),
  }), h(ToastHost))))
  await draw()
  await until(() => assert.ok(box.querySelector('.pt-input[data-ready]')))
  const editable = box.querySelector<InstanceType<typeof win.HTMLElement>>('[contenteditable="true"]')!
  /** Selects from one paragraph to another, or puts the caret in one. The editor hears of a DOM selection at most once per 100 ms. */
  const select = async (from: string, to = from) => {
    await act(async () => {
      editable.focus()
      const at = (text: string) => [...editable.querySelectorAll('[data-pt-text]')].find((e) => e.textContent === text)!.firstChild!
      win.getSelection()!.setBaseAndExtent(at(from), 3, at(to), 3)
      win.document.dispatchEvent(new win.Event('selectionchange'))
    })
    await pause(150)
  }
  if (caret) await select('Kettle on.')
  const cards = () => [...box.querySelectorAll('.upload-progress')]
  return {
    select,
    /** Drags an image under the last paragraph. This DOM has no layout: a drop below its boxes is one after the block. */
    dragToEnd: async (ref: string) => {
      const dataTransfer = Object.assign(new win.DataTransfer(), {setDragImage() {}})
      const fire = (type: string, key: string) => act(async () => {
        const on = editable.querySelector(`[data-pt-path='[_key=="${key}"]']`)
        assert.ok(on, `${key} is drawn`)
        on.dispatchEvent(Object.assign(new win.Event(type, {bubbles: true, cancelable: true}), {dataTransfer, clientX: 0, clientY: 10, pageX: 0, pageY: 10}))
      })
      const key = body.find((b) => (b.asset as {_ref?: string} | undefined)?._ref === ref)!._key!
      await fire('dragstart', key)
      await fire('drop', body.at(-1)!._key!)
    },
    /** Pastes image files in one go; done when they are being sent. The first one's sending. */
    paste: async (...names: string[]) => {
      const paste = Object.assign(new win.Event('paste', {bubbles: true, cancelable: true}), {clipboardData: {files: names.map((name) => new File([name], name, {type: 'image/png'}))}})
      await act(async () => void editable.dispatchEvent(paste))
      for (const name of names) await until(() => assert.ok(sent.get(name), `${name} is sent`))
      return sent.get(names[0]!)!
    },
    /** Someone else takes a block out of the text. */
    remove: async (key: string) => {
      body = body.filter((b) => b._key !== key)
      await draw()
      await until(() => assert.equal(editable.querySelector(`[data-pt-path='[_key=="${key}"]']`), null))
    },
    undo: async () => {
      const apple = /Mac|iPhone|iPad/.test(win.navigator.userAgent)
      await act(async () => void editable.dispatchEvent(new win.KeyboardEvent('keydown', {key: 'z', code: 'KeyZ', ctrlKey: !apple, metaKey: apple, bubbles: true, cancelable: true})))
      await pause(50)
    },
    /** Each upload shown: its file and how far it is. */
    shown: () => cards().map((c) => `${c.querySelector('code')!.textContent} ${c.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')}`),
    cancel: async (name: string) => {
      const button = cards().find((c) => c.querySelector('code')!.textContent === name)?.querySelector('.upload-cancel')
      assert.ok(button, `${name} has Cancel`)
      await act(async () => void button.dispatchEvent(new win.MouseEvent('click', {bubbles: true})))
      await pause(50)
    },
    /** The text's blocks: a paragraph by its key, an image by its asset. */
    blocks: () => body.map((b) => (b._type === 'image' ? (b.asset as {_ref: string})._ref : b._key)),
    body: () => body,
    writes: () => writes,
  }
}
const LIMIT = {timeout: 20_000}

test('a pasted image shows its name and progress until it is in the text', LIMIT, async (t) => {
  const p = await setup(t)
  const sun = await p.paste('sun.png')
  assert.deepEqual(p.shown(), ['sun.png 0'])
  await act(async () => sun.reach(0.4))
  assert.deepEqual(p.shown(), ['sun.png 40'])
  await act(async () => sun.land('asset-sun'))
  await until(() => assert.deepEqual(p.blocks(), ['p0', 'asset-sun', 'p1']))
  assert.deepEqual(p.shown(), [])
})

test('Cancel stops the upload: no image, no word changed, nothing said to have failed', LIMIT, async (t) => {
  const p = await setup(t)
  const sun = await p.paste('sun.png')
  await p.cancel('sun.png')
  assert.ok(sun.aborted, 'the sending stops')
  assert.deepEqual(p.shown(), [])
  assert.deepEqual(p.body(), words)
  assert.equal(p.writes(), 0, 'nothing is written')
  assert.doesNotMatch(win.document.body.textContent, /Upload failed/)
})

test('an upload that fails says so, its progress goes and the text is as it was', LIMIT, async (t) => {
  const p = await setup(t)
  const sun = await p.paste('sun.png')
  assert.deepEqual(p.shown(), ['sun.png 0'])
  await act(async () => sun.fail())
  await until(() => assert.match(win.document.body.textContent, /Upload failed/))
  assert.deepEqual(p.shown(), [])
  assert.deepEqual(p.body(), words)
})

test('of two on their way, each has its own progress, and Cancel stops only its own', LIMIT, async (t) => {
  const p = await setup(t)
  const sun = await p.paste('sun.png')
  const moon = await p.paste('moon.png')
  await act(async () => (sun.reach(0.2), moon.reach(0.7)))
  assert.deepEqual(p.shown(), ['sun.png 20', 'moon.png 70'])
  await p.cancel('sun.png')
  assert.deepEqual([sun.aborted, moon.aborted], [true, false])
  assert.deepEqual(p.shown(), ['moon.png 70'])
  await act(async () => moon.land('asset-moon'))
  await until(() => assert.deepEqual(p.blocks(), ['p0', 'asset-moon', 'p1']))
})

for (const order of [['sun', 'moon', 'star'], ['star', 'sun', 'moon'], ['moon', 'star', 'sun']])
  test(`images pasted one after the other stand in that order when they are up as ${order.join(', ')}`, LIMIT, async (t) => {
    const p = await setup(t)
    for (const name of ['sun', 'moon', 'star']) await p.paste(`${name}.png`)
    for (const name of order) {
      await act(async () => sent.get(`${name}.png`)!.land(`asset-${name}`))
      await pause(20)
    }
    await until(() => assert.deepEqual(p.blocks(), ['p0', 'asset-sun', 'asset-moon', 'asset-star', 'p1']))
  })

test('an image moved while the next ones go up does not take them along', LIMIT, async (t) => {
  const p = await setup(t)
  const [sun, moon, star] = [await p.paste('sun.png'), await p.paste('moon.png'), await p.paste('star.png')]
  await act(async () => sun.land('asset-sun'))
  await until(() => assert.deepEqual(p.blocks(), ['p0', 'asset-sun', 'p1']))
  await p.dragToEnd('asset-sun')
  await until(() => assert.deepEqual(p.blocks(), ['p0', 'p1', 'asset-sun']))
  await act(async () => moon.land('asset-moon'))
  await until(() => assert.equal(p.blocks().length, 4))
  await act(async () => star.land('asset-star'))
  await until(() => assert.deepEqual(p.blocks(), ['p0', 'asset-moon', 'asset-star', 'p1', 'asset-sun']))
})

for (const elsewhere of [false, true])
  test(`an image pasted once the one before it is in goes right after the caret's paragraph${elsewhere ? ', also while one goes up elsewhere' : ''}`, LIMIT, async (t) => {
    const p = await setup(t)
    if (elsewhere) {
      await p.select('Cups out.')
      await p.paste('slow.png')
      await p.select('Kettle on.')
    }
    const sun = await p.paste('sun.png')
    await act(async () => sun.land('asset-sun'))
    await until(() => assert.deepEqual(p.blocks(), ['p0', 'asset-sun', 'p1']))
    const moon = await p.paste('moon.png')
    await act(async () => moon.land('asset-moon'))
    await until(() => assert.deepEqual(p.blocks(), ['p0', 'asset-moon', 'asset-sun', 'p1']))
  })

test('over paragraphs selected backwards, images go after the last of them, in order', LIMIT, async (t) => {
  const p = await setup(t)
  await p.select('Cups out.', 'Kettle on.')
  const [sun, moon] = [await p.paste('sun.png'), await p.paste('moon.png')]
  await p.select('Kettle on.')
  const star = await p.paste('star.png')
  await act(async () => sun.land('asset-sun'))
  await until(() => assert.deepEqual(p.blocks(), ['p0', 'p1', 'asset-sun']))
  await act(async () => star.land('asset-star'))
  await until(() => assert.deepEqual(p.blocks(), ['p0', 'asset-star', 'p1', 'asset-sun']))
  await act(async () => moon.land('asset-moon'))
  await until(() => assert.deepEqual(p.blocks(), ['p0', 'asset-star', 'p1', 'asset-sun', 'asset-moon']))
})

test("an image pasted in a table's cell goes after the table, which is as it was; one undo takes it out", LIMIT, async (t) => {
  const start = [words[0]!, table, words[1]!]
  const p = await setup(t, start)
  await p.select('Green')
  const sun = await p.paste('sun.png')
  assert.deepEqual(p.shown(), ['sun.png 0'])
  await act(async () => sun.land('asset-sun'))
  await until(() => assert.deepEqual(p.blocks(), ['p0', 't', 'asset-sun', 'p1']))
  assert.deepEqual(p.body()[1], table)
  await p.undo()
  await until(() => assert.deepEqual(p.body(), start))
})

test("Cancel for an image pasted in a table's cell puts nothing in", LIMIT, async (t) => {
  const start = [words[0]!, table]
  const p = await setup(t, start)
  await p.select('Green')
  const sun = await p.paste('sun.png')
  await p.cancel('sun.png')
  assert.ok(sun.aborted, 'the sending stops')
  assert.deepEqual(p.body(), start)
  assert.equal(p.writes(), 0, 'nothing is written')
})

test('images pasted in two cells of one table stand after it in the order they were pasted, the table last in the text', LIMIT, async (t) => {
  const p = await setup(t, [words[0]!, table])
  await p.select('Tea')
  const sun = await p.paste('sun.png')
  await p.select('Green')
  const moon = await p.paste('moon.png')
  await act(async () => moon.land('asset-moon'))
  await until(() => assert.deepEqual(p.blocks(), ['p0', 't', 'asset-moon']))
  await act(async () => sun.land('asset-sun'))
  await until(() => assert.deepEqual(p.blocks(), ['p0', 't', 'asset-sun', 'asset-moon']))
})

test('images pasted together go after the paragraph, in order', LIMIT, async (t) => {
  const p = await setup(t)
  await p.paste('sun.png', 'moon.png')
  await act(async () => sent.get('moon.png')!.land('asset-moon'))
  await act(async () => sent.get('sun.png')!.land('asset-sun'))
  await until(() => assert.deepEqual(p.blocks(), ['p0', 'asset-sun', 'asset-moon', 'p1']))
})

test('the paragraph an image was pasted at gone while it uploads, a table last in the text: the image goes last', LIMIT, async (t) => {
  const p = await setup(t, [...words, table])
  const sun = await p.paste('sun.png')
  await p.remove('p0')
  await act(async () => sun.land('asset-sun'))
  await until(() => assert.deepEqual(p.blocks(), ['p1', 't', 'asset-sun']))
})

for (const [at, key, text, rest] of [['table', 't', 'Green', ['p0', 'p1']], ['paragraph', 'p0', 'Kettle on.', ['t', 'p1']]] as const) {
  test(`images pasted together, their ${at} gone before they are up, the second up first: they go last, in order`, LIMIT, async (t) => {
    const p = await setup(t, [words[0]!, table, words[1]!])
    await p.select(text)
    const sun = await p.paste('sun.png', 'moon.png')
    await p.remove(key)
    await act(async () => sent.get('moon.png')!.land('asset-moon'))
    await until(() => assert.deepEqual(p.blocks(), [...rest, 'asset-moon']))
    await act(async () => sun.land('asset-sun'))
    await until(() => assert.deepEqual(p.blocks(), [...rest, 'asset-sun', 'asset-moon']))
  })
}

test('images pasted together, the paragraph gone once the second is in: the others go beside it, in order', LIMIT, async (t) => {
  const p = await setup(t)
  const sun = await p.paste('sun.png', 'moon.png', 'star.png')
  await act(async () => sent.get('moon.png')!.land('asset-moon'))
  await until(() => assert.deepEqual(p.blocks(), ['p0', 'asset-moon', 'p1']))
  await p.remove('p0')
  await act(async () => sun.land('asset-sun'))
  await until(() => assert.deepEqual(p.blocks(), ['asset-sun', 'asset-moon', 'p1']))
  await act(async () => sent.get('star.png')!.land('asset-star'))
  await until(() => assert.deepEqual(p.blocks(), ['asset-sun', 'asset-moon', 'asset-star', 'p1']))
})

test('images pasted together before the text has a caret, the second up first: they go last, in order', LIMIT, async (t) => {
  const p = await setup(t, words, false)
  const sun = await p.paste('sun.png', 'moon.png')
  await act(async () => sent.get('moon.png')!.land('asset-moon'))
  await until(() => assert.deepEqual(p.blocks(), ['p0', 'p1', 'asset-moon']))
  await act(async () => sun.land('asset-sun'))
  await until(() => assert.deepEqual(p.blocks(), ['p0', 'p1', 'asset-sun', 'asset-moon']))
})

test('images pasted together before the text has a caret stay together, wherever the caret is as each is up', LIMIT, async (t) => {
  const p = await setup(t, words, false)
  const sun = await p.paste('sun.png', 'moon.png')
  await p.select('Kettle on.')
  await act(async () => sent.get('moon.png')!.land('asset-moon'))
  await until(() => assert.deepEqual(p.blocks(), ['p0', 'asset-moon', 'p1']))
  await p.select('Cups out.')
  await act(async () => sun.land('asset-sun'))
  await until(() => assert.deepEqual(p.blocks(), ['p0', 'asset-sun', 'asset-moon', 'p1']))
})
