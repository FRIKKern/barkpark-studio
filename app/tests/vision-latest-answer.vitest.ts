// @vitest-environment happy-dom
import {act, createElement} from 'react'
import {createRoot} from 'react-dom/client'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {LocaleProvider} from '../src/lib/i18n'
import type {VisionResult} from '../src/lib/vision'

// J37: Ctrl+Enter runs a query while another is still under way. Only the newest run shows its
// result, ends "busy" and is read out, whichever answer comes first. The real Vision; its server
// calls are stubbed and the code editor is a stand-in that calls back as CodeMirror's does.
type Editor = {onChange: (text: string) => void; onRun: (text: string) => void}
const {runVisionQuery, listen, announce, editors} = vi.hoisted(() => ({
  runVisionQuery: vi.fn(),
  listen: vi.fn(),
  announce: vi.fn(),
  editors: {} as Record<string, Editor>,
}))
vi.mock('../src/server/barkpark', () => ({workspaceLocale: vi.fn()}))
vi.mock('../src/lib/vision', () => ({PERSPECTIVES: ['raw', 'published', 'drafts'], runVisionQuery}))
vi.mock('../src/lib/vision-listen', () => ({LISTEN_KEEP: 50, listen}))
vi.mock('../src/lib/announce', () => ({announce}))
vi.mock('../src/lib/prefs', () => ({deletePref: vi.fn(), getPref: vi.fn(), prefsOnServer: vi.fn(), putPref: vi.fn()}))
vi.mock('../src/lib/vision-shared', () => ({SHARED_TYPE: 'studioVisionQuery', deleteSharedQuery: vi.fn(), listSharedQueries: vi.fn(), shareQuery: vi.fn(), updateSharedQuery: vi.fn()}))
vi.mock('../src/lib/session', () => ({meQuery: {queryKey: ['me'], queryFn: async () => ({boundDataset: null})}}))
vi.mock('../src/lib/scope-switch', () => ({
  currentScopeQuery: {queryKey: ['scope'], queryFn: async () => ({workspace: 'w', project: 'p'})},
  scopeOptionsQuery: () => ({queryKey: ['scope-options'], queryFn: async () => ({datasets: [{slug: 'lane-a', name: 'lane-a'}, {slug: 'lane-b', name: 'lane-b'}]})}),
}))
vi.mock('../src/components/Presence', () => ({ActorAvatar: () => null}))
vi.mock('../src/components/VisionEditor', () => ({
  default: ({id, onChange, onRun}: Editor & {id: string}) => ((editors[id] = {onChange, onRun}), null),
}))
const {Vision} = await import('../src/components/Vision')

type Sent = {query: string; perspective: string; dataset: string; params: string; version: string}
type Run = {sent: Sent; answer: (r: VisionResult) => void; fail: (e: Error) => void}
const FIRST = '*[_id == "first"]'
const SECOND = '*[_id == "second"]'
const found = (id: string, ms: number): VisionResult => ({ok: true, status: 200, url: `/${id}`, ms, body: JSON.stringify({query: '', result: [{_id: id}], ms}), groq: true})

let node: HTMLDivElement
let root: ReturnType<typeof createRoot>
let qc: QueryClient
let runs: Run[]
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  localStorage.clear()
  // The saved queries are a panel of their own: hidden, as its › hides it.
  localStorage.setItem('bp-vision-saved', 'off')
  runs = []
  runVisionQuery.mockImplementation(({data}: {data: Sent}) => new Promise<VisionResult>((answer, fail) => runs.push({sent: {...data}, answer, fail})))
  listen.mockImplementation((_q: Sent, signal: AbortSignal, _onMutation: unknown, onOpen: () => void) => {
    onOpen()
    return new Promise<undefined>((resolve) => signal.addEventListener('abort', () => resolve(undefined)))
  })
  qc = new QueryClient({defaultOptions: {queries: {retry: false, gcTime: Infinity}}})
  node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
})
afterEach(() => {
  act(() => root.unmount())
  node.remove()
  qc.clear()
  localStorage.clear()
  vi.unstubAllGlobals()
})

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 5))))
async function open() {
  await act(async () => root.render(createElement(QueryClientProvider, {client: qc, children: createElement(LocaleProvider, {data: {locale: 'en'}, children: createElement(Vision, {dataset: 'lane-a'})})})))
  await vi.waitFor(async () => {
    await settle()
    expect(editors['vision-query']).toBeDefined()
    expect(selects()[0]!.disabled).toBe(false)
  })
}
/** Types the query and presses Ctrl+Enter in the editor. */
async function ctrlEnter(query: string) {
  await act(async () => editors['vision-query']!.onChange(query))
  await act(async () => editors['vision-query']!.onRun(query))
}
async function answered(run: Run, r: VisionResult) {
  await act(async () => run.answer(r))
  await settle()
}
async function failed(run: Run, message: string) {
  await act(async () => run.fail(new Error(message)))
  await settle()
}
async function pick(select: HTMLSelectElement, value: string) {
  await act(async () => {
    select.value = value
    select.dispatchEvent(new Event('change', {bubbles: true}))
  })
}
async function press(label: string) {
  const button = [...node.querySelectorAll<HTMLButtonElement>('.vision-actions button')].find((b) => b.textContent?.trim() === label)
  expect(button, label).toBeDefined()
  await act(async () => button!.click())
  await settle()
}
/** Dataset, API version and Perspective, in the page's order. */
const selects = () => [...node.querySelectorAll<HTMLSelectElement>('.vision-top select')]
const busy = () => node.querySelector('.vision-result')!.getAttribute('aria-busy') === 'true'
const shown = () => node.querySelector('.vision-out')?.textContent ?? null
const url = () => node.querySelector<HTMLInputElement>('#vision-url')?.value ?? null
const foot = () => node.querySelector('.vision-foot')!.textContent
const said = () => announce.mock.calls.map(([text]) => text as string)

