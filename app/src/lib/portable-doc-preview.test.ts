import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {PortableDoc, type Block} from '@portable-doc/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import type {Field} from './data.ts'

register('./tsx.hooks.mjs', import.meta.url)
globalThis.fetch = async () => {
  throw new Error('no network in this test')
}
Object.defineProperty(globalThis, 'BroadcastChannel', {configurable: true, value: undefined})
const interval = globalThis.setInterval
globalThis.setInterval = ((...args: Parameters<typeof interval>) => interval(...args).unref()) as typeof interval

const {DocumentPane} = await import('../components/DocumentPane.tsx')
const {ToastHost} = await import('../components/Toasts.tsx')
const {InPresentationContext} = await import('../components/PaneLink.tsx')
const {anyDocQuery, docQuery, publishedQuery, schemasQuery} = await import('./data.ts')
const {revisionQuery} = await import('./history.ts')
const {meQuery} = await import('./session.ts')
const {meOf} = await import('./me-of.ts')

const win = new Window({url: 'http://localhost/'})
const globals = globalThis as Record<string, unknown>
const windowValues = win as unknown as Record<string, unknown>
for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globals)) globals[name] = windowValues[name]
}
for (const name of ['window', 'document', 'location', 'getSelection', 'requestAnimationFrame', 'cancelAnimationFrame']) {
  Object.defineProperty(globalThis, name, {configurable: true, writable: true, value: name === 'window' ? win : windowValues[name]})
}
globals.IS_REACT_ACT_ENVIRONMENT = true
class QuietEventSource extends EventTarget {
  close() {}
}
Object.defineProperty(win, 'EventSource', {value: QuietEventSource})
globals.EventSource = QuietEventSource
after(() => win.happyDOM.close())

const {createRoot} = await import('react-dom/client')
const text = (value: string) => ({type: 'text', value})
const fixture: Block[] = [
  {id: 'heading', type: 'heading', level: 2, text: 'Preview heading'},
  {id: 'list', type: 'list', ordered: true, items: [[text('First item')], [text('Second item')]]},
  {id: 'code', type: 'code', value: 'echo preview'},
  {id: 'table', type: 'table', head: ['Column'], rows: [['Cell']]},
  {id: 'image', type: 'image', src: '/image.png', alt: 'Preview image'},
  {id: 'callout', type: 'callout', tone: 'warning', title: 'Warning', text: 'Preview callout'},
]
const schema = {name: 'post', title: 'Post', fields: [
  {name: 'body', type: 'richText', title: 'Body', editor: 'blocks', blocks: {
    of: ['image', {name: 'callout', title: 'Callout', fields: [{name: 'text', type: 'text'}]}],
  }},
]}
const stamp = '2026-01-01T00:00:00Z'
const id = 'preview'
const body = (version: string) => ({blocks: [
  ...fixture.map((block) => block.type === 'image' ? {...block, src: undefined, url: '/image.png'} : block),
  {id: 'subheading', type: 'heading', level: 5, text: 'Editor subheading'},
  {id: 'version', type: 'paragraph', content: [
    text(version + ' '),
    {type: 'wikilink', target: 'related', docId: 'related', children: [text('Related page')]},
  ]},
]})

type Options = {search?: string; rev?: string; presentation?: boolean; path?: string; fields?: Field[]; values?: Record<string, unknown>}
async function mount(t: TestContext, {search = '', rev, presentation = false, path: fieldPath, fields = [], values = {}}: Options = {}) {
  const client = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  const published = {_id: id, _publishedId: id, _type: 'post', _rev: 'published', _draft: false, _createdAt: stamp, _updatedAt: stamp, ...values, body: body('Published body')}
  client.setQueryData(schemasQuery.queryKey, [{...schema, fields: [...fields, ...schema.fields]}])
  client.setQueryData(publishedQuery('post', id).queryKey, published)
  client.setQueryData(docQuery('post', id).queryKey, () => ({...published, _id: `drafts.${id}`, _rev: 'draft', _draft: true, _hasPublished: true, body: body('Draft body')}))
  client.setQueryData(revisionQuery('older').queryKey, () => ({id: 'older', timestamp: stamp, action: 'update', content: {body: body('Revision body')}}))
  client.setQueryData(anyDocQuery('related').queryKey, () => ({...published, _id: 'related', _publishedId: 'related'}))
  client.setQueryData(meQuery.queryKey, meOf({mode: 'shared', cloud: false, editor: null, self: undefined, name: null, presenceName: null, editorKey: null}))

  const path = presentation ? '/presentation' : `/structure/post;${id}`
  const router = createRouter({
    routeTree: createRootRoute({}),
    context: {queryClient: client, scope: {current: null}},
    history: createMemoryHistory({initialEntries: [path + search]}),
  })
  await router.load()
  const pane = h(DocumentPane, {
    panes: [{kind: 'doc', type: 'post', id, rev, path: fieldPath}],
    index: 0,
    split: false,
    closeHref: '/structure/post',
    header: h('span', null, 'Post'),
    closeIcon: null,
  })
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  t.after(async () => {
    await act(async () => root.unmount())
    client.clear()
    el.remove()
  })
  await act(async () => root.render(h(QueryClientProvider, {client},
    h(RouterContextProvider, {router} as never, h(InPresentationContext.Provider, {value: presentation}, pane)),
  )))
  return {el, router}
}

