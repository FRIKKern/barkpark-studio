// @vitest-environment happy-dom
import {act, createElement, type ReactElement, type ReactNode} from 'react'
import {createRoot} from 'react-dom/client'
import {onlineManager, QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {LocaleProvider} from '../src/lib/i18n'

// An asset's title and alt text wait for Save. Picking another asset, Close or Escape emptied
// them, unasked. They are kept per asset now. The real Media tool, no browser: Barkpark is the
// `server` below, and every asset in it is made up.
type Row = {id: string; name: string; title?: string; altText?: string; checkoutLabel: string | null; canEdit: boolean}
type Sent = {id: string; set: {title?: string; altText?: string}}
// `asked`, `answer`, `read`: what who-am-I, a save and an asset's read wait for. `told`: the messages shown.
const server = vi.hoisted(() => ({
  createFolder: vi.fn<(request: {data: {title: string}}) => Promise<string>>(),
  assets: {} as Record<string, Row>,
  sent: [] as Sent[],
  asked: async () => {},
  answer: (async () => {}) as (signal?: AbortSignal) => Promise<void>,
  read: async () => {},
  told: [] as {title: unknown; tone?: string}[],
  me: {signIn: 'dev', email: null as string | null},
  otherTab: () => {},
}))
const ADA = 'ada@example.com'
const BO = 'bo@example.com'

vi.mock('../src/server/barkpark', () => ({workspaceLocale: vi.fn()}))
vi.mock('../src/lib/edits', async () => {
  const {heldFor} = await import('../src/lib/held-for')
  return {reasonOf: () => undefined, unsavedElsewhere: new Set<() => boolean>(), editorIs: heldFor(), resumeSaving: vi.fn()}
})
vi.mock('../src/lib/session', () => ({useCanWrite: () => ({canWrite: true}), meQuery: {queryKey: ['me'], queryFn: async () => (await server.asked(), {...server.me}), staleTime: 30_000}}))
vi.mock('../src/components/Toasts', async (original) => ({...(await original<object>()), toast: (said: {title: unknown; tone?: string}) => void server.told.push(said)}))
// Another tab's word that the session changed (BroadcastChannel in the studio).
vi.mock('../src/lib/session-channel', () => ({announceSession: vi.fn(), onSessionChange: (f: () => void) => ((server.otherTab = f), () => {})}))
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<object>()),
  useRouterState: ({select}: {select: (s: unknown) => unknown}) => select({location: {pathname: '/media', href: '/media'}}),
}))
vi.mock('../src/components/RequestAccess', () => ({RequestAccess: () => null}))
vi.mock('../src/components/LoginScreen', () => ({LoginHeading: () => null, LoginScreen: ({children}: {children: ReactNode}) => createElement('main', {'data-testid': 'signed-out'}, children)}))
vi.mock('../src/components/SignInForm', () => ({SignInForm: ({onSignedIn}: {onSignedIn: () => unknown}) => createElement('button', {'data-testid': 'sign-in', onClick: () => void onSignedIn()})}))
// The image field's picker, without the form around it.
vi.mock('../src/components/Fields', async () => ({EditPathContext: (await import('react')).createContext(null), FieldView: () => null}))
vi.mock('../src/components/ImageBox', () => ({ImageBox: () => null}))
vi.mock('../src/components/FileBox', () => ({carriesFiles: () => false}))
vi.mock('../src/lib/upload', () => ({uploadFile: vi.fn()}))
vi.mock('../src/lib/prime', () => ({usePrimed: () => () => true}))
vi.mock('../src/components/Preview', () => ({RefPreview: () => null}))
vi.mock('../src/components/AssetDelete', () => ({fetchUsage: async () => [], AssetDeleteDialog: ({onDeleted}: {onDeleted: () => void}) => createElement('button', {'data-testid': 'delete-it', onClick: onDeleted})}))
vi.mock('../src/lib/media-library', () => {
  const file = (a: Row) => ({...a, mimeType: 'image/png', size: 1000, createdAt: '2026-12-01T12:00:00Z', kind: 'image', docId: `asset-${a.id}`})
  return {
    KINDS: ['image', 'video', 'audio', 'document', 'other'],
    SORTS: ['created-desc', 'created-asc', 'updated-desc', 'relevance'],
    REFINE: [],
    collectionsQuery: {queryKey: ['media', 'collections'], queryFn: async () => []},
    kindCountsQuery: () => ({queryKey: ['media', 'assets', 'kinds'], queryFn: async () => ({total: 2, kinds: {}, refine: {}})}),
    assetsQuery: () => ({
      queryKey: ['media', 'assets', 'list'],
      initialPageParam: 0,
      queryFn: async () => ({assets: Object.values(server.assets).map(file), total: 2, more: false, next: null}),
      getNextPageParam: () => undefined,
    }),
    assetQuery: (id: string) => ({
      queryKey: ['media', 'asset', id],
      queryFn: async () => {
        await server.read()
        if (!server.assets[id]) throw new Error('404')
        return file(server.assets[id])
      },
    }),
    saveAssetMeta: async ({data, signal}: {data: Sent; signal?: AbortSignal}) => {
      server.sent.push(data)
      await server.answer(signal)
      Object.assign(server.assets[data.id]!, data.set)
    },
    createFolder: server.createFolder,
    setCheckout: vi.fn(),
    setMember: vi.fn(),
  }
})
const {MediaLibrary} = await import('../src/components/MediaLibrary')
const {SessionGate} = await import('../src/components/SessionGate')
const {SignInAgain} = await import('../src/components/SignInAgain')
const {AssetPicker} = await import('../src/components/ImageInput')
const {unsavedElsewhere} = await import('../src/lib/edits')

