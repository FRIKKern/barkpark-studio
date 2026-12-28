// The Enter that accepts an input method's word (Japanese, Chinese, Korean) is the input method's:
// the fields below never search, replace, pick, save or close on it. The next Enter does, as before.
// The real components, mounted in happy-dom (as pane-keys.test.ts).
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {Window} from 'happy-dom'
import {act, createElement as h, useState, type KeyboardEvent, type ReactNode} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import type {FindCanvas} from '../components/FindBar.tsx'
import type {Doc, Schema} from './data.ts'
import {parsePanes} from './panes.ts'

register('./tsx.hooks.mjs', import.meta.url)
// Shared sign-in: Vision's saved queries stay in this browser (lib/prefs-scope.ts), so no server is asked.
const PREFS = 'const no = async () => null; export {no as getPref, no as putPref, no as deletePref}; export const prefsOnServer = async () => false'
register(`data:text/javascript,${encodeURIComponent(`export const resolve = (name, context, next) => name.endsWith('/lib/prefs') ? {url: ${JSON.stringify(`data:text/javascript,${encodeURIComponent(PREFS)}`)}, shortCircuit: true} : next(name, context)`)}`)
const win = new Window({url: 'http://localhost/structure/post', settings: {disableIframePageLoading: true}})
const globals = globalThis as Record<string, unknown>
for (const name of Object.getOwnPropertyNames(win)) {
  if (!(name in globals)) globals[name] = (win as unknown as Record<string, unknown>)[name]
}
class Quiet extends EventTarget { close() {} }
const offline = async () => { throw new Error('no network in this test') }
for (const [name, value] of Object.entries({window: win, document: win.document, location: win.location, localStorage: win.localStorage, CSS: win.CSS, getSelection: win.getSelection, requestAnimationFrame: (frame: FrameRequestCallback) => win.setTimeout(() => frame(win.performance.now()), 16), cancelAnimationFrame: win.clearTimeout, EventSource: Quiet, fetch: offline, BroadcastChannel: undefined, IS_REACT_ACT_ENVIRONMENT: true})) {
  Object.defineProperty(globalThis, name, {configurable: true, writable: true, value})
}
Object.defineProperty(win.HTMLElement.prototype, 'clientWidth', {configurable: true, get: () => 1400})
const interval = globalThis.setInterval
// The studio's page-wide clock should not keep the test process alive.
globalThis.setInterval = ((...args: Parameters<typeof interval>) => interval(...args).unref()) as typeof interval
after(() => win.happyDOM.close())

const {FindBar} = await import('../components/FindBar.tsx')
const {GlobalSearch} = await import('../components/Search.tsx')
const {DescriptionBox} = await import('../components/TaskFields.tsx')
const {Vision} = await import('../components/Vision.tsx')
const {Structure} = await import('../components/Structure.tsx')
const {BodyToolbar} = await import('../components/BodyToolbar.tsx')
const {RefSearch} = await import('../components/RefInput.tsx')
const {InsertMenu} = await import('../components/InsertMenu.tsx')
const {NewDocMenu} = await import('../components/NewDocMenu.tsx')
const {ArrayTree} = await import('../components/ArrayTree.tsx')
const {SearchFilters} = await import('../components/SearchFilters.tsx')
const {ZoneDialog} = await import('../components/ZoneDialog.tsx')
const {DateTimeInput} = await import('../components/DateTimeInput.tsx')
const {ColorInput} = await import('../components/NativeInputs.tsx')
const {Presentation} = await import('../components/Presentation.tsx')
const {TableInput} = await import('../components/TableInput.tsx')
const {deskQuery, listQuery, schemasQuery, textSearchQuery} = await import('./data.ts')
const {toRefFilter} = await import('./search-filters.ts')
const {peopleQuery} = await import('./people.ts')
const {meQuery} = await import('./session.ts')
const {readLocalQueries, writeLocalQueries} = await import('./vision-queries.ts')
const {createRoot} = await import('react-dom/client')

type Box = HTMLInputElement | HTMLTextAreaElement
type Press = {isComposing?: boolean; keyCode?: number; ctrlKey?: boolean}
const WORD = '日本'
const schema: Schema = {name: 'post', title: 'Post', fields: [{name: 'title', title: 'Title', type: 'string'}]}
const doc: Doc = {_id: 'p1', _publishedId: 'p1', _type: 'post', _rev: 'r1', _draft: false, _hasPublished: true, _updatedAt: '', title: '日本語'}
const wait = (ms: number) => act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))))

