import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test, type TestContext} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'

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

const {ScheduleDialog} = await import('../components/ScheduleDialog.tsx')
const {createRoot} = await import('react-dom/client')
const paused = new Date(2027, 1, 5, 9)
const corrected = new Date(2027, 1, 28, 12)
const impossible = 'Feb 31, 2027 12:00'

async function openDialog(t: TestContext, initial?: Date) {
  t.mock.timers.enable({apis: ['Date'], now: new Date(2027, 0, 15, 10).getTime()})
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const client = new QueryClient()
  const calls: string[] = []
  const run = async (at: string) => { calls.push(at) }
  const render = (date?: Date) => act(async () => root.render(h(QueryClientProvider, {client}, h(ScheduleDialog, {initial: date, run, onClose: () => {}}))))
  t.after(async () => {
    await act(async () => root.unmount())
    host.remove()
    client.clear()
  })
  await render(initial)
  const input = host.querySelector<HTMLInputElement>('#schedule-at')!
  const calendar = host.querySelector<HTMLButtonElement>('[aria-label="Open calendar"]')!
  const schedule = host.querySelector<HTMLButtonElement>('footer .btn-primary')!
  const type = (text: string) => act(async () => {
    input.focus()
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
  })
  // The calendar button is the next Tab stop.
  const leave = () => act(async () => calendar.focus())
  const submit = () => act(async () => schedule.click())
  return {host, input, calendar, schedule, calls, render, type, leave, submit}
}

test('an impossible day cannot resume a paused schedule at its old time', async (t) => {
  const f = await openDialog(t, paused)
  assert.equal(f.input.value, 'Feb 5, 2027 09:00')
  assert.equal(f.schedule.disabled, false)
  await f.type(impossible)
  await f.leave()
  assert.equal(f.input.value, impossible)
  assert.equal(f.input.getAttribute('aria-invalid'), 'true')
  assert.equal(f.schedule.disabled, true)
  await f.submit()
  assert.deepEqual(f.calls, [])

  await f.type('Feb 28, 2027 12:00')
  await f.leave()
  assert.equal(f.input.hasAttribute('aria-invalid'), false)
  assert.equal(f.schedule.disabled, false)
  await f.submit()
  assert.deepEqual(f.calls, [corrected.toISOString()])
})

test('while typing, a redraw keeps the invalid edit and undo restores the original time', async (t) => {
  const f = await openDialog(t, paused)
  const original = f.input.value
  await f.type(impossible)
  await f.render(corrected)
  assert.equal(document.activeElement, f.input)
  assert.equal(f.input.value, impossible)
  assert.equal(f.schedule.disabled, true)
  await f.type(original)
  await f.leave()
  assert.equal(f.schedule.disabled, false)
  await f.submit()
  assert.deepEqual(f.calls, [paused.toISOString()])
})

test('a click without blur uses the corrected time even with the field still focused', async (t) => {
  const f = await openDialog(t, paused)
  await f.type(impossible)
  await f.type('Feb 28, 2027 12:00')
  assert.equal(document.activeElement, f.input)
  await f.submit()
  assert.deepEqual(f.calls, [corrected.toISOString()])
})

test('picking a day replaces invalid text and keeps the paused time of day', async (t) => {
  const f = await openDialog(t, paused)
  await f.type(impossible)
  await f.leave()
  await act(async () => f.calendar.click())
  await act(async () => f.host.querySelector<HTMLButtonElement>('[aria-label="Sun Feb 28 2027"]')!.click())
  assert.equal(f.input.value, 'Feb 28, 2027 09:00')
  await f.submit()
  assert.deepEqual(f.calls, [new Date(2027, 1, 28, 9).toISOString()])
})

test('a new schedule requires a future date and accepts it on Enter', async (t) => {
  const f = await openDialog(t)
  assert.equal(f.schedule.disabled, true)
  for (const text of ['Jan 14, 2027 09:00', '', 'Feb 28, 2027 12:00']) {
    await f.type(text)
    await act(async () => void f.input.dispatchEvent(new win.KeyboardEvent('keydown', {key: 'Enter', bubbles: true}) as unknown as Event))
    assert.equal(f.schedule.disabled, text !== 'Feb 28, 2027 12:00')
  }
  assert.deepEqual(f.calls, [])
  await f.submit()
  assert.deepEqual(f.calls, [corrected.toISOString()])
})
