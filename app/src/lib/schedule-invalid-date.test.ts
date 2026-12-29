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
const {MenuPopover} = await import('../components/FocusScopes.tsx')
const {createRoot} = await import('react-dom/client')
const paused = new Date(2027, 1, 5, 9)
const corrected = new Date(2027, 1, 28, 12)
const impossible = 'Feb 31, 2027 12:00'

async function openDialog(t: TestContext, initial?: Date, firstRequest?: Promise<void>) {
  t.mock.timers.enable({apis: ['Date'], now: new Date(2027, 0, 15, 10).getTime()})
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const client = new QueryClient()
  const calls: string[] = []
  const run = async (at: string) => {
    calls.push(at)
    if (calls.length === 1) await firstRequest
  }
  const onClose = t.mock.fn(() => root.render(null))
  const render = (date?: Date) => act(async () => root.render(h(QueryClientProvider, {client}, h(ScheduleDialog, {initial: date, run, onClose}))))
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
  return {host, input, calendar, schedule, calls, render, type, leave, submit, onClose}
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

async function reschedule(t: TestContext) {
  let finish!: () => void
  let refuse!: (error: Error) => void
  const pending = new Promise<void>((resolve, reject) => { finish = resolve; refuse = reject })
  return {...await openDialog(t, paused, pending), finish, refuse}
}

test('while scheduling, the displayed date and time stay at the submitted value until success', async (t) => {
  const f = await reschedule(t)
  await f.submit()
  // The native setter in type() bypasses the browser's read-only check.
  if (!f.input.readOnly) await f.type('Feb 6, 2027 12:00')
  await act(async () => f.calendar.click())
  assert.equal(f.input.value, 'Feb 5, 2027 09:00')
  assert.equal(f.input.readOnly, true)
  assert.equal(f.calendar.disabled, true)
  assert.equal(f.host.querySelector('.datepicker'), null)
  assert.equal(f.host.querySelector('[role="status"]')?.textContent, 'Scheduling…')
  await f.submit()
  assert.deepEqual(f.calls, [paused.toISOString()])
  await act(async () => f.finish())
  assert.equal(f.input.isConnected, false)
})

test('scheduling also locks the time in an already open calendar', async (t) => {
  const f = await reschedule(t)
  await act(async () => f.calendar.click())
  const time = f.host.querySelector<HTMLInputElement>('input[type="time"]')!
  assert.ok(time)
  await f.submit()
  assert.ok(time.closest('fieldset[disabled]'))
  await act(async () => f.finish())
})

test('a refusal keeps the words, returns focus and lets the editor save a corrected time', async (t) => {
  const f = await reschedule(t)
  await f.type('Feb 6, 2027 12:00')
  await act(async () => f.schedule.focus())
  await f.submit()
  assert.ok(f.host.querySelector('.schedule-dialog')!.contains(document.activeElement))
  assert.ok(document.activeElement === f.schedule, 'Schedule still has focus before the refusal')
  await act(async () => f.refuse(new Error('Schedule refused')))
  assert.equal(f.host.querySelector('[role="alert"]')?.textContent, 'Schedule refused')
  assert.equal(f.input.value, 'Feb 6, 2027 12:00')
  assert.equal(f.input.readOnly, false)
  assert.equal(f.calendar.disabled, false)
  assert.ok(document.activeElement === f.input, 'focus returned to the date field')
  await f.type('Feb 28, 2027 12:00')
  await f.submit()
  assert.deepEqual(f.calls, [new Date(2027, 1, 6, 12).toISOString(), corrected.toISOString()])
  assert.equal(f.input.isConnected, false)
})

for (const [name, selector] of [
  ['Cancel', 'footer .btn:not(.btn-primary)'],
  ['Close', 'header [aria-label="Close"]'],
] as const) {
  test(`a delayed refusal keeps focus on ${name} and Enter closes the dialog`, async (t) => {
    const f = await reschedule(t)
    await act(async () => f.schedule.focus())
    await f.submit()
    assert.ok(f.schedule.disabled)
    const button = f.host.querySelector<HTMLButtonElement>(selector)!
    await act(async () => button.focus())
    assert.ok(document.activeElement === button)
    await act(async () => f.refuse(new Error('Schedule refused')))
    assert.equal(f.host.querySelector('[role="alert"]')?.textContent, 'Schedule refused')
    assert.ok(document.activeElement === button, `refusal took focus from ${name}`)
    await act(async () => {
      // Happy DOM dispatches Enter but leaves the button's default activation to us.
      const enter = new win.KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true})
      if (button.dispatchEvent(enter as unknown as Event) && document.activeElement === button) button.click()
    })
    assert.equal(f.onClose.mock.callCount(), 1)
    assert.equal(f.input.isConnected, false)
    assert.deepEqual(f.calls, [paused.toISOString()])
  })
}

test('a refusal returns focus when disabling Schedule left focus on the page body', async (t) => {
  const f = await reschedule(t)
  await act(async () => f.schedule.focus())
  // Happy DOM does not blur a button automatically when React disables it.
  await act(async () => { f.schedule.click(); f.schedule.blur() })
  assert.ok(document.activeElement === document.body)
  await act(async () => f.refuse(new Error('Schedule refused')))
  assert.ok(document.activeElement === f.input)
})

test('a refusal leaves focus in the document footer menu opened while waiting', async (t) => {
  const f = await reschedule(t)
  await act(async () => f.schedule.focus())
  await f.submit()
  const footer = document.body.appendChild(document.createElement('footer'))
  const root = createRoot(footer)
  t.after(async () => { await act(async () => root.unmount()); footer.remove() })
  await act(async () => root.render(h(MenuPopover, {onClose() {}, children: h('button', {role: 'menuitem'}, 'Duplicate')})))
  const item = footer.querySelector('[role="menuitem"]')!
  assert.ok(document.activeElement === item)
  await act(async () => f.refuse(new Error('Schedule refused')))
  assert.equal(f.host.querySelector('[role="alert"]')?.textContent, 'Schedule refused')
  assert.ok(document.activeElement === item, 'the refusal took focus from the footer menu')
})

test('Cancel dismisses the pending dialog and a late success leaves the reopened dialog alone', async (t) => {
  const f = await reschedule(t)
  await f.submit()
  await act(async () => f.host.querySelector<HTMLButtonElement>('footer .btn:not(.btn-primary)')!.click())
  assert.equal(f.input.isConnected, false)
  await f.render(corrected)
  const reopened = f.host.querySelector<HTMLInputElement>('#schedule-at')!
  assert.ok(reopened !== f.input && document.activeElement === reopened)
  await act(async () => f.finish())
  assert.ok(reopened.isConnected && document.activeElement === reopened)
  assert.equal(reopened.value, 'Feb 28, 2027 12:00')
  assert.equal(f.onClose.mock.callCount(), 1, 'a late success cannot close a newly opened dialog')
  assert.deepEqual(f.calls, [paused.toISOString()])
})