let node: HTMLDivElement
let root: ReturnType<typeof createRoot>
let qc: QueryClient
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('CSS', {escape: (s: string) => s})
  const free = {checkoutLabel: null, canEdit: true}
  server.assets = {a: {id: 'a', name: 'fjord.png', title: 'Fjord', altText: 'A fjord', ...free}, b: {id: 'b', name: 'harbour.png', title: 'Harbour', ...free}}
  server.sent = []
  server.asked = server.answer = server.read = async () => {}
  server.told = []
  server.me = {signIn: 'dev', email: ADA}
  qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
  await open()
})
afterEach(() => {
  leave()
  qc.clear()
  onlineManager.setOnline(true)
  vi.unstubAllGlobals()
})
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))))
const onSearch = vi.fn()
const media = () => createElement(MediaLibrary, {search: {}, onSearch})
/** The studio with `tool` open in it, behind its session gate. */
async function open(tool: ReactElement = media()) {
  node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => root.render(createElement(QueryClientProvider, {client: qc, children: createElement(LocaleProvider, {data: {locale: 'en'}, children: createElement(SessionGate, {children: tool})})})))
  await settle()
}
function leave() {
  act(() => root.unmount())
  node.remove()
}
const panel = () => node.querySelector<HTMLElement>('.media-inspector')
const field = (id: 'media-title' | 'media-alt') => node.querySelector<HTMLInputElement>(`[id="${id}"]`)!
const alt = () => field('media-alt')
const button = (name: string) => [...panel()!.querySelectorAll('button')].find((b) => b.textContent === name || b.getAttribute('aria-label') === name)
/** The unsaved assets the tool names on its left. */
const waiting = () => [...node.querySelectorAll<HTMLButtonElement>('.media-folders [data-asset]')]
const asksBeforeLeaving = () => [...unsavedElsewhere].some((unsaved) => unsaved())
async function click(el: Element | null | undefined) {
  expect(el).toBeTruthy()
  await act(async () => (el as HTMLElement).click())
  await settle()
}
const pick = (id: string) => click(node.querySelector(`.media-tile[data-asset="${id}"]`))
async function type(el: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', {bubbles: true}))
  })
  await settle()
}
async function escape(from: Element) {
  await act(async () => void from.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})))
  await settle()
}

