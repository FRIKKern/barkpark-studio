import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h, type ReactElement} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'

// Review changes shows a datetime on the clock its input shows: when the editor picked another zone
// for the field (FieldZone's per-editor pick), both read in that zone, not the field's displayTimeZone.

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
const {ChangeView} = await import('../components/ReviewChanges.tsx')
const {DocIdContext} = await import('../components/doc-ids.ts')
const {zoneKey, zoneScope} = await import('./field-zone.ts')
const {createRoot} = await import('react-dom/client')

const ID = 'post-1'
const AT = '2026-07-01T13:00:00.000Z'

async function render(el: ReactElement) {
  const host = document.createElement('div')
  document.body.append(host)
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}})
  const root = createRoot(host)
  await act(async () => root.render(h(QueryClientProvider, {client}, el)))
  return {host, unmount: () => act(() => root.unmount())}
}

async function bothSides(field: {name: string; type: string; options: Record<string, unknown>}) {
  const input = await render(h(DocIdContext.Provider, {value: ID}, h(DateTimeInput, {id: field.name, value: AT, onChange: () => {}, options: field.options})))
  const shown = (input.host.querySelector('input') as unknown as HTMLInputElement).value
  // Review changes renders beside the form, outside its DocIdContext: it is handed the draft's id.
  const review = await render(h(ChangeView, {change: {field, before: undefined, after: AT, authors: []}, docId: `drafts.${ID}`} as never))
  const reviewed = review.host.querySelector('ins')?.textContent ?? ''
  await input.unmount()
  await review.unmount()
  return {shown, reviewed}
}

test('review changes: a datetime reads in the zone the editor picked, as its input shows it', async () => {
  const field = {name: 'publishAt', type: 'datetime', options: {displayTimeZone: 'America/New_York'}}
  localStorage.setItem(zoneKey(zoneScope(ID, field.name, true)), JSON.stringify('Asia/Tokyo'))
  try {
    const {shown, reviewed} = await bothSides(field)
    assert.equal(shown, '2026-07-01 22:00')
    assert.ok(reviewed.startsWith(shown), `review "${reviewed}" vs input "${shown}"`)
  } finally {
    localStorage.clear()
  }
})

test('review changes: with no pick, review and input both read in the field displayTimeZone', async () => {
  const field = {name: 'startsAt', type: 'datetime', options: {displayTimeZone: 'America/New_York'}}
  const {shown, reviewed} = await bothSides(field)
  assert.equal(shown, '2026-07-01 09:00')
  assert.ok(reviewed.startsWith(shown), `review "${reviewed}" vs input "${shown}"`)
})

test('review changes: switching off, an old pick counts for neither', async () => {
  const field = {name: 'endsAt', type: 'datetime', options: {displayTimeZone: 'America/New_York', allowTimeZoneSwitch: false}}
  localStorage.setItem(zoneKey(zoneScope(ID, field.name, true)), JSON.stringify('Asia/Tokyo'))
  localStorage.setItem(zoneKey(zoneScope(ID, field.name, false)), JSON.stringify('Asia/Tokyo'))
  try {
    const {shown, reviewed} = await bothSides(field)
    assert.equal(shown, '2026-07-01 09:00')
    assert.ok(reviewed.startsWith(shown), `review "${reviewed}" vs input "${shown}"`)
  } finally {
    localStorage.clear()
  }
})
