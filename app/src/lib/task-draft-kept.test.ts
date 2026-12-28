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
      const source = `export * from '${new URL('./tasks.ts', import.meta.url)}'
        export const saveTaskDraft = ({data}) => globalThis.saveDraft(data)
        export const createTask = ({data}) => globalThis.createTask(data)`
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
const {showTasks, tasksView} = await import('./tasks-ui.ts')
const {createRoot} = await import('react-dom/client')

function taskForm() {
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
  return {el, root, open, title, description, type}
}

test('a failed task draft warns before leaving, survives closing and saves once on Retry', async () => {
  const attempts: {id: string; title: string; description: string}[] = []
  let offline = true
  let finish!: () => void
  g.saveDraft = async (data: typeof attempts[number]) => {
    attempts.push(data)
    if (offline) throw new Error('offline')
    await new Promise<void>((done) => (finish = done))
  }
  const {el, root, open, title, description, type} = taskForm()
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

function pendingCreate() {
  const form = taskForm()
  const requests: {id: string; title: string; description: string}[] = []
  const drafts: string[] = []
  let succeed!: () => void
  let fail!: (error: Error) => void
  g.saveDraft = async ({title}: {title: string}) => { drafts.push(title) }
  g.createTask = (data: typeof requests[number]) => {
    requests.push(data)
    return new Promise<void>((resolve, reject) => { succeed = resolve; fail = reject })
  }
  showTasks({kind: 'create', target: null})
  const submit = () => act(async () => form.el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click())
  const more = () => form.el.querySelector<HTMLInputElement>('[role="switch"]')!
  const finish = (error?: Error) => act(async () => error ? fail(error) : succeed())
  return {...form, requests, drafts, submit, more, finish}
}

test('Create Task locks the submitted fields past the draft delay and opens the task', async () => {
  const {open, root, title, description, type, submit, more, finish, requests, drafts} = pendingCreate()
  await open()
  await act(async () => type(title(), 'Call Monday'))
  await act(async () => type(description(), 'Before lunch'))
  await submit()
  assert.equal(requests.length, 1)
  assert.equal(requests[0]!.title, 'Call Monday')
  assert.equal(requests[0]!.description, 'Before lunch')
  assert.ok(title().closest('[inert]'))
  assert.ok(description().closest('[inert]'))
  assert.ok(more().closest('[inert]'))
  // Force an input event even though a browser blocks typing in an inert form.
  await act(async () => type(title(), 'Call Tuesday'))
  await act(async () => { await new Promise((done) => setTimeout(done, 1100)) })
  assert.equal(title().value, 'Call Monday')
  await finish()
  assert.deepEqual(tasksView(), {kind: 'task', id: requests[0]!.id})
  await act(async () => root.unmount())
  assert.deepEqual(drafts, [])
  assert.equal(hasUnsaved(), false)
})

test('a failed create restores editing with the submitted text and accepts a correction on retry', async () => {
  const {el, open, root, title, description, type, submit, finish, requests} = pendingCreate()
  await open()
  await act(async () => type(title(), 'Call Monday'))
  await act(async () => type(description(), 'Before lunch'))
  await submit()
  assert.ok(title().closest('[inert]'))
  await finish(new Error('offline'))
  assert.equal(el.querySelector('[role="alert"]')?.textContent, 'offline')
  assert.equal(title().closest('[inert]'), null)
  assert.equal(title().value, 'Call Monday')
  assert.equal(description().value, 'Before lunch')
  assert.equal(hasUnsaved(), true)
  await act(async () => type(title(), 'Call Tuesday'))
  await submit()
  assert.deepEqual(requests[1], {...requests[0], title: 'Call Tuesday'})
  await finish()
  assert.deepEqual(tasksView(), {kind: 'task', id: requests[0]!.id})
  await act(async () => root.unmount())
})

test('Create more unlocks and focuses a fresh title for the next task', async () => {
  const {open, root, title, description, type, submit, more, finish, requests} = pendingCreate()
  await open()
  await act(async () => more().click())
  await act(async () => type(title(), 'First'))
  await act(async () => type(description(), 'First only'))
  title().blur()
  await submit()
  await finish()
  assert.equal(tasksView().kind, 'create')
  assert.equal(more().checked, true)
  assert.equal(title().closest('[inert]'), null)
  assert.equal(title().value, '')
  assert.equal(description().value, '')
  assert.equal(document.activeElement, title())
  await act(async () => type(title(), 'Second'))
  await submit()
  assert.equal(requests[1]!.title, 'Second')
  assert.notEqual(requests[1]!.id, requests[0]!.id)
  await finish()
  await act(async () => root.unmount())
})

test('reopening the pending draft keeps it locked until the same request fails', async () => {
  const {open, root, title, type, submit, finish, drafts} = pendingCreate()
  await open()
  await act(async () => type(title(), 'Call Monday'))
  await submit()
  await act(async () => root.render(null))
  await open()
  assert.ok(title().closest('[inert]'))
  await finish(new Error('offline'))
  assert.equal(title().closest('[inert]'), null)
  assert.equal(title().value, 'Call Monday')
  await act(async () => type(title(), 'Call Tuesday'))
  await act(async () => root.unmount())
  assert.deepEqual(drafts, ['Call Tuesday'])
})
