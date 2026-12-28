// Drive the real composer. The fake server can publish a comment and lose the answer.
import assert from 'node:assert/strict'
import {register, registerHooks} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'

register('./tsx.hooks.mjs', import.meta.url)
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '../lib/comments' && context.parentURL?.endsWith('/components/Comments.tsx')) {
      const source = `export * from '${new URL('./comments.ts', import.meta.url)}'
        export const postComment = ({data}) => globalThis.post(data)
        export const commentsQuery = id => ({queryKey: ['comments', id], queryFn: () => globalThis.read(id, false)})
        export const taskCommentsQuery = id => ({queryKey: ['comments', 'task', id], queryFn: () => globalThis.read(id, true)})`
      return {url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true}
    }
    return next(specifier, context)
  },
})
const win = new Window({url: 'http://localhost/'})
after(() => win.happyDOM.close())
const g = globalThis as Record<string, unknown>
for (const k of Object.getOwnPropertyNames(win)) {
  if (!(k in g)) g[k] = (win as unknown as Record<string, unknown>)[k]
}
Object.assign(g, {
  window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true, BroadcastChannel: undefined,
  fetch: async () => { throw new Error('no network in this test') },
})
const {CommentsContext, FieldComments, ThreadCard} = await import('../components/Comments.tsx')
const {ToastHost} = await import('../components/Toasts.tsx')
const {createRoot} = await import('react-dom/client')

const first = 'Meet at six'
const correction = 'Meet at seven'
async function mount(t: TestContext, kind: 'reply' | 'task' | 'field' = 'reply') {
  const qc = new QueryClient({defaultOptions: {queries: {enabled: false, gcTime: Infinity}}})
  const saved: {_id: string; documentId: string; parentCommentId?: string; message: string}[] = []
  const fault = {lose: true, edit: false, lookup: false, refuse: false}
  const posted: string[] = []
  g.read = async (id: string, task: boolean) => {
    if (fault.lookup) throw new Error('Offline')
    assert.equal(task, kind === 'task')
    return saved.filter((c) => c.documentId === id).map((c) => fault.edit ? {...c, message: correction} : c)
  }
  g.post = async ({id, ...data}: {id: string; documentId: string; message: string; parentCommentId?: string}) => {
    if (fault.refuse) throw new Error('Offline')
    if (saved.some((c) => c._id === id)) throw new Error('Already exists')
    saved.push({_id: id, ...data})
    if (fault.lose) throw new Error('Reply lost')
  }
  const el = document.body.appendChild(document.createElement('div'))
  const root = createRoot(el)
  t.after(async () => { await act(async () => root.unmount()); qc.clear() })
  const draw = (docId = 'one', threadId = 'a') => act(async () => {
    const docType = kind === 'task' ? 'studioTask' : 'post'
    const head = {_id: threadId, threadId, documentId: docId, documentType: docType, fieldPath: 'title', message: 'When?', createdAt: '2026-01-01T12:00:00Z', authorEmail: null}
    const host = kind === 'task' ? {link: () => '#', onPosted: (message: string) => posted.push(message)} : undefined
    const api = {docId, docType, threads: [], open() {}, select() {}}
    const card = kind === 'field'
      ? h(CommentsContext.Provider, {value: api}, h(FieldComments, {path: 'title', title: 'Title'}))
      : h(ThreadCard, {docId, docType, host, thread: {root: head, replies: [], status: 'open'}})
    root.render(h(QueryClientProvider, {client: qc}, card, h(ToastHost)))
  })
  await draw()
  if (kind === 'field') await act(async () => el.querySelector<HTMLElement>('.comment-add')!.click())
  const box = () => document.querySelector('textarea')!
  const send = async (text?: string) => {
    if (text !== undefined) await act(async () => {
      Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement.prototype, 'value')!.set!.call(box(), text)
      box().dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
    })
    await act(async () => document.querySelector<HTMLButtonElement>('button.send')!.click())
    fault.lose = false
  }
  const error = () => el.querySelector('.toast[data-tone="critical"]')
  return {saved, fault, posted, draw, box, send, error}
}

for (const edit of [false, true]) {
  test('retry a published reply' + (edit ? ' after a draft edit elsewhere' : ' unchanged'), async (t) => {
    const {saved, fault, box, send} = await mount(t)
    await send(first)
    assert.equal(box().value, first)
    fault.edit = edit
    await send()
    assert.deepEqual(saved.map((c) => c.message), [first])
    assert.equal(box().value, '')
  })
}

test('a correction is published separately even if it matches a draft', async (t) => {
  const {saved, fault, box, send} = await mount(t)
  await send(first)
  fault.edit = true
  await send(correction)
  assert.deepEqual(saved.map((c) => c.message), [first, correction])
  assert.equal(box().value, '')
})

test('a failed correction still allows retrying the original reply', async (t) => {
  const {saved, fault, box, send} = await mount(t)
  await send(first)
  fault.refuse = true
  await send(correction)
  assert.equal(box().value, correction)
  fault.refuse = false
  await send(first)
  assert.equal(saved.length, 1)
  assert.equal(box().value, '')
})

test('lookup failure keeps the words and reports the failure again', async (t) => {
  const {saved, fault, box, send, error} = await mount(t)
  await send(first)
  const previous = error()
  fault.lookup = true
  await send()
  assert.equal(box().value, first)
  assert.equal(saved.length, 1)
  assert.notEqual(error(), previous)
  assert.match(error()?.textContent ?? '', /Failed to send/)
})

test('a confirmed reply can be sent again on purpose', async (t) => {
  const {saved, fault, box, send} = await mount(t)
  fault.lose = false
  await send(first)
  assert.equal(box().value, '')
  await send(first)
  assert.deepEqual(saved.map((c) => c.message), [first, first])
  assert.equal(box().value, '')
})

test('a different thread or document never inherits an uncertain send', async (t) => {
  const {saved, fault, draw, send} = await mount(t)
  await send(first)
  await draw('one', 'b')
  fault.lose = true
  await send(first)
  await draw('two', 'b')
  await send(first)
  assert.deepEqual(saved.map((c) => [c.documentId, c.parentCommentId]), [['one', 'a'], ['one', 'b'], ['two', 'b']])
})

test('a task reply uses the task feed and tells the task once', async (t) => {
  const {saved, posted, send} = await mount(t, 'task')
  await send(first)
  await send()
  assert.deepEqual(posted, [first])
  assert.equal(saved.length, 1)
})

test('retrying a new field comment closes the box without a duplicate', async (t) => {
  const {saved, box, send} = await mount(t, 'field')
  await send(first)
  assert.equal(box().value, first)
  await send()
  assert.equal(saved.length, 1)
  assert.equal(box(), null)
})
