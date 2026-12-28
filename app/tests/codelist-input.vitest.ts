// @vitest-environment happy-dom
import {act, createElement, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {LocaleProvider} from '../src/lib/i18n'
import type {Code, Codelist} from '../src/lib/codelists'

// B05: a codelist field stores only a code that was picked or typed in full, and always shows the
// one it has. The search in a long flat list is a search, never the value. No browser: the box's
// input events are sent as Chrome and Firefox send them (a picked suggestion: insertReplacementText).
vi.mock('../src/server/barkpark', () => ({bpFetch: vi.fn(), workspaceLocale: vi.fn()}))
vi.mock('../src/lib/edits', () => ({unsavedElsewhere: new Set<() => boolean>(), edit: vi.fn()}))
vi.mock('../src/components/NativeInputs', () => ({CodeInput: () => null}))
// No document around the field here (that: src/lib/codelist-pane.test.ts): it stores through onChange.
vi.mock('../src/components/Fields', async () => {
  const {createContext} = await import('react')
  return {EditPathContext: createContext(null), FormDisabledContext: createContext(false)}
})
const {unsavedElsewhere} = await import('../src/lib/edits')
const {CodelistInput} = await import('../src/components/CodelistInput')

const code = (value: string, label: string, children: Code[] = []): Code => ({value, label, children})
const listOf = (values: Code[]): Codelist => ({codelistId: 'demo:list', name: 'Demo', values})
// Over 100 codes, none with codes below: the search box.
const long = listOf([
  code('AT', 'Austria'), code('FI', 'Finland'), code('NO', 'Norway'), code('NZ', 'New Zealand'), code('SE', 'Sweden'),
  ...Array.from({length: 110}, (_, i) => code(`Q${i}`, `Made up ${i}`)),
])
// A short tree: a select of its leaves.
const shortTree = listOf([code('A', 'Arts', [code('AB', 'Music', [code('AB1', 'Choir')]), code('AC', 'Dance')]), code('B', 'Biography')])

let node: HTMLDivElement
let root: ReturnType<typeof createRoot>
let stored: unknown[]
let outside: (v: unknown) => void
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  stored = []
  node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
})
afterEach(() => {
  act(() => root.unmount())
  node.remove()
  unsavedElsewhere.clear()
  vi.unstubAllGlobals()
})

function Field({start, readOnly}: {start: unknown; readOnly?: boolean}) {
  const [value, setValue] = useState(start)
  outside = setValue
  return createElement(CodelistInput, {id: 'country', codelistId: 'demo:list', value, readOnly, onChange: (v: unknown) => (stored.push(v), setValue(v))})
}
/** Draws the field; called again it only changes the props (the same field, now read-only). */
async function renderer(list: Codelist | null) {
  const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
  qc.setQueryData(['codelist', 'demo:list'], list)
  return (start: unknown, readOnly = false) =>
    act(async () => root.render(createElement(QueryClientProvider, {client: qc, children: createElement(LocaleProvider, {data: {locale: 'en'}, children: createElement(Field, {start, readOnly})})})))
}
const box = () => node.querySelector<HTMLInputElement>('input#country')!
const select = () => node.querySelector<HTMLSelectElement>('select#country')!
const below = () => node.querySelector('.codelist-label')?.textContent
async function input(value: string, inputType: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box(), value)
    box().dispatchEvent(new InputEvent('input', {bubbles: true, inputType}))
  })
}
/** Types over what the box holds, one letter at a time. */
async function type(text: string) {
  await act(async () => box().focus())
  for (let i = 1; i <= text.length; i++) await input(text.slice(0, i), 'insertText')
}
const empty = async () => (await act(async () => box().focus()), await input('', 'deleteContentBackward'))
const pick = (value: string) => input(value, 'insertReplacementText')
const leave = () => act(async () => box().blur())
const enter = () => act(async () => void box().dispatchEvent(new KeyboardEvent('keydown', {bubbles: true, cancelable: true, key: 'Enter'})))

