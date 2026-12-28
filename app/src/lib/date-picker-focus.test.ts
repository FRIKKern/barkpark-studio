// The date picker leaves the focus on the control in use. A second Enter on "Go to next year"
// used to land on a day of the calendar and write that day into the document. Only opening the
// calendar and the arrow keys in its grid move the focus to a day. The component itself, mounted
// in happy-dom (as review-picked-zone.test.ts); a press is focus and click, as a key's on a button.
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h, useState} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import type {DateOptions} from '../components/DateTimeInput.tsx'

register('./tsx.hooks.mjs', import.meta.url)
const win = new Window({url: 'http://localhost/'})
const globals = globalThis as Record<string, unknown>
const browser = win as unknown as Record<string, unknown>
for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globals)) globals[name] = browser[name]
}
for (const [name, value] of Object.entries({window: win, document: win.document, localStorage: win.localStorage, IS_REACT_ACT_ENVIRONMENT: true})) {
  Object.defineProperty(globalThis, name, {configurable: true, writable: true, value})
}
after(() => win.happyDOM.close())

const {DateTimeInput} = await import('../components/DateTimeInput.tsx')
const {DocIdContext} = await import('../components/doc-ids.ts')
const {createRoot} = await import('react-dom/client')

/** A field with its calendar open, and every value it wrote. */
async function opened({value: first = '2026-09-06', ...props}: {value?: string; dateOnly?: boolean; min?: Date; options?: DateOptions} = {}) {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const written: unknown[] = []
  function Field() {
    const [value, setValue] = useState<string | undefined>(first)
    return h(DateTimeInput, {id: 'day', dateOnly: true, ...props, value, onChange: (v: unknown) => (written.push(v), setValue(v as string | undefined))})
  }
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}})
  // A field's display zone applies only inside a document.
  const field = props.options?.displayTimeZone ? h(DocIdContext.Provider, {value: 'post-1'}, h(Field)) : h(Field)
  await act(async () => root.render(h(QueryClientProvider, {client}, field)))
  const named = <T extends HTMLElement>(name: string) => {
    const el = host.querySelector<T>(`[aria-label="${name}"]`)
    assert.ok(el, `"${name}" is drawn`)
    return el
  }
  /** Enter or Space on a button: it has the focus, and is clicked. */
  const press = (name: string) => act(async () => (named(name).focus(), named(name).click()))
  /** A key on whatever has the focus; whether the field took it from the browser. */
  const key = async (name: string) => {
    const event = new win.KeyboardEvent('keydown', {key: name, bubbles: true, cancelable: true})
    await act(async () => void document.activeElement!.dispatchEvent(event as unknown as Event))
    return event.defaultPrevented
  }
  const type = async (name: string, text: string) => {
    const input = named<HTMLInputElement>(name)
    await act(async () => {
      Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!.call(input, text)
      input.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
    })
  }
  const focus = () => document.activeElement?.getAttribute('aria-label')
  /** The days Tab can reach. */
  const stops = () => [...host.querySelectorAll<HTMLButtonElement>('.dp-grid button')].filter((b) => b.tabIndex === 0 && !b.disabled).map((b) => b.getAttribute('aria-label'))
  await press('Open calendar')
  return {host, written, named, press, key, type, focus, stops, done: () => act(async () => (root.unmount(), host.remove()))}
}

test('picking the next day keeps the seconds shown in the datetime field', async () => {
  const f = await opened({dateOnly: false, value: '2026-10-13T09:05:07.000Z', options: {timeFormat: 'HH:mm:ss'}})
  await f.key('ArrowRight')
  await f.key('Enter')
  assert.deepEqual(f.written, ['2026-10-14T09:05:07.000Z'])
  await f.done()
})

test('picking a day across the New York clock change keeps the local time, including hidden seconds', async () => {
  const options = {displayTimeZone: 'America/New_York', allowTimeZoneSwitch: false}
  const f = await opened({dateOnly: false, value: '2026-10-31T13:05:07.123Z', options})
  assert.equal(f.named<HTMLInputElement>('Select time').value, '09:05')
  await f.key('ArrowRight')
  await f.key('Enter')
  assert.deepEqual(f.written, ['2026-11-01T14:05:07.123Z'])
  await f.done()
})

test('choosing a new time starts on the minute and the next day keeps that choice', async () => {
  const f = await opened({dateOnly: false, value: new Date(2026, 9, 13, 9, 5, 7).toISOString()})
  await f.type('Select time', '10:20')
  await f.press('Wed Oct 14 2026')
  assert.deepEqual(f.written, [new Date(2026, 9, 13, 10, 20).toISOString(), new Date(2026, 9, 14, 10, 20).toISOString()])
  await f.done()
})