/** Mounts `ui` inside a parent that hears every Enter nobody took, as the document pane does for a plugin's shortcut. */
async function mount(ui: ReactNode) {
  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  qc.setQueryData(schemasQuery.queryKey, [schema])
  qc.setQueryData(deskQuery.queryKey, null)
  qc.setQueryData(meQuery.queryKey, {email: 'me@example.test', canWrite: true, canPublish: true, signIn: 'shared'} as never)
  qc.setQueryData(peopleQuery.queryKey, {people: ['kari@example.test'], names: {}} as never)
  qc.setQueryData(listQuery('post').queryKey, {docs: [doc], hasMore: false} as never)
  qc.setQueryData(textSearchQuery(WORD, [{type: 'post', filter: toRefFilter(schema, [], new Map())!}], '_score:desc', 50).queryKey, [doc])
  const router = createRouter({routeTree: createRootRoute({}), context: {queryClient: qc, scope: {current: null}}, history: createMemoryHistory({initialEntries: ['/start']})})
  await router.load()
  let at = ''
  router.navigate = async (to) => void (at = String(to.href))
  const el = document.createElement('div')
  document.body.append(el)
  const root = createRoot(el)
  let unhandled = 0
  const onKeyDown = (e: KeyboardEvent) => void (e.key === 'Enter' && !e.defaultPrevented && unhandled++)
  await act(async () => root.render(h(QueryClientProvider, {client: qc}, h(RouterContextProvider, {router} as never, h('div', {onKeyDown}, ui)))))
  await wait(20)
  return {
    find: <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector) ?? assert.fail(`no ${selector} on the page`),
    unhandled: () => unhandled,
    /** Where the studio went; '' while it stays. */
    at: () => at,
    done: async () => { await act(async () => root.unmount()); el.remove(); qc.clear() },
  }
}
type Page = Awaited<ReturnType<typeof mount>>

const click = (el: HTMLElement) => act(async () => el.click())
const type = async (box: Box, text: string) => {
  await act(async () => {
    box.focus()
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), 'value')!.set!.call(box, text)
    if (box.type !== 'number') box.setSelectionRange(text.length, text.length)
    box.dispatchEvent(new win.Event('input', {bubbles: true}) as unknown as Event)
  })
  await wait(200) // the searches wait for a pause in the typing
}
const press = async (box: Box, key: string, init: Press) => {
  const e = new win.KeyboardEvent('keydown', {key, code: key, bubbles: true, cancelable: true, ...init})
  await act(async () => void box.dispatchEvent(e as unknown as Event))
  await wait(20)
  return e.defaultPrevented
}
/** Presses Enter; true when the field took the key from the browser. */
const enter = (box: Box, init: Press = {}) => press(box, 'Enter', {keyCode: 13, ...init})
/** Down in the input method's own list of words: it reaches the field too, and lights its first choice. */
const down = (box: Box) => press(box, 'ArrowDown', {isComposing: true, keyCode: 229})

const finder = async () => {
  const calls: string[] = []
  const state = {count: 2, index: 0}
  const canvas = {
    findSet: () => state,
    findState: () => state,
    findNext: () => (calls.push('next'), state),
    findPrev: () => (calls.push('previous'), state),
    replaceCurrent: (text: string) => (calls.push(`replace with ${text}`), state),
    replaceAll: (text: string) => (calls.push(`replace all with ${text}`), {...state, replaced: 2}),
  } as unknown as FindCanvas
  const page = await mount(h(FindBar, {canvas: () => canvas, opened: {focus: 'find', at: 0}, onClose: () => {}, editable: true}))
  return {page, calls}
}
const list = <T,>(calls: T[]) => () => [...calls]

