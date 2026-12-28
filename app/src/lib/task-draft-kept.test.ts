import assert from 'node:assert/strict'
import {register, registerHooks} from 'node:module'
import {after, test} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'

register('./tsx.hooks.mjs', import.meta.url)
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '../lib/tasks' && context.parentURL?.endsWith('/components/TaskCreate.tsx')) {
      const source = `export * from '${new URL('./tasks.ts', import.meta.url)}'; export const saveTaskDraft = ({data}) => globalThis.saveDraft(data)`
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
const {CreateTask} = await import('../components/TaskCreate.tsx')
const {hasUnsaved} = await import('./edits.ts')
const {createRoot} = await import('react-dom/client')

test('a failed task draft warns before leaving, survives closing and saves once on Retry', async () => {
  const attempts: {id: string; title: string; description: string}[] = []
  let offline = true
  let finish!: () => void
  g.saveDraft = async (data: typeof attempts[number]) => {
    attempts.push(data)
    if (offline) throw new Error('offline')
    await new Promise<void>((done) => (finish = done))
  }
  const qc = new QueryClient({defaultOptions: {queries: {enabled: false, gcTime: Infinity}}})
  const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc, scope: {current: null}}, history: createMemoryHistory({initialEntries: ['/']})})
  const el = document.body.appendChild(document.createElement('div'))
  const root = createRoot(el)
  const open = () => act(async () => root.render(h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never, h(CreateTask, {target: null})))))
  const title = () => el.querySelector<HTMLTextAreaElement>('.task-title-input')!
  const description = () => el.querySelector<HTMLTextAreaElement>('textarea[aria-label="Add description"]')!
  const type = (box: HTMLTextAreaElement, text: string) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), 'value')!.set!.call(box, text)
    box.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
  }
  await open()
  await act(async () => type(title(), 'Check the gate'))
  await act(async () => type(description(), 'Bring a key'))
  assert.equal(hasUnsaved(), true)
  await act(async () => { await new Promise((done) => setTimeout(done, 1100)) })
  assert.equal(attempts.length, 1)
  assert.match(el.querySelector('[role="alert"]')?.textContent ?? '', /not saved/i)
  assert.equal(hasUnsaved(), true)
  await act(async () => root.render(null))
  assert.equal(hasUnsaved(), true)
  await open()
  assert.equal(title().value, 'Check the gate')
  assert.equal(description().value, 'Bring a key')
  assert.equal(hasUnsaved(), true)

  offline = false
  const retry = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Retry')
  assert.ok(retry)
  const failed = attempts.length
  await act(async () => retry.click())
  assert.equal(attempts.length, failed + 1)
  assert.deepEqual(attempts.at(-1), attempts[0])
  // Close and reopen again before the server answers the retry.
  await act(async () => root.render(null))
  await open()
  assert.equal(title().value, 'Check the gate')
  assert.equal(hasUnsaved(), true)
  await act(async () => finish())
  assert.equal(el.querySelector('[role="alert"]'), null)
  assert.equal(hasUnsaved(), false)
  await act(async () => root.unmount())
  assert.equal(attempts.length, failed + 1)
})