describe('Media: creating a collection', () => {
  const name = () => node.querySelector<HTMLInputElement>('.media-new-folder input')!
  const create = () => node.querySelector<HTMLButtonElement>('.media-new-folder button')!
  const start = async (title: string) => {
    await click(node.querySelector('[aria-label="New collection"]'))
    await type(name(), title)
  }
  // The submit event the browser sends for Enter, also bypassing a disabled button.
  const submit = () => name().form!.dispatchEvent(new Event('submit', {bubbles: true, cancelable: true}))
  let finish: (id: string) => void
  let refuse: (err: Error) => void
  beforeEach(async () => {
    onSearch.mockClear()
    server.createFolder.mockReset().mockResolvedValue('second').mockImplementationOnce(() => new Promise<string>((resolve, reject) => {
      finish = resolve
      refuse = reject
    }))
    await start('  Fjord  ')
  })

  it('accepts two quick clicks once, then accepts another collection', async () => {
    await act(async () => {
      create().click()
      create().click()
    })
    expect(server.createFolder.mock.calls).toEqual([[{data: {title: 'Fjord'}}]])
    expect(create().disabled).toBe(false)
    expect(create().getAttribute('aria-disabled')).toBe('true')
    expect(create().textContent).toBe('Saving…')
    await act(async () => finish('first'))
    await settle()
    expect(name()).toBeNull()
    expect(onSearch).toHaveBeenCalledExactlyOnceWith({folder: 'first', kind: undefined})
    await start('Harbour')
    await click(create())
    expect(server.createFolder).toHaveBeenCalledTimes(2)
    expect(server.createFolder).toHaveBeenLastCalledWith({data: {title: 'Harbour'}})
    expect(onSearch).toHaveBeenLastCalledWith({folder: 'second', kind: undefined})
  })

  it.each(['Space', 'Enter', 'click'])('keeps Create focused after %s and a late refusal so Enter retries', async (how) => {
    const button = create()
    button.focus()
    // happy-dom does not turn keys into clicks or blur a button when it becomes disabled.
    const press = (key: string) => act(async () => {
      const target = document.activeElement as HTMLElement
      const fire = (type: string) => target.dispatchEvent(new KeyboardEvent(type, {key, bubbles: true, cancelable: true}))
      const down = fire('keydown')
      if (down && key === 'Enter') target.click()
      if (fire('keyup') && down && key === ' ') target.click()
    })
    if (how === 'click') await click(button)
    else await press(how === 'Space' ? ' ' : 'Enter')
    expect(document.activeElement).toBe(button)
    expect(button.disabled).toBe(false)
    expect(button.getAttribute('aria-disabled')).toBe('true')
    await press('Enter')
    expect(server.createFolder).toHaveBeenCalledTimes(1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250))
      refuse(new Error('Save refused'))
    })
    expect(document.activeElement).toBe(button)
    expect(button.hasAttribute('aria-disabled')).toBe(false)
    expect(button.textContent).toBe('Create')
    expect(name().value).toBe('  Fjord  ')
    await press('Enter')
    expect(server.createFolder).toHaveBeenCalledTimes(2)
    expect(server.createFolder).toHaveBeenLastCalledWith({data: {title: 'Fjord'}})
    expect(name()).toBeNull()
  })

  it('does not pull focus back on refusal', async () => {
    create().focus()
    await click(create())
    const elsewhere = node.querySelector<HTMLElement>('.media-kind')!
    elsewhere.focus()
    await act(async () => refuse(new Error('Save refused')))
    expect(document.activeElement).toBe(elsewhere)
  })

  it('guards the form itself, keeps focus and the exact name on failure, and allows retry', async () => {
    name().focus()
    await act(async () => {
      submit()
      create().click()
      submit()
    })
    await act(async () => void submit())
    expect(document.activeElement).toBe(name())
    expect(server.createFolder).toHaveBeenCalledTimes(1)
    await act(async () => refuse(new Error('Save refused')))
    await settle()
    expect(server.told).toContainEqual(expect.objectContaining({title: 'Could not create collection'}))
    expect(onSearch).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(name())
    expect(name().value).toBe('  Fjord  ')
    expect(create().disabled).toBe(false)
    await click(create())
    expect(server.createFolder).toHaveBeenCalledTimes(2)
    expect(server.createFolder).toHaveBeenLastCalledWith({data: {title: 'Fjord'}})
    expect(name()).toBeNull()
  })

  it('leaves a newer name in the field when the first request succeeds', async () => {
    await click(create())
    await type(name(), 'Harbour')
    create().focus()
    await act(async () => finish('first'))
    await settle()
    expect(document.activeElement).toBe(create())
    expect(name().value).toBe('Harbour')
    expect(create().disabled).toBe(false)
    expect(onSearch).not.toHaveBeenCalled()
  })

  it('does not close a fresh form with the same text after Escape', async () => {
    await click(create())
    await escape(name())
    expect(name()).toBeNull()
    await start('  Fjord  ')
    expect(document.activeElement).toBe(name())
    await act(async () => finish('first'))
    await settle()
    expect(document.activeElement).toBe(name())
    expect(name().value).toBe('  Fjord  ')
    expect(create().disabled).toBe(false)
    expect(onSearch).not.toHaveBeenCalled()
  })

  it('a slow list refresh does not override a later choice of media kind', async () => {
    let refreshed!: () => void
    const refresh = new Promise<void>((resolve) => { refreshed = resolve })
    const invalidate = vi.spyOn(qc, 'invalidateQueries').mockReturnValueOnce(refresh)
    await click(create())
    await act(async () => finish('first'))
    expect(invalidate).toHaveBeenCalledWith({queryKey: ['media', 'collections']})
    expect(name()).toBeNull()
    await click(node.querySelector('.media-kind'))
    await act(async () => refreshed())
    await settle()
    expect(onSearch).toHaveBeenCalledExactlyOnceWith({kind: 'image', folder: undefined})
  })
})