function checkPreview(container: ParentNode, version: string, readOnly: boolean) {
  const field = container.querySelector('.body-static')
  assert.ok(field)
  assert.equal(field.hasAttribute('aria-readonly'), readOnly)
  assert.equal(!!field.querySelector('.body-toolbar'), !readOnly)
  assert.equal(field.querySelector('[data-bp-id="heading"]')?.textContent, 'Preview heading')
  assert.equal(field.querySelector('h5[data-bp-id="subheading"]')?.textContent, 'Editor subheading')
  assert.equal(field.querySelector('[data-bp-id="image"] .pd-image-name')?.textContent, 'image.png')
  assert.match(field.querySelector('[data-bp-id="version"]')?.textContent ?? '', new RegExp(version))
  assert.equal(field.querySelector('[data-wikilink][data-doc-id="related"]')?.getAttribute('role'), readOnly ? 'link' : null)
  const preview = field.querySelector('.bp-paper-surface')
  assert.ok(preview, 'the document form mounts the published renderer')
  assert.equal(preview.querySelector('ol > li > span')?.textContent, 'First item')
  assert.equal(preview.querySelector('.bp-codeblock')?.textContent, 'echo preview')
  assert.equal(preview.querySelector('.bp-table td')?.textContent, 'Cell')
  const image = preview.querySelector('img[data-bp-lightboxable]')
  assert.equal(image?.getAttribute('alt'), 'Preview image')
  assert.equal(image?.getAttribute('src'), '/image.png')
  assert.equal(preview.querySelector('.bp-callout--warning > span')?.textContent, 'Preview callout')
  return field
}

test('the published PortableDoc component renders the mixed-block fixture', () => {
  const el = document.createElement('div')
  el.innerHTML = renderToStaticMarkup(h(PortableDoc, {value: fixture}))
  assert.equal(el.querySelector('h2')?.textContent, 'Preview heading')
  assert.deepEqual([...el.querySelectorAll('ol li')].map((li) => li.textContent), ['First item', 'Second item'])
  assert.equal(el.querySelector('pre.bp-codeblock')?.textContent, 'echo preview')
  assert.equal(el.querySelector('table.bp-table th')?.textContent, 'Column')
  assert.equal(el.querySelector('table.bp-table td')?.textContent, 'Cell')
  assert.equal(el.querySelector('img')?.getAttribute('src'), '/image.png')
  assert.equal(el.querySelector('.bp-callout--warning strong')?.textContent, 'Warning')
  assert.equal(el.querySelector('.bp-callout--warning span')?.textContent, 'Preview callout')
})

for (const [screen, options, version, readOnly] of [
  ['Classic draft', {}, 'Draft body', false],
  ['Presentation pane', {presentation: true}, 'Draft body', false],
  ['Published', {search: '?perspective=published'}, 'Published body', true],
  ['Revision', {rev: 'older'}, 'Revision body', true],
] as const) {
  test(`${screen} renders its body through the published renderer`, async (t) => {
    const {el} = await mount(t, options)
    checkPreview(el, version, readOnly)
  })
}

test('a read-only wikilink follows the referenced document on click and Enter', async (t) => {
  const {el, router} = await mount(t, {search: '?perspective=published'})
  const navigate = t.mock.method(router, 'navigate', async () => {})
  const link = el.querySelector('.body-static [data-doc-id="related"]')
  assert.ok(link)
  assert.equal(link.getAttribute('tabindex'), '0')
  await act(async () => {
    const event = new win.KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true})
    assert.equal(link.dispatchEvent(event as unknown as Event), false)
  })
  await act(async () => {
    link.dispatchEvent(new win.MouseEvent('click', {bubbles: true}) as unknown as Event)
  })
  assert.equal(navigate.mock.callCount(), 2)
  for (const call of navigate.mock.calls)
    assert.match(call.arguments[0]?.href ?? '', /;related,type=post\?perspective=published$/)
})

const comparing = `?${new URLSearchParams({
  'structure[diffView]': 'version',
  'structure[previousDocument]': `post,${id}`,
  'structure[nextDocument]': `post,drafts.${id}`,
})}`

