import assert from 'node:assert/strict'
import {register, registerHooks} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import type {Doc, Schema} from './data.ts'

register('./tsx.hooks.mjs', import.meta.url)
// Count entries into the real validator, including any walk that only gathers reference IDs.
const validator = new URL('./validation.ts', import.meta.url).href
const countedValidator = `data:text/javascript,${encodeURIComponent(`
  import {validate as original} from ${JSON.stringify(validator)}
  export * from ${JSON.stringify(validator)}
  export const walks = []
  export function validate(doc, ...args) {
    walks.push(doc)
    return original(doc, ...args)
  }
`)}`
// Hold only the new document's creation. The parent still uses the real edit queue.
const heldCreation = `data:text/javascript,${encodeURIComponent(`
  export const requests = []
  export function createDoc(qc, type, id) {
    qc.setQueryData(['doc', id], {_id: 'drafts.' + id, _publishedId: id, _type: type, _draft: true, _hasPublished: false, _rev: '', _updatedAt: ''})
    return new Promise(finish => requests.push({id, finish}))
  }
`)}`
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('/components/RefInput.tsx')) {
      if (specifier === '../lib/edits') return {url: heldCreation, shortCircuit: true}
      // This mount has no second pane to focus.
      if (specifier === '../lib/focus') return {url: 'data:text/javascript,export function focusFirstField() {}', shortCircuit: true}
    }
    const resolved = next(specifier, context)
    if (resolved.url === validator && context.parentURL !== countedValidator) return {url: countedValidator, shortCircuit: true}
    return resolved
  },
})
const {walks} = await import(countedValidator) as {walks: Doc[]}
const {requests} = await import(heldCreation) as {requests: {id: string; finish: () => void}[]}

const href = '/structure/article;article-1'
const win = new Window({url: `http://localhost${href}`})
const globals = globalThis as Record<string, unknown>
for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globals)) globals[name] = (win as unknown as Record<string, unknown>)[name]
}
const offline = async () => { throw new Error('no network in this test') }
class Quiet extends EventTarget { close() {} }
Object.assign(globals, {window: win, document: win.document, CSS: win.CSS, EventSource: Quiet, fetch: offline, BroadcastChannel: undefined, IS_REACT_ACT_ENVIRONMENT: true})
Object.assign(win, {EventSource: Quiet, fetch: offline})
Object.defineProperty(globalThis.navigator, 'onLine', {configurable: true, value: false})
const interval = globalThis.setInterval
// The page-wide clock keeps ticking after the last pane unmounts.
globalThis.setInterval = ((...args: Parameters<typeof interval>) => interval(...args).unref()) as typeof interval
after(() => win.happyDOM.close())

const {DocumentPane} = await import('../components/DocumentPane.tsx')
const {docQuery, schemasQuery} = await import('./data.ts')
const {forgetEdits} = await import('./edits.ts')
const {meQuery} = await import('./session.ts')
const {createRoot} = await import('react-dom/client')

const schema: Schema = {name: 'article', title: 'Article', fields: [
  {name: 'title', title: 'Title', type: 'string'},
  {name: 'details', title: 'Details', type: 'composite', fields: [
    {name: 'editor', title: 'Editor', type: 'reference', to: [{type: 'person'}]},
  ]},
]}
const article: Doc = {
  _id: 'drafts.article-1', _publishedId: 'article-1', _type: schema.name, _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '',
  title: 'Article', details: {editor: {_type: 'reference', _ref: 'person-1'}},
}
const person: Doc = {_id: 'person-1', _publishedId: 'person-1', _type: 'person', _rev: 'r1', _draft: false, _hasPublished: true, _updatedAt: '', title: 'Editor'}
const targetKey = docQuery(person._type, person._publishedId).queryKey

const card = {_key: 'c', _type: 'card'}
const withCards: Schema = {...schema, fields: [...schema.fields,
  {name: 'cards', title: 'Cards', type: 'arrayOf', of: {name: 'card', type: 'composite', fields: [
    {name: 'editor', title: 'Editor', type: 'reference', to: [{type: 'person'}]},
  ]}},
]}

async function mount(t: TestContext, withCard = false) {
  // Run cache notifications without waiting on the pane's unrelated timers or save retries.
  t.mock.timers.enable({apis: ['setTimeout']})
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  const articleKey = docQuery(schema.name, article._publishedId).queryKey
  qc.setQueryData(articleKey, withCard ? {...article, cards: [card]} : article)
  qc.setQueryData(targetKey, person)
  qc.setQueryData(schemasQuery.queryKey, [withCard ? withCards : schema])
  qc.setQueryData(meQuery.queryKey, {canWrite: true, canPublish: true, signIn: 'shared'} as never)
  qc.setQueryData(['schedule', article._publishedId], {supported: false, schedule: null})
  const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc, scope: {current: null}}, history: createMemoryHistory({initialEntries: [href]})})
  if (withCard) router.navigate = async () => {}
  await router.load()
  const box = win.document.createElement('div')
  win.document.body.append(box)
  const root = createRoot(box as unknown as Element)
  t.after(async () => {
    await act(async () => root.unmount())
    box.remove()
    forgetEdits()
    qc.clear()
  })
  const panes = [{kind: 'doc' as const, type: schema.name, id: article._publishedId}]
  await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never,
    h(DocumentPane, {panes, index: 0, closeHref: '/structure/article', header: 'Article', closeIcon: null}),
  ))))
  return {box, qc, articleKey}
}