describe("Media: an asset's details, typed and not saved", () => {
  it('are there when the asset is picked again, marked unsaved, and never on another asset', async () => {
    await pick('a')
    await type(alt(), 'Snow over the fjord')
    await pick('b')
    expect(alt().value).toBe('')
    expect(field('media-title').value).toBe('Harbour')
    expect(panel()!.textContent).not.toContain('Not saved')
    await pick('a')
    expect(alt().value).toBe('Snow over the fjord')
    expect(field('media-title').value).toBe('Fjord')
    expect(panel()!.textContent).toContain('Not saved')
    expect(server.sent).toEqual([])
  })

  it('are kept by Close', async () => {
    await pick('a')
    await type(alt(), 'Snow over the fjord')
    await click(button('Close asset'))
    expect(panel()).toBeNull()
    await pick('a')
    expect(alt().value).toBe('Snow over the fjord')
  })

  it('are kept by Escape: in the text it leaves the field, from there it closes the panel', async () => {
    await pick('a')
    alt().focus()
    await type(alt(), 'Snow over the fjord')
    await escape(alt())
    expect(alt().value).toBe('Snow over the fjord')
    expect(document.activeElement).toBe(panel()!.querySelector('h2'))
    await escape(document.activeElement!)
    expect(panel()).toBeNull()
    await pick('a')
    expect(alt().value).toBe('Snow over the fjord')
  })

  it('Save sends the shown asset only, and only the fields typed', async () => {
    await pick('a')
    await type(alt(), 'Snow over the fjord')
    await pick('b')
    await type(alt(), 'Boats at rest')
    await click(button('Save'))
    expect(server.sent).toEqual([{id: 'b', set: {altText: 'Boats at rest'}}])
    expect(alt().value).toBe('Boats at rest')
    expect(panel()!.textContent).not.toContain('Not saved')
    expect(waiting().map((w) => w.dataset.asset)).toEqual(['a'])
    await pick('a')
    expect(alt().value).toBe('Snow over the fjord')
  })

  it('stay, unsaved, when the save fails', async () => {
    server.answer = async () => Promise.reject(new Error('500'))
    await pick('a')
    await type(alt(), 'Snow over the fjord')
    await click(button('Save'))
    expect(server.sent).toHaveLength(1)
    expect(alt().value).toBe('Snow over the fjord')
    expect(panel()!.textContent).toContain('Not saved')
    expect(asksBeforeLeaving()).toBe(true)
  })

  it('words typed while a save is on its way stay with their own asset', async () => {
    let answer = () => {}
    server.answer = () => new Promise<void>((r) => (answer = r))
    await pick('a')
    await type(alt(), 'Snow')
    await click(button('Save'))
    await type(alt(), 'Snow over the fjord')
    await pick('b')
    await act(async () => answer())
    await settle()
    expect(alt().value).toBe('')
    await pick('a')
    expect(alt().value).toBe('Snow over the fjord')
    expect(panel()!.textContent).toContain('Not saved')
    expect(panel()!.textContent).not.toContain('Changed elsewhere')
  })

  it('of an asset not shown still ask before the page is left, and the tool names the asset', async () => {
    expect(asksBeforeLeaving()).toBe(false)
    await pick('a')
    await type(alt(), 'Snow over the fjord')
    await click(button('Close asset'))
    expect(asksBeforeLeaving()).toBe(true)
    expect(waiting().map((w) => w.textContent)).toEqual(['fjord.pngNot saved'])
    await click(waiting()[0])
    expect(alt().value).toBe('Snow over the fjord')
    await click(button('Save'))
    expect(asksBeforeLeaving()).toBe(false)
    expect(waiting()).toEqual([])
  })

  it('typed back to what is saved, or discarded, are no longer unsaved', async () => {
    await pick('a')
    await type(alt(), 'Snow over the fjord')
    await type(alt(), 'A fjord')
    expect(asksBeforeLeaving()).toBe(false)
    await type(alt(), 'Snow over the fjord')
    await click(button('Discard'))
    expect(alt().value).toBe('A fjord')
    expect(asksBeforeLeaving()).toBe(false)
  })

  it("stay beside a colleague's change to the same field, which is told, and leave their other field alone", async () => {
    await pick('a')
    await type(alt(), 'Snow over the fjord')
    Object.assign(server.assets.a!, {title: 'Geiranger', altText: 'A fjord in June'})
    await act(async () => void (await qc.invalidateQueries({queryKey: ['media']})))
    await settle()
    expect(alt().value).toBe('Snow over the fjord')
    expect(field('media-title').value).toBe('Geiranger')
    expect(panel()!.textContent).toContain('A fjord in June')
    await click(button('Save'))
    expect(server.sent).toEqual([{id: 'a', set: {altText: 'Snow over the fjord'}}])
    expect(server.assets.a).toMatchObject({title: 'Geiranger', altText: 'Snow over the fjord'})
  })

  it('stay, read-only, when a colleague checks the asset out', async () => {
    await pick('a')
    await type(alt(), 'Snow over the fjord')
    server.assets.a!.checkoutLabel = 'Ada'
    await act(async () => void (await qc.invalidateQueries({queryKey: ['media']})))
    await settle()
    expect(alt().readOnly).toBe(true)
    expect(alt().value).toBe('Snow over the fjord')
    expect((button('Save') as HTMLButtonElement).disabled).toBe(true)
  })

  it('of a deleted asset are gone with it', async () => {
    await pick('a')
    await type(alt(), 'Snow over the fjord')
    await click(button('Delete'))
    await click(node.querySelector('[data-testid="delete-it"]'))
    expect(asksBeforeLeaving()).toBe(false)
    expect(waiting()).toEqual([])
  })

  it('can be read and discarded when the asset no longer loads', async () => {
    await pick('a')
    await type(alt(), 'Snow over the fjord')
    delete server.assets.a
    await act(async () => void (await qc.invalidateQueries({queryKey: ['media', 'asset']})))
    await settle()
    expect(panel()!.textContent).toContain('Snow over the fjord')
    await click(button('Discard'))
    expect(asksBeforeLeaving()).toBe(false)
  })

  it('outlast a visit to another tool, and go when the editor signs out', async () => {
    await pick('a')
    await type(alt(), 'Snow over the fjord')
    leave()
    expect(asksBeforeLeaving()).toBe(true)
    await open()
    await click(waiting()[0])
    expect(alt().value).toBe('Snow over the fjord')
    leave()
    qc.clear() // lib/sign-out.ts
    expect(asksBeforeLeaving()).toBe(false)
    await open()
    expect(waiting()).toEqual([])
  })
})

