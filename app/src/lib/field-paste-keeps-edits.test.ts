// Hold the system clipboard while the real field menu closes and the editor keeps working.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import type {Field} from './data.ts'

register('./tsx.hooks.mjs', import.meta.url)
const win = new Window({url: 'http://localhost/'})
const globals = globalThis as Record<string, unknown>
for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globals)) globals[name] = (win as unknown as Record<string, unknown>)[name]
}
for (const [name, value] of Object.entries({window: win, document: win.document, navigator: win.navigator, IS_REACT_ACT_ENVIRONMENT: true})) {
  Object.defineProperty(globalThis, name, {configurable: true, value})
}
after(() => win.happyDOM.close())

const {createRoot} = await import('react-dom/client')
const {DocIdContext, FieldView} = await import('../components/Fields.tsx')
const {ToastHost} = await import('../components/Toasts.tsx')
const {SANITY_TYPE} = await import('./clipboard.ts')
const {schemasQuery} = await import('./data.ts')
const {workspaceRolesQuery} = await import('./workspace-roles-query.ts')
const {meQuery} = await import('./session.ts')

const lines: Field = {name: 'lines', type: 'arrayOf', of: {name: 'line', type: 'string'}}
const title: Field = {name: 'title', type: 'string'}
const subtitle: Field = {name: 'subtitle', type: 'string'}

async function pending(t: TestContext, field: Field, initial: unknown, waitForSchemas = false) {
  const client = new QueryClient({defaultOptions: {queries: {retry: false, gcTime: Infinity}}})
  client.setQueryDefaults(meQuery.queryKey, {enabled: false})
  client.setQueryData(workspaceRolesQuery.queryKey, [])
  if (!waitForSchemas) client.setQueryData(schemasQuery.queryKey, [])
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  t.after(async () => {
    // Toasts outlive the form. A later test must see its own warning.
    await act(async () => host.querySelectorAll<HTMLButtonElement>('.toast-close').forEach((button) => button.click()))
    await act(async () => root.unmount())
  })
  const writes: [string, unknown][] = []
  const draw = (value: unknown, id = 'a', path = field.name, readOnly = false) => act(async () => {
    root.render(h(QueryClientProvider, {client}, h(DocIdContext.Provider, {value: id},
      h(FieldView, {field, path, value, readOnly, onChange: (next) => writes.push([id, next]), openRef: () => assert.fail()}),
      h(ToastHost))))
  })
  const type = async (text: string) => {
    const input = host.querySelector('input')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!.call(input, text)
      input.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
    })
    const edit = writes.pop()
    assert.ok(edit)
    await draw(edit[1])
    return edit[1]
  }
  const item = {type: 'sanityClipboardItem', valuePath: ['name'], schemaTypeName: 'string', value: 'Next'}
  let release: (() => void) | undefined
  Object.defineProperty(navigator.clipboard, 'read', {configurable: true, value: () => new Promise((resolve) => {
    release = () => resolve([new win.ClipboardItem({[SANITY_TYPE]: JSON.stringify(item)})])
  })})
  await draw(initial)
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Field actions"]')!.click())
  const paste = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent.trim() === 'Paste field')
  assert.ok(paste)
  await act(async () => paste.click())
  assert.ok(release, 'the clipboard read is pending')
  return {draw, type, writes, host, client, hide: () => act(async () => root.render(null)), finish: () => act(async () => release!())}
}

test('Paste field appends to the edited row', async (t) => {
  const p = await pending(t, lines, ['First'])
  assert.deepEqual(await p.type('New sentence'), ['New sentence'])
  await p.finish()
  assert.deepEqual(p.writes, [['a', ['New sentence', 'Next']]])
})

test('an append keeps rows added, moved and removed during the read', async (t) => {
  const p = await pending(t, lines, ['A', 'B', 'C'])
  await p.draw(['C', 'A', 'D'])
  await p.finish()
  assert.deepEqual(p.writes, [['a', ['C', 'A', 'D', 'Next']]])
})

async function drawDuringSchemaRead(p: Awaited<ReturnType<typeof pending>>, value: unknown) {
  let release!: () => void
  const checking = p.client.fetchQuery({queryKey: schemasQuery.queryKey, queryFn: () => new Promise<[]>(resolve => {
    release = () => resolve([])
  })})
  await p.finish()
  assert.deepEqual(p.writes, [])
  await p.draw(value)
  await act(async () => { release(); await checking })
}

test('an append also keeps edits made while checking the pasted content', async (t) => {
  const p = await pending(t, lines, ['First'], true)
  await drawDuringSchemaRead(p, ['Later'])
  assert.deepEqual(p.writes, [['a', ['Later', 'Next']]])
})

test('saving a cleared text field during the clipboard read still lets the paste land once', async (t) => {
  const p = await pending(t, subtitle, '')
  await p.draw(undefined)
  await p.finish()
  assert.deepEqual(p.writes, [['a', 'Next']])
})

test('saving a cleared text field during the schema read still lets the paste land once', async (t) => {
  const p = await pending(t, subtitle, '', true)
  await drawDuringSchemaRead(p, undefined)
  assert.deepEqual(p.writes, [['a', 'Next']])
})

test('even a space added during the schema read stops a replacement', async (t) => {
  const p = await pending(t, subtitle, '', true)
  await drawDuringSchemaRead(p, ' ')
  assert.deepEqual(p.writes, [])
  assert.match(p.host.querySelector('.toast')?.textContent ?? '', /field changed.*nothing was pasted/i)
})

test('clearing a selected empty-string option changes the selection', async (t) => {
  const p = await pending(t, {name: 'choice', type: 'select', options: [{title: 'None', value: ''}, 'Next']}, '')
  await p.draw(undefined)
  await p.finish()
  assert.deepEqual(p.writes, [])
  assert.match(p.host.querySelector('.toast')?.textContent ?? '', /field changed.*nothing was pasted/i)
})

test('a replacement leaves the new sentence alone and says why', async (t) => {
  const p = await pending(t, title, 'First')
  assert.equal(await p.type('New sentence'), 'New sentence')
  await p.finish()
  assert.deepEqual(p.writes, [])
  assert.match(p.host.querySelector('.toast')?.textContent ?? '', /field changed.*nothing was pasted/i)
})

test('opening another document with the same field cancels the paste for both', async (t) => {
  const p = await pending(t, title, 'First')
  await p.draw('First', 'b')
  await p.finish()
  assert.deepEqual(p.writes, [])
})

test('a different field at the same position gets no paste', async (t) => {
  const p = await pending(t, title, 'First')
  await p.draw('First', 'a', 'subtitle')
  await p.finish()
  assert.deepEqual(p.writes, [])
})

test('a field that became read-only gets no paste', async (t) => {
  const p = await pending(t, title, 'First')
  await p.draw('First', 'a', 'title', true)
  await p.finish()
  assert.deepEqual(p.writes, [])
})

test('unmounting the field cancels the paste', async (t) => {
  const p = await pending(t, title, 'First')
  await p.hide()
  await p.finish()
  assert.deepEqual(p.writes, [])
})

test('an unchanged field is replaced once', async (t) => {
  const p = await pending(t, title, 'First')
  await p.finish()
  assert.deepEqual(p.writes, [['a', 'Next']])
})