describe('Vision shows the newest run', () => {
  it('keeps the second answer when the first one comes last', async () => {
    await open()
    await ctrlEnter(FIRST)
    await ctrlEnter(SECOND)
    expect(runs.map((r) => r.sent.query)).toEqual([FIRST, SECOND])
    expect(busy()).toBe(true)
    await answered(runs[1]!, found('second', 20))
    expect(shown()).toContain('second')
    expect(busy()).toBe(false)
    await answered(runs[0]!, found('first', 900))
    expect(shown()).toContain('second')
    expect(shown()).not.toContain('first')
    expect(url()).toBe('/second')
    expect(foot()).toContain('Execution: 20ms')
    expect(busy()).toBe(false)
    expect(said()).toEqual(['1 result in 20 ms'])
  })

  it('stays busy until the second answer when the first one comes first', async () => {
    await open()
    await ctrlEnter(FIRST)
    await ctrlEnter(SECOND)
    await answered(runs[0]!, found('first', 900))
    expect(busy()).toBe(true)
    expect(shown()).toBeNull()
    expect(said()).toEqual([])
    await answered(runs[1]!, found('second', 20))
    expect(busy()).toBe(false)
    expect(shown()).toContain('second')
    expect(said()).toEqual(['1 result in 20 ms'])
  })

  it('does not put a failure of the first over the answer of the second', async () => {
    await open()
    await ctrlEnter(FIRST)
    await ctrlEnter(SECOND)
    await answered(runs[1]!, found('second', 20))
    await failed(runs[0]!, 'The connection was lost')
    expect(node.querySelector('[role="alert"]')).toBeNull()
    expect(shown()).toContain('second')
    expect(said()).toEqual(['1 result in 20 ms'])
  })

  it('shows and says a failure of the second, and the first does not hide it', async () => {
    await open()
    await ctrlEnter(FIRST)
    await ctrlEnter(SECOND)
    await failed(runs[1]!, 'The connection was lost')
    expect(busy()).toBe(false)
    await answered(runs[0]!, found('first', 900))
    expect(node.querySelector('[role="alert"]')?.textContent).toBe('The connection was lost')
    expect(shown()).toBeNull()
    expect(said()).toEqual(['Query failed: The connection was lost'])
  })

  it('keeps the answer for the new dataset, version and perspective', async () => {
    await open()
    await ctrlEnter(FIRST)
    const [dataset, version, perspective] = selects()
    await pick(dataset!, 'lane-b')
    await pick(version!, 'v2021-03-25')
    await pick(perspective!, 'published')
    await ctrlEnter(FIRST)
    expect(runs[0]!.sent).toMatchObject({dataset: 'lane-a', perspective: 'drafts'})
    expect(runs[1]!.sent).toMatchObject({dataset: 'lane-b', version: 'v2021-03-25', perspective: 'published'})
    await answered(runs[1]!, found('in-lane-b', 20))
    await answered(runs[0]!, found('in-lane-a', 900))
    expect(shown()).toContain('in-lane-b')
    expect(url()).toBe('/in-lane-b')
    expect(said()).toEqual(['1 result in 20 ms'])
  })

  it('still shows the run under way when only the dataset changed, with no new run', async () => {
    await open()
    await ctrlEnter(FIRST)
    await pick(selects()[0]!, 'lane-b')
    expect(busy()).toBe(true)
    await answered(runs[0]!, found('first', 900))
    expect(shown()).toContain('first')
    expect(busy()).toBe(false)
    expect(said()).toEqual(['1 result in 900 ms'])
  })

  it('drops the answer of a run that Listen took over from, also after Stop', async () => {
    await open()
    await ctrlEnter(FIRST)
    await press('Listen')
    expect(busy()).toBe(false)
    await answered(runs[0]!, found('first', 900))
    expect(node.textContent).toContain('Listening for changes…')
    expect(url()).toBeNull()
    expect(foot()).toContain('Execution: n/a')
    expect(said()).toEqual([])
    await press('Stop')
    expect(shown()).toBeNull()
    expect(busy()).toBe(false)
  })

  it('stays busy for a run started from Listen when an older answer comes', async () => {
    await open()
    await ctrlEnter(FIRST)
    await press('Listen')
    await ctrlEnter(SECOND)
    expect((listen.mock.calls[0]![1] as AbortSignal).aborted).toBe(true)
    await answered(runs[0]!, found('first', 900))
    expect(busy()).toBe(true)
    expect(shown()).toBeNull()
    await answered(runs[1]!, found('second', 20))
    expect(shown()).toContain('second')
    expect(busy()).toBe(false)
    expect(said()).toEqual(['1 result in 20 ms'])
  })

  it('does not let the quiet run on open cover the first one asked for', async () => {
    localStorage.setItem('bp-vision', JSON.stringify({query: FIRST, params: '', perspective: 'drafts', dataset: 'lane-a', ran: FIRST}))
    await open()
    expect(runs.map((r) => r.sent.query)).toEqual([FIRST])
    await ctrlEnter(SECOND)
    await answered(runs[0]!, found('first', 900))
    expect(busy()).toBe(true)
    expect(shown()).toBeNull()
    await answered(runs[1]!, found('second', 20))
    expect(shown()).toContain('second')
    expect(said()).toEqual(['1 result in 20 ms'])
  })

  it('says nothing once Vision is left', async () => {
    await open()
    await ctrlEnter(FIRST)
    await act(async () => root.unmount())
    await answered(runs[0]!, found('first', 900))
    expect(said()).toEqual([])
  })
})