/** The rich text toolbar over a canvas that writes down what it links to. */
const toolbar = async (annotation: string, tool: string) => {
  const calls: unknown[] = []
  const Canvas = class extends win.HTMLElement {
    wikilinkSource = async () => [{title: '日本語', id: 'p1', type: 'post'}]
    can() { return true }
    state() { return {marks: [], blockStyle: null, list: null, link: null} }
    run(_: string, _args: object) { return false }
  }
  if (!win.customElements.get('bp-paper-canvas')) win.customElements.define('bp-paper-canvas', Canvas as never)
  const host = {current: null as HTMLElement | null}
  const page = await mount(h('div', {ref: host, className: 'body-canvas'}, h('bp-paper-canvas', {tabIndex: 0}), h(BodyToolbar, {host, vocabulary: {annotations: [{name: annotation}]}})))
  Object.assign(page.find('bp-paper-canvas'), {run: (_: string, args: {docId?: string; href?: string}) => (calls.push(args.docId ?? args.href), true)})
  await act(async () => page.find('bp-paper-canvas').focus())
  await click(page.find(`[aria-label="${tool}"]`))
  return {page, calls}
}

/** A table of two rows and one column, in a document's pane (its dialogs are drawn there). */
const table = async () => {
  let rows: unknown[] = []
  const Table = () => {
    const [value, setValue] = useState<unknown>({_type: 'table', rows: ['a', 'b'].map((_key) => ({_type: 'tableRow', _key, cells: [_key]}))})
    rows = (value as {rows: unknown[]}).rows
    return h('div', {className: 'pane doc'}, h(TableInput, {id: 'table', field: {name: 'table', type: 'composite', namedType: 'table'}, value, onChange: setValue}))
  }
  return {page: await mount(h(Table)), rows: () => rows.length}
}