test('Compare versions renders the published and draft bodies side by side', async (t) => {
  await mount(t, {search: comparing})
  const compare = document.querySelector('[data-testid="compare-versions"]')
  assert.ok(compare)
  for (const [side, version, readOnly] of [['published', 'Published body', true], ['draft', 'Draft body', false]] as const) {
    const column = compare.querySelector(`[data-side="${side}"]`)
    assert.ok(column)
    checkPreview(column, version, readOnly)
  }
})

for (const [name, field, value, press] of [
  ["an image field's Select", {name: 'picture', type: 'image', title: 'Picture'}, undefined, 'select'],
  ["a file field's Select", {name: 'attachment', type: 'file', title: 'Attachment'}, undefined, 'select'],
  ["an image's hotspot and crop", {name: 'picture', type: 'image', title: 'Picture', options: {hotspot: true}}, {_type: 'image', asset: {_ref: 'asset-one'}}, 'edit'],
] as const) {
  test(`in Compare versions, ${name} opens over the comparison, and Escape goes back to it`, async (t) => {
    await mount(t, {search: comparing, fields: [field], values: {[field.name]: value}})
    const compare = document.querySelector('[data-testid="compare-versions"]')
    const button = compare?.querySelector<HTMLButtonElement>(`[data-side="draft"] [id="${field.name}"] [data-act="${press}"]`)
    assert.ok(button)
    button.focus()
    await act(async () => button.click())
    const opened = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].filter((el) => el !== compare)
    assert.equal(opened().length, 1, 'the dialog opened')
    // In the comparison's own layer, which lies over the rest of the studio.
    assert.ok(opened()[0]!.closest('.compare-backdrop'), 'over the comparison, not behind it')
    assert.ok(opened()[0]!.contains(document.activeElement), 'the focus is in it')
    await act(async () => void document.activeElement!.dispatchEvent(new win.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}) as unknown as Event))
    assert.equal(opened().length, 0, 'Escape closed it')
    assert.ok(document.querySelector('[data-testid="compare-versions"]'), 'the comparison is still open')
    assert.ok(document.activeElement === button, 'the focus is back on its button')
  })
}

/** A key as a browser takes it: unless something handled it, Tab goes on in page order and Enter presses the button. */
async function press(key: string, shiftKey = false) {
  const from = document.activeElement as HTMLElement
  await act(async () => {
    if (!from.dispatchEvent(new win.KeyboardEvent('keydown', {key, shiftKey, bubbles: true, cancelable: true}) as unknown as Event)) return
    if (key === 'Enter') from.click()
    if (key !== 'Tab') return
    const stops = [...document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]')].filter((el) => el.tabIndex >= 0 && !el.matches(':disabled'))
    stops[(stops.indexOf(from) + (shiftKey ? -1 : 1) + stops.length) % stops.length]!.focus()
  })
}
/** Compare versions with a comment begun on the draft's title. */
async function commenting(t: TestContext, words = 'Half a thought') {
  await mount(t, {search: comparing, fields: [{name: 'title', type: 'string', title: 'Title'}]})
  const add = document.querySelector<HTMLElement>('[data-side="draft"] .field-comments .comment-add')
  assert.ok(add)
  add.focus()
  await act(async () => add.click())
  const box = () => document.querySelector<HTMLTextAreaElement>('.comment-popover textarea')
  assert.ok(document.activeElement === box(), 'the focus is in the comment')
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box()), 'value')!.set!.call(box(), words)
    box()!.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
  })
  return {add, box}
}
// The comparison lies over the whole studio: what is not in its layer is out of sight.
const inSight = (el: Element | null | undefined) => !!el?.closest('.compare-backdrop')

test('in Compare versions, a comment and its "Discard comment?" are over the comparison, and no key throws words away unseen', async (t) => {
  const {add, box} = await commenting(t)
  const question = () => document.querySelector<HTMLElement>('[role="dialog"].confirm-dialog')
  const focused = () => (document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent)
  await press('Escape')
  assert.ok(question(), 'Escape asks')
  assert.ok(inSight(question()), 'the question is over the comparison, not behind it')
  assert.ok(inSight(box()), 'and so is the comment')
  // Both are drawn in the same layer, so the later one is on top.
  assert.ok(box()!.compareDocumentPosition(question()!) & 4, 'the question is over the comment')
  assert.equal(focused(), 'Close dialog')
  await press('Tab')
  assert.equal(focused(), 'Cancel')
  await press('Tab', true)
  assert.equal(focused(), 'Close dialog')
  await press('Enter')
  assert.ok(!question(), 'the question is put away')
  assert.equal(box()?.value, 'Half a thought', 'the words are kept')
  assert.ok(document.activeElement === box(), 'the focus is back in the comment')

  await press('Escape')
  await press('Tab', true)
  assert.equal(focused(), 'Discard')
  assert.ok(inSight(document.activeElement), 'Discard is in sight before it can be pressed')
  await press('Enter')
  await act(async () => void (await new Promise((done) => setTimeout(done, 50))))
  assert.ok(!question() && !box(), 'Discard closed both')
  assert.ok(document.querySelector('[data-testid="compare-versions"]'), 'the comparison is still open')
  assert.ok(document.activeElement === add, 'the focus is back on the comment button')
})