describe("Media: Save of an asset's details, and the network", () => {
  async function network(up: boolean) {
    await act(async () => onlineManager.setOnline(up))
    await settle()
  }
  const off = (names: string[]) => names.filter((name) => (button(name) as HTMLButtonElement).disabled)
  /** Save failed and said so, once; the text stands, unsaved, and every button works. */
  function failedWith(text: string) {
    expect(off(['Save', 'Discard', 'Check out', 'Delete'])).toEqual([])
    expect(server.told).toHaveLength(1)
    expect(server.told[0]).toMatchObject({title: 'Could not save the details', tone: 'critical'})
    expect(alt().value).toBe(text)
    expect(panel()!.textContent).toContain('Not saved')
    expect(asksBeforeLeaving()).toBe(true)
  }

  it('with no network it fails at once, and nothing is sent later by itself', async () => {
    await pick('a')
    await type(alt(), 'Snow')
    await network(false)
    await click(button('Save'))
    failedWith('Snow')
    await type(alt(), 'Snow over the fj')
    await network(true)
    expect(server.sent).toEqual([])
    expect(alt().value).toBe('Snow over the fj')
    await type(alt(), 'Snow over the fjord')
    await click(button('Save'))
    expect(server.sent).toEqual([{id: 'a', set: {altText: 'Snow over the fjord'}}])
    expect(panel()!.textContent).not.toContain('Not saved')
    expect(server.told).toHaveLength(1)
  })

  it('the network goes before who is signed in is answered: it fails at once, a late answer sends nothing, and Save works again', async () => {
    let answer = () => {}
    server.asked = () => new Promise<void>((r) => (answer = r))
    await pick('a')
    await type(alt(), 'Snow over the fjord')
    await click(button('Save'))
    await network(false)
    failedWith('Snow over the fjord')
    // Back, with the first ask still open.
    server.asked = async () => {}
    await network(true)
    await click(button('Save'))
    expect(server.sent).toEqual([{id: 'a', set: {altText: 'Snow over the fjord'}}])
    await act(async () => answer())
    await settle()
    expect(server.sent).toHaveLength(1)
    expect(panel()!.textContent).not.toContain('Not saved')
  })

  it('the network goes before the save is answered: it fails at once, the request is dropped, and is not sent again by itself', async () => {
    const request: {signal?: AbortSignal} = {}
    server.answer = (signal) => ((request.signal = signal), new Promise<void>(() => {}))
    await pick('a')
    await type(alt(), 'Snow over the fjord')
    await click(button('Save'))
    expect(server.sent).toHaveLength(1)
    await network(false)
    failedWith('Snow over the fjord')
    expect(request.signal?.aborted).toBe(true)
    server.answer = async () => {}
    await network(true)
    expect(server.sent).toHaveLength(1)
    await click(button('Save'))
    expect(server.sent).toHaveLength(2)
    expect(server.assets.a).toMatchObject({title: 'Fjord', altText: 'Snow over the fjord'})
    expect(panel()!.textContent).not.toContain('Not saved')
  })

  it('the network goes once the save is answered: it is saved, no failure is told, and the buttons work', async () => {
    await pick('a')
    await type(alt(), 'Snow over the fjord')
    server.read = () => new Promise<void>(() => {})
    await click(button('Save'))
    await network(false)
    expect(off(['Check out', 'Delete'])).toEqual([])
    expect(server.told).toEqual([])
    expect(alt().value).toBe('Snow over the fjord')
    expect(asksBeforeLeaving()).toBe(false)
  })

  it('sends the words as they were when Save was pressed; those typed after it stay, unsaved', async () => {
    let answer = () => {}
    server.asked = () => new Promise<void>((r) => (answer = r))
    await pick('a')
    await type(alt(), 'Snow')
    await click(button('Save'))
    await type(alt(), 'Snow over the fj')
    await type(field('media-title'), 'Geiranger')
    await act(async () => answer())
    await settle()
    expect(server.sent).toEqual([{id: 'a', set: {altText: 'Snow'}}])
    expect(server.assets.a).toMatchObject({title: 'Fjord', altText: 'Snow'})
    expect(alt().value).toBe('Snow over the fj')
    expect(field('media-title').value).toBe('Geiranger')
    expect(panel()!.textContent).toContain('Not saved')
    expect(panel()!.textContent).not.toContain('Changed elsewhere')
    expect(off(['Save', 'Discard', 'Check out', 'Delete'])).toEqual([])
  })

  it('with the network there it saves as before, and tells of no failure', async () => {
    await pick('a')
    await type(alt(), 'Snow over the fjord')
    await click(button('Save'))
    expect(server.sent).toEqual([{id: 'a', set: {altText: 'Snow over the fjord'}}])
    expect(server.assets.a).toMatchObject({title: 'Fjord', altText: 'Snow over the fjord'})
    expect(server.told).toEqual([])
    expect(off(['Check out', 'Delete'])).toEqual([])
    expect(asksBeforeLeaving()).toBe(false)
  })
})