describe('a long flat codelist', () => {
  it('a half-typed search over a valid code is never stored; leaving shows the code again', async () => {
    await (await renderer(long))('NO')
    await type('aut')
    expect(box().value).toBe('aut')
    expect(below()).toBe('NO — Norway')
    await enter()
    expect(box().value).toBe('aut')
    await leave()
    expect(stored).toEqual([])
    expect(box().value).toBe('NO')
    expect(below()).toBe('Norway')
  })

  it('a name with a space can be searched for, and the picked code is stored at once', async () => {
    await (await renderer(long))('NO')
    await type('New Zea')
    expect(box().value).toBe('New Zea')
    expect(stored).toEqual([])
    await pick('NZ')
    expect(stored).toEqual(['NZ'])
    expect(box().value).toBe('NZ')
    expect(below()).toBe('New Zealand')
    await leave()
    expect(stored).toEqual(['NZ'])
  })

  it('a code typed in full is stored on Enter or on leaving, not on the way to a longer search', async () => {
    await (await renderer(long))('NO')
    await type('FInl')
    await leave()
    expect(stored).toEqual([])
    await type('SE')
    expect(stored).toEqual([])
    await enter()
    expect(stored).toEqual(['SE'])
    await type(' FI ')
    await leave()
    expect(stored).toEqual(['SE', 'FI'])
    expect(box().value).toBe('FI')
  })

  it('the stored code typed or picked again changes nothing', async () => {
    await (await renderer(long))('NO')
    await type('NO')
    await leave()
    await type('Norw')
    await pick('NO')
    await leave()
    expect(stored).toEqual([])
    expect(box().value).toBe('NO')
  })

  it('an emptied box removes the code on leaving; emptied and then searched in, it does not', async () => {
    await (await renderer(long))('NO')
    await empty()
    await type('swe')
    await leave()
    expect(stored).toEqual([])
    expect(box().value).toBe('NO')
    await empty()
    await leave()
    expect(stored).toEqual([undefined])
    expect(box().value).toBe('')
    expect(below()).toBeUndefined()
  })

  it('a code typed in full and not yet stored counts as unsaved, and is stored as the page is left', async () => {
    await (await renderer(long))('NO')
    await type('aut')
    expect(unsavedElsewhere.size).toBe(0)
    await type('SE')
    expect([...unsavedElsewhere].some((unsaved) => unsaved())).toBe(true)
    await act(async () => void window.dispatchEvent(new Event('beforeunload')))
    expect(stored).toEqual(['SE'])
    expect(unsavedElsewhere.size).toBe(0)
  })

  it('a field that turns read-only during a search shows its code and stores nothing', async () => {
    const render = await renderer(long)
    await render('NO')
    await type('SE')
    await render('NO', true)
    expect(box().value).toBe('NO')
    await enter()
    await leave()
    expect(stored).toEqual([])
    expect(unsavedElsewhere.size).toBe(0)
  })

  it('a field taken off the page stores an emptied box or a whole code, never a half-typed search', async () => {
    const gone = () => act(async () => root.render(null))
    await (await renderer(long))('NO')
    await type('swe')
    await gone()
    expect(stored).toEqual([])
    await (await renderer(long))('NO')
    await type('SE')
    await gone()
    expect(stored).toEqual(['SE'])
    await (await renderer(long))('NO')
    await empty()
    await gone()
    expect(stored).toEqual(['SE', undefined])
    const render = await renderer(long)
    await render('NO')
    await type('SE')
    await render('NO', true)
    await gone()
    expect(stored).toEqual(['SE', undefined])
    expect(unsavedElsewhere.size).toBe(0)
  })

  it("another person's change during a search is shown, and leaving does not undo it", async () => {
    await (await renderer(long))('NO')
    await empty()
    await act(async () => outside('SE'))
    expect(box().value).toBe('SE')
    await leave()
    expect(stored).toEqual([])
    expect(below()).toBe('Sweden')
  })

  it('a stored code that left the list is shown, also during a search', async () => {
    await (await renderer(long))('XX')
    expect(box().value).toBe('XX')
    expect(below()).toBe('Not in the list')
    await type('aut')
    expect(below()).toBe('XX (not in the list)')
    await leave()
    expect(box().value).toBe('XX')
    expect(stored).toEqual([])
  })
})

describe('a short codelist with levels', () => {
  it('a stored code with codes below it is shown as the pick', async () => {
    await (await renderer(shortTree))('AB')
    expect(select().value).toBe('AB')
    expect(select().selectedOptions[0]!.textContent).toBe('AB — Arts › Music')
    expect([...select().options].map((o) => o.value)).toEqual(['', 'AB', 'AB1', 'AC', 'B'])
    expect(stored).toEqual([])
  })

  it('without such a code, only the lowest level is offered; a code outside the list is shown', async () => {
    await (await renderer(shortTree))('AC')
    expect(select().value).toBe('AC')
    expect([...select().options].map((o) => o.value)).toEqual(['', 'AB1', 'AC', 'B'])
    await act(async () => outside('ZZ'))
    expect(select().value).toBe('ZZ')
    expect(select().selectedOptions[0]!.textContent).toBe('ZZ (not in the list)')
  })
})

it('with no list registered, a stored code is still shown', async () => {
  await (await renderer(null))('NO')
  expect(select().disabled).toBe(true)
  expect(select().textContent).toBe('NO (no codelist registered: demo:list)')
})