test('in Compare versions, Tab from a comment never reaches what the comparison covers', async (t) => {
  const {box} = await commenting(t)
  for (const back of [false, true]) {
    box()!.focus()
    for (let i = 0; i < 4; i++) {
      await press('Tab', back)
      assert.ok(inSight(document.activeElement), `${back ? 'Shift+Tab' : 'Tab'} ${i + 1} went to something out of sight`)
    }
  }
})

test("in Compare versions, Escape on a comment's buttons asks as in its text, and Enter after it sends nothing", async (t) => {
  const {box} = await commenting(t)
  const question = () => document.querySelector<HTMLElement>('[role="dialog"].confirm-dialog')
  const mentions = () => document.querySelector('.comment-popover .mention-menu')
  const focused = () => document.activeElement?.getAttribute('aria-label')
  const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 50))))
  // There is no server here, so a comment that is sent fails, and Studio says so.
  const toasts = document.createElement('div')
  document.body.appendChild(toasts)
  const root = createRoot(toasts)
  t.after(async () => {
    await act(async () => root.unmount())
    toasts.remove()
  })
  await act(async () => root.render(h(ToastHost)))
  const sent = () => /Failed to send/.test(toasts.textContent ?? '')

  await press('Tab', true)
  assert.equal(focused(), 'Send comment')
  await press('Escape')
  const asked = !!question()
  await press('Enter')
  await settle()
  assert.ok(!sent(), 'nothing is sent')
  assert.ok(asked, 'Escape on Send asks')
  assert.ok(!question(), 'Enter puts the question away')
  assert.equal(box()?.value, 'Half a thought', 'the words are kept')
  assert.ok(document.activeElement === box(), 'the focus is back in the comment, not on Send')

  await press('Tab')
  assert.equal(focused(), 'Mention user')
  await press('Escape')
  assert.ok(question(), 'Escape on @ asks too')
  await press('Escape')
  assert.ok(!question() && document.activeElement === box())

  // The @ button opens the list of users, and the focus is on the button until the next frame.
  await press('Tab')
  const frames = t.mock.method(globalThis, 'requestAnimationFrame', () => 0)
  await press('Enter')
  assert.ok(mentions(), 'the list is open')
  assert.equal(focused(), 'Mention user')
  await press('Escape')
  assert.ok(!mentions(), 'the first Escape closes the list')
  assert.ok(!question(), 'and only the list')
  await press('Escape')
  assert.ok(question(), 'the next one asks')
  frames.mock.restore()
  await press('Escape')

  // Sending still works, and is seen here: without this, "nothing is sent" could not fail.
  await press('Tab', true)
  await press('Enter')
  await settle()
  assert.ok(sent(), 'Enter on Send sends it')
})

test('in Compare versions, Escape on the @ button of an empty comment closes it without asking', async (t) => {
  const {add, box} = await commenting(t, '')
  await press('Tab')
  assert.equal(document.activeElement?.getAttribute('aria-label'), 'Mention user')
  await press('Escape')
  await act(async () => void (await new Promise((done) => setTimeout(done, 50))))
  assert.ok(!document.querySelector('.confirm-dialog') && !box(), 'closed at once')
  assert.ok(document.querySelector('[data-testid="compare-versions"]'), 'the comparison is still open')
  assert.ok(document.activeElement === add, 'the focus is back on the comment button')
})

test('an item already open in the form is not opened again on both sides of Compare versions', async (t) => {
  const links = {name: 'links', type: 'arrayOf', title: 'Links', of: {name: 'link', type: 'composite', fields: [{name: 'label', type: 'string', title: 'Label'}]}}
  await mount(t, {search: comparing, path: 'links[_key=="one"]', fields: [links], values: {links: [{_key: 'one', label: 'First'}]}})
  assert.equal(document.querySelectorAll('.doc-main .item-dialog').length, 1, 'open in the form')
  assert.ok(document.querySelector('[data-side="draft"] [id="links"] .array-row'), 'the comparison shows the list')
  assert.equal(document.querySelectorAll('.compare-backdrop .item-dialog').length, 0)
})