test('the nested reference field reports an unpublished target when its cache entry changes', async (t) => {
  const {box, qc} = await mount(t)
  const field = box.querySelector('[id="details.editor"]')?.closest('.field')
  assert.ok(field, 'the nested reference field is rendered')
  assert.equal(field.querySelector('.error-icon'), null, 'a published target is valid')
  const unpublished: Doc = {...person, _id: 'drafts.person-1', _draft: true, _hasPublished: false}
  await act(async () => {
    qc.setQueryData(targetKey, unpublished)
    t.mock.timers.tick(0)
  })
  assert.equal(field.querySelector('.error-icon')?.getAttribute('aria-label'), 'Validation error: Referenced document must be published')
})

test('each input edit runs one validation walk', async (t) => {
  const {box, qc, articleKey} = await mount(t)
  const input = box.querySelector<InstanceType<typeof win.HTMLInputElement>>('input#title')
  assert.ok(input, 'the title field can be edited')
  for (const value of ['Article!', 'Article!?']) {
    walks.length = 0
    await act(async () => {
      Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new win.Event('input', {bubbles: true}))
      t.mock.timers.tick(0)
    })
    assert.equal(qc.getQueryData(articleKey)?.title, value, 'the keystroke reached the document')
    assert.equal(walks.length, 1, `validation walks for ${value}`)
  }
})

const editorPath = 'cards[_key=="c"].editor'
async function startEditor(t: TestContext) {
  const {box, qc, articleKey} = await mount(t, true)
  const cards = () => qc.getQueryData(articleKey)?.cards
  const click = async (selector: string) => {
    const button = box.querySelector(selector)
    assert.ok(button, selector)
    await act(async () => { button.dispatchEvent(new win.MouseEvent('click', {bubbles: true})) })
  }
  const open = () => click('button.array-item-preview')
  const editor = () => win.document.getElementById(editorPath)
  await open()
  assert.equal(editor()?.tagName, 'INPUT')
  await click('.item-dialog .ref-search .btn-create')
  const request = requests.shift()
  assert.ok(request, 'Create started a document')
  assert.ok(editor()?.querySelector('a')?.getAttribute('href')?.includes(request.id), 'the preview appears before creation finishes')
  assert.deepEqual(cards(), [card], 'the field has never been set')
  const finish = async () => {
    await act(async () => { request.finish() })
    await act(async () => { t.mock.timers.tick(0) })
  }
  const replaceCards = (next: unknown[]) => act(async () => {
    qc.setQueryData(articleKey, {...article, _rev: 'r2', cards: next} as never)
    t.mock.timers.tick(0)
  })
  return {cards, click, open, editor, id: request.id, finish, replaceCards}
}

test('Create fills a missing editor field and the card still links to the new draft when reopened', async (t) => {
  const p = await startEditor(t)
  await p.finish()
  assert.deepEqual(p.cards(), [{...card, editor: {_type: 'reference', _ref: p.id, _weak: true, _strengthenOnPublish: {type: 'person'}}}])
  await p.click('.item-dialog button[aria-label="Close dialog"]')
  assert.equal(p.editor(), null)
  await p.open()
  assert.ok(p.editor()?.querySelector('a')?.getAttribute('href')?.includes(p.id))
})

test('Create leaves a removed card gone even when another card takes its place', async (t) => {
  const p = await startEditor(t)
  const other = {...card, _key: 'other'}
  await p.replaceCards([other])
  await p.finish()
  assert.deepEqual(p.cards(), [other])
})

test('Create keeps an editor chosen on the card while the new document was being created', async (t) => {
  const p = await startEditor(t)
  const changed = {...card, editor: {_type: 'reference', _ref: person._publishedId}}
  await p.replaceCards([changed])
  await p.finish()
  assert.deepEqual(p.cards(), [changed])
})

test('Create follows the card by key after the dialog closes and another card is inserted', async (t) => {
  const p = await startEditor(t)
  await p.click('.item-dialog button[aria-label="Close dialog"]')
  const other = {...card, _key: 'other'}
  await p.replaceCards([other, card])
  await p.finish()
  assert.deepEqual(p.cards(), [other, {...card, editor: {_type: 'reference', _ref: p.id, _weak: true, _strengthenOnPublish: {type: 'person'}}}])
})
