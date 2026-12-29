import assert from 'node:assert/strict'
import {register, registerHooks} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import type {Doc, Field} from './data.ts'
import {slugify} from './slug.ts'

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

// Hold each click at the field's import boundary, then run the real generator.
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('/components/Fields.tsx') && specifier === '../lib/slug')
      return {url: 'data:text/javascript,export const slugify = (...args) => globalThis.delayedSlug(...args)', shortCircuit: true}
    return next(specifier, context)
  },
})
const {createRoot} = await import('react-dom/client')
const {DocIdContext, DocProvider, FieldView} = await import('../components/Fields.tsx')
const field: Field = {name: 'slug', type: 'slug', options: {source: 'title'}}

async function mount(t: TestContext, initial?: unknown) {
  const client = new QueryClient({defaultOptions: {queries: {enabled: false, gcTime: Infinity}}})
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  t.after(async () => {
    await act(async () => root.unmount())
    host.remove()
  })
  const writes: unknown[] = []
  const draw = (value: unknown, id = 'a', title = 'Autumn') => act(async () => {
    const doc: Doc = {_id: id, _publishedId: id, _type: 'post', _draft: true, _rev: 'r1', _updatedAt: '2026-01-01T00:00:00Z', title, slug: value}
    const children = h(FieldView, {field, path: 'slug', value, onChange: (next) => writes.push(next), openRef: () => assert.fail()})
    root.render(h(QueryClientProvider, {client}, h(DocIdContext.Provider, {value: id}, h(DocProvider, {doc, children}))))
  })
  await draw(initial)
  const input = host.querySelector('input')!
  const type = (text: string) => act(async () => {
    input.focus()
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
  })
  const generate = async () => {
    let release!: () => void
    const wait = new Promise<void>((resolve) => { release = resolve })
    let result: Promise<string> | undefined
    globals.delayedSlug = (...args: Parameters<typeof slugify>) => (result = wait.then(() => slugify(...args)))
    await act(async () => host.querySelector<HTMLButtonElement>('.btn-generate')!.click())
    assert.ok(result, 'Generate started')
    return () => act(async () => { release(); await result })
  }
  return {input, writes, type, generate, draw, hide: () => act(async () => root.render(null))}
}

test('typing wins even before the form echoes the edit back to the field', async (t) => {
  const p = await mount(t)
  const finish = await p.generate()
  await p.type('chosen-name')
  p.input.setSelectionRange(3, 3)
  await finish()
  assert.deepEqual(p.writes, ['chosen-name'])
  assert.equal(p.input.value, 'chosen-name')
  assert.equal(document.activeElement, p.input)
  assert.equal(p.input.selectionStart, 3)
})

test('undoing a manual edit does not revive Generate', async (t) => {
  const p = await mount(t, 'old')
  const finish = await p.generate()
  await p.type('chosen-name')
  await p.draw('chosen-name')
  await p.draw('old')
  await finish()
  assert.deepEqual(p.writes, ['chosen-name'])
  assert.equal(p.input.value, 'old')
})

test('a new click after typing works even when the edit reaches the form late', async (t) => {
  const p = await mount(t)
  const first = await p.generate()
  await p.type('mine')
  const second = await p.generate()
  await p.draw('mine')
  await first()
  assert.deepEqual(p.writes, ['mine'])
  await second()
  assert.deepEqual(p.writes, ['mine', 'autumn'])
})

test('a slug restored by the form while Generate loads stays restored', async (t) => {
  const p = await mount(t, 'old')
  const finish = await p.generate()
  await p.draw('restored')
  await finish()
  assert.deepEqual(p.writes, [])
  assert.equal(p.input.value, 'restored')
})

test('Generate replaces an existing slug twice and keeps its stored shape', async (t) => {
  const old = {_type: 'slug', current: 'old', extra: 1}
  const p = await mount(t, old)
  const first = await p.generate()
  await first()
  const autumn = {...old, current: 'autumn'}
  assert.deepEqual(p.writes, [autumn])
  await p.draw(autumn, 'a', 'Winter')
  const second = await p.generate()
  await second()
  assert.deepEqual(p.writes, [autumn, {...old, current: 'winter'}])
})

test('saving cleared text as absent does not cancel Generate', async (t) => {
  const p = await mount(t, '')
  const finish = await p.generate()
  await p.draw(undefined)
  await finish()
  assert.deepEqual(p.writes, ['autumn'])
})

test('switching documents with the same title and slug cancels the write', async (t) => {
  const p = await mount(t, 'old')
  const finish = await p.generate()
  await p.draw('old', 'b')
  await finish()
  assert.deepEqual(p.writes, [])
})

test('closing the field cancels the write', async (t) => {
  const p = await mount(t)
  const finish = await p.generate()
  await p.hide()
  await finish()
  assert.deepEqual(p.writes, [])
})