test('next and previous year keep the focus, press after press, and write no date', async () => {
  const f = await opened()
  assert.equal(f.focus(), 'Sun Sep 06 2026', 'opening lands on the selected day')
  await f.press('Go to next year')
  assert.equal(f.focus(), 'Go to next year')
  await f.press('Go to next year')
  assert.equal(f.focus(), 'Go to next year')
  assert.equal(f.named<HTMLInputElement>('Year').value, '2028')
  assert.deepEqual(f.stops(), ['Wed Sep 06 2028'])
  await f.press('Go to previous year')
  assert.equal(f.focus(), 'Go to previous year')
  assert.deepEqual(f.stops(), ['Mon Sep 06 2027'])
  assert.deepEqual(f.written, [])
  await f.done()
})

test('another month keeps the focus on the month, and writes no date', async () => {
  const f = await opened()
  const month = f.named<HTMLSelectElement>('Month')
  await act(async () => {
    month.focus()
    month.value = '9'
    month.dispatchEvent(new win.Event('change', {bubbles: true}) as unknown as Event)
  })
  assert.equal(f.focus(), 'Month')
  assert.deepEqual(f.stops(), ['Tue Oct 06 2026'])
  assert.deepEqual(f.written, [])
  await f.done()
})

test('a year typed to the end keeps the focus in its box; Enter there sends no form and writes no date', async () => {
  const f = await opened()
  f.named('Year').focus()
  for (const text of ['2', '20', '202', '2027']) await f.type('Year', text)
  assert.equal(f.focus(), 'Year')
  assert.equal(f.named<HTMLInputElement>('Year').value, '2027')
  assert.deepEqual(f.stops(), ['Mon Sep 06 2027'])
  // The new task's deadline sits in a form: the browser would send it on an Enter left alone.
  assert.equal(await f.key('Enter'), true)
  assert.equal(f.focus(), 'Year')
  assert.deepEqual(f.written, [])
  await f.done()
})

test('"Set to current time" keeps the focus and writes once', async () => {
  const f = await opened({value: '2026-09-06T09:00:00.000Z', dateOnly: false})
  const now = [...f.host.querySelectorAll<HTMLButtonElement>('.dp-foot button')].find((b) => b.textContent === 'Set to current time')!
  await act(async () => (now.focus(), now.click()))
  assert.equal(document.activeElement, now)
  assert.equal(f.written.length, 1)
  assert.equal(f.stops().length, 1)
  await f.done()
})

test('a click takes the focus where the browser gives a clicked button none (Safari), so Escape still closes', async () => {
  const f = await opened()
  await act(async () => ((document.activeElement as HTMLElement).blur(), f.named('Go to next year').click()))
  assert.equal(f.focus(), 'Go to next year')
  await f.key('Escape')
  assert.equal(f.host.querySelector('.datepicker'), null)
  assert.equal(f.focus(), 'Open calendar')
  assert.deepEqual(f.written, [])
  await f.done()
})

test('arrow keys move the focus day by day, over a month’s end too, and Enter picks that day', async () => {
  // Nov 1 2026 is a Sunday, the grid's first day: October's grid does not have it.
  const f = await opened({value: '2026-11-01'})
  await f.key('ArrowLeft')
  assert.equal(f.focus(), 'Sat Oct 31 2026')
  await f.key('ArrowRight')
  assert.equal(f.focus(), 'Sun Nov 01 2026')
  await f.key('ArrowDown')
  assert.equal(f.focus(), 'Sun Nov 08 2026')
  // After a year change the arrows go on from the day Tab lands on.
  await f.press('Go to next year')
  assert.equal(f.focus(), 'Go to next year')
  f.named('Mon Nov 08 2027').focus()
  await f.key('ArrowRight')
  assert.equal(f.focus(), 'Tue Nov 09 2027')
  assert.deepEqual(f.stops(), ['Tue Nov 09 2027'])
  assert.deepEqual(f.written, [])
  await f.key('Enter')
  assert.deepEqual(f.written, ['2027-11-09'])
  assert.equal(f.focus(), 'Tue Nov 09 2027')
  await f.done()
})

test('Enter picks the day that has the focus, not the one the calendar turned to', async () => {
  // Shift+Tab from Month goes round to the last day of the grid (focus-scope.ts).
  const f = await opened()
  f.named('Sat Oct 03 2026').focus()
  await f.key('Enter')
  assert.deepEqual(f.written, ['2026-10-03'])
  assert.equal(f.focus(), 'Sat Oct 03 2026')
  await f.done()
})

test('back in the month of the earliest day, Tab reaches a day that can be picked', async () => {
  const f = await opened({value: '2026-12-30', min: new Date(2026, 11, 30, 12)})
  assert.deepEqual(f.stops(), ['Wed Dec 30 2026'])
  await f.press('Go to next year')
  assert.deepEqual(f.stops(), ['Tue Dec 28 2027'])
  await f.press('Go to previous year')
  assert.equal(f.focus(), 'Go to previous year')
  assert.deepEqual(f.stops(), ['Wed Dec 30 2026'])
  assert.deepEqual(f.written, [])
  await f.done()
})