describe("Media: an editor's unsaved details, when the session changes hands with no Sign out here", () => {
  const typeAsAda = async () => {
    await pick('a')
    await type(alt(), 'Snow over the fjord')
  }
  /** The session is `email`'s now (null: nobody's), and another tab says so. */
  async function sessionIs(email: string | null) {
    server.me = {...server.me, email}
    await act(async () => server.otherTab())
    await settle()
  }
  async function signInHere(email: string) {
    server.me = {...server.me, email}
    await click(node.querySelector('[data-testid="sign-in"]'))
  }
  /** A document whose session is gone: its banner's Sign in. */
  async function signInAtTheBanner(email: string) {
    leave()
    await open(createElement('div', {className: 'pane doc'}, createElement(SignInAgain)))
    await click([...node.querySelectorAll('button')].find((b) => b.textContent === 'Sign in'))
    await signInHere(email)
    leave()
    await open()
  }
  async function nothingOfAdas() {
    expect(asksBeforeLeaving()).toBe(false)
    expect(waiting()).toEqual([])
    if (!panel()) await pick('a')
    expect(alt().value).toBe('A fjord')
    expect(node.textContent).not.toContain('Not saved')
    expect((button('Save') as HTMLButtonElement).disabled).toBe(true)
  }

  it("someone else signs in at a document's banner: they neither see, save nor are asked about them", async () => {
    await typeAsAda()
    await signInAtTheBanner(BO)
    await nothingOfAdas()
    expect(server.sent).toEqual([])
  })

  it("the same editor signs in at a document's banner: they are still there", async () => {
    await typeAsAda()
    await signInAtTheBanner(ADA)
    expect(asksBeforeLeaving()).toBe(true)
    await click(waiting()[0])
    expect(alt().value).toBe('Snow over the fjord')
  })

  it('someone else signs in in another tab, with the panel open here: gone from it, and their own words are theirs', async () => {
    await typeAsAda()
    await sessionIs(BO)
    await nothingOfAdas()
    await type(alt(), 'Boats at rest')
    await click(button('Save'))
    expect(server.sent).toEqual([{id: 'a', set: {altText: 'Boats at rest'}}])
  })

  it('signed out from another tab: not shown, and there again for the same editor', async () => {
    await typeAsAda()
    await sessionIs(null)
    expect(node.querySelector('[data-testid="signed-out"]')).toBeTruthy()
    expect(node.textContent).not.toContain('fjord')
    await signInHere(ADA)
    expect(asksBeforeLeaving()).toBe(true)
    await click(waiting()[0])
    expect(alt().value).toBe('Snow over the fjord')
  })

  it('signed out from another tab, and someone else signs in here: gone', async () => {
    await typeAsAda()
    await sessionIs(null)
    await signInHere(BO)
    await nothingOfAdas()
  })

  it('Save, when the session is already someone else\'s and this page has not heard: nothing is sent', async () => {
    await typeAsAda()
    server.me = {...server.me, email: BO}
    await click(button('Save'))
    expect(server.sent).toEqual([])
    await nothingOfAdas()
  })

  it('someone else signs in while a save is on its way, and it fails: they do not come back', async () => {
    let refuse = () => {}
    server.answer = () => new Promise<void>((_, no) => (refuse = () => no(new Error('401'))))
    await typeAsAda()
    await click(button('Save'))
    expect(server.sent).toHaveLength(1)
    await sessionIs(BO)
    await act(async () => refuse())
    await settle()
    await nothingOfAdas()
  })
})

describe("Media: an asset's unsaved details, when it is deleted from an image field", () => {
  it('go with it, and those of another asset stay', async () => {
    await pick('a')
    await type(alt(), 'Snow over the fjord')
    await pick('b')
    await type(alt(), 'Boats at rest')
    leave()
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({images: [{id: 'a', name: 'fjord.png'}], nextOffset: null})))
    const openRef = () => ({href: '', selected: false, active: false})
    await open(createElement('div', {className: 'pane doc'}, createElement(AssetPicker, {title: 'Poster', path: 'poster', openRef, onPick: () => {}, onClose: () => {}})))
    await click(node.querySelector('[id="asset-a-menuButton"]'))
    await click([...node.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.trim() === 'Delete'))
    await click(node.querySelector('[data-testid="delete-it"]'))
    leave()
    await open()
    expect(waiting().map((w) => w.dataset.asset)).toEqual(['b'])
    expect(asksBeforeLeaving()).toBe(true)
  })
})
