// Drive the real composer. The fake server can publish a comment and lose the answer.
import assert from 'node:assert/strict'
import {register, registerHooks} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {onlineManager, QueryClient, QueryClientProvider} from '@tanstack/react-query'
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
const {ObjectArrayInput} = await import('../components/ObjectArrayInput.tsx')
const {ToastHost} = await import('../components/Toasts.tsx')
const {createRoot} = await import('react-dom/client')

const first = 'Meet at six'
const correction = 'Meet at seven'
async function mount(t: TestContext, kind: 'reply' | 'task' | 'field' | 'items' = 'reply') {
  const qc = new QueryClient({defaultOptions: {queries: {enabled: false, gcTime: Infinity}}})
  const saved: {_id: string; documentId: string; fieldPath: string; parentCommentId?: string; message: string}[] = []
  const fault = {lose: true, edit: false, lookup: false, refuse: false}
  const posted: string[] = []
  g.read = async (id: string, task: boolean) => {
    if (fault.lookup) throw new Error('Offline')
    assert.equal(task, kind === 'task')
    return saved.filter((c) => c.documentId === id).map((c) => fault.edit ? {...c, message: correction} : c)
  }
  g.post = async ({id, ...data}: {id: string; documentId: string; fieldPath: string; message: string; parentCommentId?: string}) => {
    if (fault.refuse) throw new Error('Offline')
    if (saved.some((c) => c._id === id)) throw new Error('Already exists')
    saved.push({_id: id, ...data})
    if (fault.lose) throw new Error('Reply lost')
  }
  const el = document.body.appendChild(document.createElement('div'))
  const root = createRoot(el)
  t.after(async () => { await act(async () => root.unmount()); qc.clear() })
  const draw = (docId = 'one', threadId = 'a', count = 0) => act(async () => {
    const docType = kind === 'task' ? 'studioTask' : 'post'
    const head = {_id: threadId, threadId, documentId: docId, documentType: docType, fieldPath: 'title', message: 'When?', createdAt: '2026-01-01T12:00:00Z', authorEmail: null}
    const host = kind === 'task' ? {link: () => '#', onPosted: (message: string) => posted.push(message)} : undefined
    const threads = Array.from({length: count}, () => ({root: head, replies: [], status: 'open' as const}))
    const api = {docId, docType, threads, open() {}, select() {}}
    const card = kind === 'items'
      ? h(CommentsContext.Provider, {value: api}, h(ObjectArrayInput, {
          id: 'cards', field: {name: 'cards', type: 'arrayOf', of: {name: 'card', type: 'composite', fields: [{name: 'title', type: 'string'}]}},
          value: ['A', 'B'].map((_key) => ({_key, _type: 'card', title: _key})),
          onChange() {}, openRef: () => ({href: '', selected: false, active: false}),
        }))
      : kind === 'field'
        ? h(CommentsContext.Provider, {value: api}, h(FieldComments, {path: 'title', title: 'Title'}))
        : h(ThreadCard, {docId, docType, host, thread: {root: head, replies: [], status: 'open'}})
    root.render(h(QueryClientProvider, {client: qc}, card, h(ToastHost)))
  })
  await draw()
  await act(async () => { for (const b of el.querySelectorAll<HTMLButtonElement>('.toast-close')) b.click() })
  if (kind === 'field') await act(async () => el.querySelector<HTMLElement>('.comment-add')!.click())
  const box = () => document.querySelector('textarea')!
  const type = (text: string) => act(async () => {
    Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement.prototype, 'value')!.set!.call(box(), text)
    box().dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
  })
  const send = async (text?: string) => {
    if (text !== undefined) await type(text)
    await act(async () => document.querySelector<HTMLButtonElement>('button.send')!.click())
    fault.lose = false
  }
  const error = () => el.querySelector('.toast[data-tone="critical"]')
  return {type, saved, fault, posted, draw, box, send, error}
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

for (const lost of [false, true]) {
  test('item dialog keeps separate field comments ' + (lost ? 'after a lost answer' : 'before sending'), async (t) => {
    const {box, type, send, saved, fault} = await mount(t, 'items')
    const click = (selector: string, i = 0) => act(async () => document.querySelectorAll<HTMLElement>(selector)[i]!.click())
    const pick = async (i: number) => {
      if (!document.querySelector('.item-tree-row')) await click('.item-tree-toggle')
      await click('.item-tree-row', i)
      assert.equal(document.querySelector<HTMLInputElement>('.item-fields input')?.value, i ? 'B' : 'A')
    }
    await click('.array-item-preview')
    await click('.item-fields .comment-add')
    await type(first)
    if (lost) await send()
    assert.equal(box().value, first)
    await pick(1)
    assert.equal(box().value, '')
    if (lost) {
      fault.lose = true
      await send(first) // Same words, but B must get its own id.
      assert.deepEqual(saved.map((c) => c.fieldPath), ['cards[_key=="A"].title', 'cards[_key=="B"].title'])
    }
    await type(correction)
    await pick(0)
    assert.equal(box().value, first)
    await pick(1)
    assert.equal(box().value, correction)
    await pick(0)
    if (lost) {
      await send()
      assert.equal(box(), null)
      assert.equal(saved.length, 2)
    } else assert.equal(saved.length, 0)
  })
}

test('offline retry reports failure, stays editable and never posts on reconnect', async (t) => {
  const {fault, box, send, saved, error} = await mount(t)
  const online = onlineManager.isOnline()
  t.after(() => onlineManager.setOnline(online))
  onlineManager.setOnline(false)
  fault.refuse = true
  await send(first)
  const previous = error()
  assert.match(previous?.textContent ?? '', /Failed to send/)
  assert.equal(box().disabled, false)
  await send()
  const failedAgain = error() !== previous && error()?.textContent?.includes('Failed to send')
  const disabled = document.querySelectorAll('.composer :disabled').length
  assert.equal(box().value, first)
  fault.refuse = false
  await act(async () => { onlineManager.setOnline(true); await new Promise((done) => setTimeout(done, 0)) })
  assert.deepEqual({failedAgain, disabled, saved}, {failedAgain: true, disabled: 0, saved: []})
  assert.equal(box().value, first)
})

test('a confirmed field retry with a visible count does not take focus on the next update', async (t) => {
  const {send, draw} = await mount(t, 'field')
  await send(first)
  await draw('one', 'a', 1)
  await send()
  await act(async () => { await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))) })
  const other = document.body.appendChild(document.createElement('input'))
  other.focus()
  await draw('one', 'a', 2)
  assert.ok(document.activeElement === other)
})
