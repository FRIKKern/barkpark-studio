// A task comment can reach the server even when its reply never reaches the composer.
import assert from 'node:assert/strict'
import {register, registerHooks} from 'node:module'
import {after, test} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'

register('./tsx.hooks.mjs', import.meta.url)
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '../lib/comments' && context.parentURL?.endsWith('/components/TaskActivity.tsx')) {
      const source = `export * from '${new URL('./comments.ts', import.meta.url)}'
        export const postComment = ({data}) => globalThis.sendComment(data)
        export const taskCommentsQuery = id => ({queryKey: ['comments', 'task', id], queryFn: async () => globalThis.readComments()})`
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
const {TaskActivity} = await import('../components/TaskActivity.tsx')
const {ToastHost} = await import('../components/Toasts.tsx')
const {createRoot} = await import('react-dom/client')

for (const retry of [
  'unchanged', 'corrected', 'correction reply also lost', 'first send never arrived', 'first read stale',
  'unchanged after a draft edit', 'correction matches a draft edit', 'correction fails twice',
  'back to first after failed correction', 'lookup fails', 'unchanged with stale read',
]) {
  test(`task comment retry: ${retry}`, async (t) => {
    const qc = new QueryClient({defaultOptions: {queries: {enabled: false, gcTime: Infinity}}})
    const task = {_id: 'a', title: 'Check the gate', state: 'open' as const, createdAt: '2026-01-01T12:00:00Z'}
    const saved: {_id: string; message: string; createdAt: string; threadId: string}[] = []
    const attempts: string[] = []
    const first = 'Meet at six'
    const correction = 'Meet at seven instead'
    // saved holds the published words. The task feed can see a newer, unpublished edit.
    g.readComments = () => {
      if (retry === 'lookup fails') throw new Error('Offline')
      if ((retry === 'first read stale' || retry === 'unchanged with stale read') && attempts.length === 1) return []
      if (retry.endsWith('a draft edit')) return saved.map((c) => ({...c, message: correction}))
      return [...saved]
    }
    g.sendComment = async ({id, message}: {id: string; message: string}) => {
      attempts.push(id)
      if (attempts.length === 1 && retry === 'first send never arrived') throw new Error('Offline')
      if (message === correction && (retry === 'back to first after failed correction' || (retry === 'correction fails twice' && attempts.length <= 3))) throw new Error('Offline')
      if (saved.some((c) => c._id === id)) throw new Error('Already exists')
      saved.push({_id: id, threadId: id, createdAt: task.createdAt, message: message.trim()})
      if (attempts.length === 1 || retry === 'correction reply also lost') throw new Error('Reply lost')
    }
    const el = document.body.appendChild(document.createElement('div'))
    const root = createRoot(el)
    t.after(async () => { await act(async () => root.unmount()); qc.clear() })
    await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(TaskActivity, {task}), h(ToastHost))))
    const box = el.querySelector('textarea')!
    const button = el.querySelector<HTMLButtonElement>('button.send')!
    const type = (text: string) => act(async () => {
      Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement.prototype, 'value')!.set!.call(box, text)
      box.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
    })
    const send = () => act(async () => button.click())
    await type(first)
    await send()
    assert.equal(box.value, first)
    const unchanged = retry.startsWith('unchanged')
    if (!unchanged) await type(correction)
    const failure = () => el.querySelector('.toast[data-tone="critical"]')
    const previous = failure()
    await send()
    if (retry === 'lookup fails') {
      assert.equal(box.value, correction)
      assert.equal(attempts.length, 1)
      assert.notEqual(failure(), previous)
      assert.match(failure()?.textContent ?? '', /Failed to send/)
      return
    }
    if (retry === 'back to first after failed correction') {
      assert.equal(box.value, correction)
      await type(first)
      await send()
      assert.deepEqual(saved.map((c) => c.message), [first])
      assert.equal(attempts.length, 2)
      assert.equal(box.value, '')
      return
    }
    if (retry === 'correction fails twice') {
      assert.equal(box.value, correction)
      await send()
      assert.equal(box.value, correction)
      await send()
      assert.notEqual(attempts[0], attempts[1])
      assert.deepEqual(attempts.slice(1), Array(3).fill(attempts[1]))
    }
    if (retry === 'unchanged with stale read') {
      assert.equal(box.value, first)
      assert.equal(attempts[1], attempts[0])
      await send()
    }
    if (retry === 'correction reply also lost') {
      assert.equal(box.value, correction)
      await send()
    }
    assert.deepEqual(saved.map((c) => c.message), unchanged ? [first] : retry === 'first send never arrived' ? [correction] : [first, correction])
    assert.equal(new Set(saved.map((c) => c._id)).size, saved.length)
    // A stale read cannot give the correction the original's id, even for one attempt.
    if (!unchanged) assert.notEqual(attempts[0], attempts[1])
    assert.equal(attempts.length, retry === 'correction fails twice' ? 4 : unchanged && retry !== 'unchanged with stale read' ? 1 : 2)
    assert.equal(box.value, '')
  })
}