/** Each place: the field with a word typed into it, what it has done so far, and what Enter does. */
const PLACES: {where: string; name: string; open: () => Promise<{page: Page; box: Box; did: () => unknown}>; before: unknown; then: unknown; press?: Press; /** These never took the key from the browser. */ leaves?: true}[] = [
  {
    where: 'Find', name: 'goes to no other match',
    open: async () => {
      const {page, calls} = await finder()
      const box = page.find<Box>('[aria-label="Find"]')
      await type(box, WORD)
      return {page, box, did: list(calls)}
    },
    before: [],
    then: ['next'],
  },
  {
    where: 'Replace with', name: 'replaces nothing',
    open: async () => {
      const {page, calls} = await finder()
      const box = page.find<Box>('[aria-label="Replace with"]')
      await type(box, WORD)
      return {page, box, did: list(calls)}
    },
    before: [],
    then: [`replace with ${WORD}`],
  },
  {
    where: 'Replace with, Ctrl held', name: 'replaces nothing anywhere',
    open: async () => {
      const {page, calls} = await finder()
      const box = page.find<Box>('[aria-label="Replace with"]')
      await type(box, WORD)
      return {page, box, did: list(calls)}
    },
    press: {ctrlKey: true},
    before: [],
    then: [`replace all with ${WORD}`],
  },
  {
    where: 'the global search', name: 'opens no document',
    open: async () => {
      const page = await mount(h(GlobalSearch))
      await click(page.find('.nav-search'))
      const box = page.find<Box>('.search-dialog input[role="combobox"]')
      await type(box, WORD)
      return {page, box, did: () => ({at: page.at(), open: !!document.querySelector('.search-dialog')})}
    },
    before: {at: '', open: true},
    then: {at: '/structure/post;p1', open: false},
  },
  {
    where: "a task's description", name: 'picks nobody from the list of users',
    open: async () => {
      let text = ''
      const Task = () => {
        const [value, setValue] = useState('')
        text = value
        return h(DescriptionBox, {value, onChange: setValue, rows: 3})
      }
      const page = await mount(h(Task))
      const box = page.find<Box>('textarea')
      await type(box, '@ka')
      return {page, box, did: () => text}
    },
    before: '@ka',
    then: '@kari@example.test ',
  },
  {
    where: "a saved query's title in Vision", name: 'is not saved',
    open: async () => {
      writeLocalQueries([{key: 'q1', title: 'Posts', query: '*[]', params: '{}', perspective: 'drafts', savedAt: '2026-01-01T00:00:00Z'} as never])
      const page = await mount(h(Vision, {dataset: 'production'}))
      await click(page.find('.vision-saved-title'))
      const box = page.find<Box>('.vision-saved-head input')
      await type(box, WORD)
      return {page, box, did: () => ({title: (readLocalQueries() as {queries: {title: string}[]}).queries[0]!.title, editing: !!document.querySelector('.vision-saved-head input')})}
    },
    leaves: true,
    before: {title: 'Posts', editing: true},
    then: {title: WORD, editing: false},
  },
  {
    where: 'the search in a document list', name: 'opens no document',
    open: async () => {
      const page = await mount(h(Structure, {panes: parsePanes('post'), widthHint: 1400}))
      const box = page.find<Box>('input[aria-label="Search list"]')
      await type(box, WORD)
      return {page, box, did: page.at}
    },
    before: '',
    then: '/structure/post;p1',
  },
  {
    where: 'the search for an internal link', name: 'links to nothing',
    open: async () => {
      const {page, calls} = await toolbar('internalLink', 'Internal link')
      const box = page.find<Box>('.body-doclink input')
      await type(box, WORD)
      return {page, box, did: list(calls)}
    },
    before: [],
    then: ['p1'],
  },
  {
    where: "a link's address", name: 'is not set',
    open: async () => {
      const {page, calls} = await toolbar('link', 'Link')
      const box = page.find<Box>('.body-link input')
      await type(box, `https://example.test/${WORD}`)
      return {page, box, did: () => ({calls: [...calls], open: !!document.querySelector('.body-link input')})}
    },
    before: {calls: [], open: true},
    then: {calls: [`https://example.test/${WORD}`], open: false},
  },
  {
    where: 'the search in a reference field', name: 'picks no document',
    open: async () => {
      const calls: string[] = []
      const page = await mount(h(RefSearch, {id: 'ref', types: ['post'], onPick: (id: string) => void calls.push(id), onCreate: () => {}}))
      const box = page.find<Box>('#ref')
      await type(box, WORD)
      await down(box)
      return {page, box, did: list(calls)}
    },
    before: [],
    then: ['p1'],
  },
  {
    where: "the search in a list's insert menu", name: 'adds nothing',
    open: async () => {
      const calls: string[] = []
      const page = await mount(h(InsertMenu, {choices: [{value: 'quote', title: '日本語'}], setup: {filter: true, groups: [], views: ['list'], showIcons: false}, pick: (value: string) => void calls.push(value)}))
      const box = page.find<Box>('.insert-menu input')
      await type(box, WORD)
      return {page, box, did: list(calls)}
    },
    before: [],
    then: ['quote'],
  },
  {
    where: 'the search for a type of new document', name: 'creates nothing',
    open: async () => {
      const page = await mount(h(NewDocMenu))
      await click(page.find('.new-doc button'))
      const box = page.find<Box>('.new-doc-popover input')
      await type(box, 'po')
      await down(box)
      return {page, box, did: () => ({created: page.at().startsWith('/structure/post;'), open: !!document.querySelector('.new-doc-popover')})}
    },
    before: {created: false, open: true},
    then: {created: true, open: false},
  },
  {
    where: "the search in a list's items", name: 'opens no item',
    open: async () => {
      const calls: string[] = []
      const root = {id: 'items', label: 'Items', field: {}, items: [], title: () => '', jump: (path: string) => void calls.push(path)}
      const nodes = ['日本語', 'Other'].map((title, position) => ({key: `k${position}`, path: `items[_key=="k${position}"]`, position, title, children: []}))
      const page = await mount(h(ArrayTree, {root, nodes, current: nodes[1]!.path}))
      const box = page.find<Box>('.item-tree input')
      await type(box, WORD)
      return {page, box, did: list(calls)}
    },
    before: [],
    then: ['items[_key=="k0"]'],
  },
  {
    where: "the search in the search's filters", name: 'picks no type',
    open: async () => {
      const calls: string[][] = []
      const page = await mount(h(SearchFilters, {schemas: [schema], fields: new Map(), types: [], onTypes: (types: string[]) => void calls.push(types), filters: [], onFilters: () => {}}))
      await click(page.find('.search-filter-row .chip-btn'))
      const box = page.find<Box>('.command-find input')
      await type(box, 'po')
      return {page, box, did: list(calls)}
    },
    before: [],
    then: [['post']],
  },
  {
    where: 'the search for a time zone', name: 'chooses none',
    open: async () => {
      const page = await mount(h(ZoneDialog, {zone: 'Europe/London', info: '', onClose: () => {}, onPick: () => {}}))
      const box = page.find<Box>('#zone-search')
      await type(box, 'Tokyo')
      return {page, box, did: () => !page.find<HTMLButtonElement>('.zone-dialog .btn-primary').disabled}
    },
    before: false,
    then: true,
  },
  {
    where: 'a date', name: 'is not saved',
    open: async () => {
      const calls: unknown[] = []
      const page = await mount(h(DateTimeInput, {id: 'date', value: undefined, dateOnly: true, options: {dateFormat: 'YYYY年M月D日'}, onChange: (value: unknown) => void calls.push(value)}))
      const box = page.find<Box>('#date')
      await type(box, '2026年9月6日')
      return {page, box, did: list(calls)}
    },
    leaves: true,
    before: [],
    then: ['2026-09-06'],
  },
  {
    where: 'a colour', name: 'is not saved',
    open: async () => {
      const calls: unknown[] = []
      const page = await mount(h(ColorInput, {id: 'colour', value: undefined, onChange: (value: unknown) => void calls.push(value)}))
      const box = page.find<Box>('[aria-label="Hex colour"]')
      await type(box, 'abc') // the first half of abc123: letters are the input method's, too
      return {page, box, did: list(calls)}
    },
    before: [],
    then: ['#aabbcc'],
  },
  {
    where: 'the address in Presentation', name: 'loads no page',
    open: async () => {
      const page = await mount(h(Presentation, {previewUrl: 'http://site.test/', panes: null}))
      const box = page.find<Box>('.presentation-url')
      await type(box, `/${WORD}`)
      return {page, box, did: () => decodeURI(new URL(page.find('iframe').getAttribute('src')!).pathname)}
    },
    leaves: true,
    before: '/',
    then: `/${WORD}`,
  },
  {
    where: 'a table cell', name: 'stays the one written in',
    open: async () => {
      const {page} = await table()
      const box = page.find<Box>('input[data-row="0"]')
      await type(box, WORD)
      return {page, box, did: () => (document.activeElement as HTMLElement).dataset.row}
    },
    before: '0',
    then: '1',
  },
  {
    where: 'how many rows to add to a table', name: 'adds none',
    open: async () => {
      const {page, rows} = await table()
      await click(page.find('[aria-label="Table options"]'))
      await click([...document.querySelectorAll<HTMLElement>('.table-menu .menu-item')].find((item) => item.textContent?.trim() === 'Add Row(s)')!)
      const box = page.find<Box>('.table-count input')
      await type(box, '3')
      return {page, box, did: () => ({rows: rows(), open: !!document.querySelector('.table-count')})}
    },
    leaves: true,
    before: {rows: 2, open: true},
    then: {rows: 5, open: false},
  },
]

/** What browsers say of the Enter that accepts the word. */
const ACCEPTS: [string, Press][] = [
  ['while the word is composed', {isComposing: true, keyCode: 229}],
  ['while the word is composed, with its own key code', {isComposing: true, keyCode: 13}],
  ['as Safari sends it, right after the composition ended', {isComposing: false, keyCode: 229}],
]
const LIMIT = {timeout: 20_000}

for (const place of PLACES) {
  for (const [when, accept] of ACCEPTS)
    test(`${place.where} ${place.name} on Enter ${when}; the next Enter works`, LIMIT, async () => {
      const {page, box, did} = await place.open()
      try {
        const typed = box.value
        const taken = await enter(box, {...place.press, ...accept})
        assert.deepEqual(did(), place.before)
        assert.equal(taken, false, "the key is the input method's")
        assert.equal(box.value, typed)
        if (!place.leaves) assert.equal(page.unhandled(), 0, 'nor does anything around the field act on it')
        await enter(box, place.press)
        assert.deepEqual(did(), place.then)
      } finally {
        await page.done()
      }
    })

  test(`${place.where}: a plain Enter works as before`, LIMIT, async () => {
    const {page, box, did} = await place.open()
    try {
      assert.deepEqual(did(), place.before)
      assert.equal(await enter(box, place.press), !place.leaves)
      assert.deepEqual(did(), place.then)
    } finally {
      await page.done()
    }
  })
}
