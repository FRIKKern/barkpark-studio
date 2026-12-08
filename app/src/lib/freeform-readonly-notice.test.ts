import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {register, registerHooks} from 'node:module'
import {test} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import {Window, type HTMLButtonElement as HappyHTMLButtonElement} from 'happy-dom'
import {act, createElement as h, useSyncExternalStore} from 'react'
import type {Block} from './blocks.ts'
import type {Doc, Schema} from './data.ts'
import type {LocaleData} from './i18n.tsx'
import {isSplit, parsePanes} from './panes.ts'
import type {Schedule} from './schedules.ts'

register('./tsx.hooks.mjs', import.meta.url)
const stub = (source: string) => ({url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true})
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('/components/PortableDocEditor.tsx')) {
      if (specifier === '../lib/canvas-bundle') return stub('export const loadCanvas = async () => {}; export const canvasAtLeast = () => false')
      if (specifier === '../lib/blocks') return stub('export const {readBlocks, applyBlockOps} = globalThis.freeformReadOnlyTestIO')
    }
    return next(specifier, context)
  },
})

function setupDom(url: string) {
  const win = new Window({url: `http://localhost${url}`})
  const offline = async () => { throw new Error('no network in this test') }
  class Quiet extends EventTarget { close() {} }
  const interval = globalThis.setInterval
  const g = globalThis as Record<string, unknown>
  for (const name of Object.getOwnPropertyNames(win)) {
    if (!(name in globalThis)) g[name] = (win as unknown as Record<string, unknown>)[name]
  }
  const globals = {
    window: win,
    document: win.document,
    location: win.location,
    CSS: win.CSS,
    MutationObserver: win.MutationObserver,
    addEventListener: win.addEventListener,
    removeEventListener: win.removeEventListener,
    getSelection: win.getSelection,
    matchMedia: win.matchMedia,
    requestAnimationFrame: win.requestAnimationFrame,
    cancelAnimationFrame: win.cancelAnimationFrame,
    EventSource: Quiet,
    BroadcastChannel: undefined,
    fetch: offline,
    IS_REACT_ACT_ENVIRONMENT: true,
    setInterval: (...args: Parameters<typeof interval>) => interval(...args).unref(),
  }
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, {configurable: true, writable: true, value})
  }
  Object.defineProperty(win, 'EventSource', {value: Quiet})
  Object.defineProperty(win, 'fetch', {value: offline})
  if (!win.customElements.get('bp-paper-canvas')) {
    class Canvas extends win.HTMLElement {
      blocks: Block[] = []
      setRemoteSelections() {}
      hasPendingChanges() { return false }
      recoverySnapshot() { return {blocks: this.blocks} }
    }
    win.customElements.define('bp-paper-canvas', Canvas)
  }
  return win
}

const noteSchema = (body: Record<string, unknown> = {}): Schema => ({
  name: 'note',
  title: 'Note',
  layout: [{kind: 'field', name: 'title'}, {kind: 'region', name: 'body'}],
  fields: [
    {name: 'title', title: 'Title', type: 'string'},
    {name: 'stage', title: 'Stage', type: 'string'},
    {name: 'body', title: 'Body', type: 'richText', ...body},
  ],
})

const articleAltSchema = (summary: Record<string, unknown> = {}): Schema => ({
  name: 'article',
  title: 'Article',
  layout: [{kind: 'field', name: 'summary'}],
  fields: [
    {name: 'summary', title: 'Summary', type: 'string', ...summary},
    {name: 'title', title: 'Title', type: 'string'},
  ],
})

const bodyOnlySchema = (body: Record<string, unknown> = {}): Schema => ({
  name: 'paper',
  title: 'Paper',
  layout: [{kind: 'region', name: 'body'}],
  fields: [{name: 'body', title: 'Body', type: 'richText', ...body}],
})

async function mountPane(t: {after: (fn: () => void) => void}, opts: {
  url: string
  schema: Schema
  doc: Doc
  canWrite?: boolean
  schedule?: {supported: boolean; schedule: Schedule | null}
  locale?: LocaleData
  paneIndex?: number
  inPresentation?: boolean
  navigate?: (commit: () => void) => Promise<void>
}) {
  const win = setupDom(opts.url)
  const blocks: Block[] = [{id: 'b1', type: 'paragraph', content: [{type: 'text', value: 'Hello'}]}]
  ;(globalThis as Record<string, unknown>).freeformReadOnlyTestIO = {
    readBlocks: async () => ({rev: opts.doc._rev, blocks}),
    applyBlockOps: async () => ({ok: false, status: 423, message: 'read-only', rev: ''}),
  }

  const {NB} = await import('../i18n/nb.ts')
  const {DocumentPane} = await import('../components/DocumentPane.tsx')
  const {loadDocEditors} = await import('../components/DocEditors.tsx')
  const {InPresentationContext} = await import('../components/PaneLink.tsx')
  const {docQuery, schemasQuery} = await import('./data.ts')
  const {LocaleProvider} = await import('./i18n.tsx')
  const {scheduleQuery} = await import('./schedules.ts')
  const {meQuery} = await import('./session.ts')
  const {createRoot} = await import('react-dom/client')
  await loadDocEditors()

  const qc = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity, gcTime: Infinity}}})
  qc.setQueryData(schemasQuery.queryKey, [opts.schema])
  qc.setQueryData(docQuery(opts.schema.name, opts.doc._publishedId).queryKey, opts.doc)
  qc.setQueryData(meQuery.queryKey, {
    canWrite: opts.canWrite ?? true,
    canPublish: opts.canWrite ?? true,
    signIn: 'shared',
    role: opts.canWrite === false ? 'viewer' : 'admin',
  } as never)
  qc.setQueryData(
    scheduleQuery(opts.doc._publishedId, opts.schema.name).queryKey,
    opts.schedule ?? {supported: false, schedule: null},
  )

  const history = createMemoryHistory({initialEntries: [opts.url]})
  const router = createRouter({
    routeTree: createRootRoute({}),
    context: {queryClient: qc, scope: {current: null}},
    history,
  })
  // The Node build of TanStack Router disables navigate; feed pane hrefs into memory history.
  router.navigate = async (options) => {
    const {href, replace, state} = options
    assert.ok(href)
    const commit = () => {
      const nextState = typeof state === 'function' ? state(history.location.state) : state
      if (replace) history.replace(href, nextState)
      else history.push(href, nextState)
    }
    if (opts.navigate) return opts.navigate(commit)
    commit()
  }
  await router.load()

  function LivePane() {
    const pathname = useSyncExternalStore(history.subscribe, () => history.location.pathname)
    const rest = pathname.replace(/^\/structure\/?/, '')
    const panes = parsePanes(rest)
    const index = opts.paneIndex ?? panes.findIndex((p) => p.kind === 'doc')
    return h(DocumentPane, {
      panes,
      index,
      split: isSplit(panes, index),
      closeHref: `/structure/${opts.schema.name}`,
      header: opts.schema.title,
      closeIcon: null,
    })
  }

  const box = win.document.createElement('div')
  win.document.body.appendChild(box)
  const root = createRoot(box as unknown as Element)
  let currentLocale: LocaleData = opts.locale ?? {locale: 'en'}
  const render = async (locale: LocaleData = currentLocale) => {
    currentLocale = locale
    await act(async () => {
      root.render(
        h(
          QueryClientProvider,
          {client: qc},
          h(
            RouterContextProvider,
            {router} as never,
            h(
              InPresentationContext.Provider,
              {value: opts.inPresentation ?? false},
              h(LocaleProvider, {data: currentLocale, children: h(LivePane)}),
            ),
          ),
        ),
      )
      await new Promise((r) => setTimeout(r, 0))
    })
  }
  t.after(async () => {
    await act(async () => root.unmount())
    qc.clear()
    await win.happyDOM.close()
  })
  await render(currentLocale)
  return {box, history, render, NB, win}
}

test('editable Freeform canvas shows no read-only notice', async (t) => {
  const schema = noteSchema()
  const doc: Doc = {_id: 'n1', _publishedId: 'n1', _type: 'note', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '2026-12-08T00:00:00Z', title: 'Open note', body: {blocks: []}}
  const {box} = await mountPane(t, {url: '/structure/note;n1', schema, doc})
  const canvas = box.querySelector('bp-paper-canvas')
  assert.ok(canvas, 'Freeform canvas mounts')
  assert.equal(canvas.getAttribute('editable'), 'true')
  assert.equal(box.querySelector('[data-testid="freeform-readonly"]'), null, 'editable canvas must not show the read-only notice')
})

test('Freeform canvas with read-only body says why in en and nb-NO and opens Classic on click', async (t) => {
  const schema = noteSchema({readOnly: true})
  const doc: Doc = {_id: 'n2', _publishedId: 'n2', _type: 'note', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '2026-12-08T00:00:00Z', title: 'Locked body note', body: {blocks: []}}
  const {box, history, render, NB} = await mountPane(t, {url: '/structure/note;n2', schema, doc})

  const canvas = box.querySelector('bp-paper-canvas')
  assert.ok(canvas, 'Freeform canvas mounts read-only')
  assert.equal(canvas.getAttribute('editable'), 'false')

  const notice = box.querySelector('[data-testid="freeform-readonly"]')
  assert.ok(notice, 'read-only notice is shown above the read-only Freeform canvas')
  assert.equal(notice.closest('[hidden]'), null, 'read-only notice is visible in Freeform view')
  assert.equal(notice.getAttribute('role'), 'note')
  assert.ok(notice.querySelector('svg'), 'read-only notice includes a visible icon marker')
  assert.match(notice.textContent ?? '', /Read-only — this field is read-only for you\./)
  const enBtn = notice.querySelector('button')
  assert.ok(enBtn, 'notice offers a button to open Classic')
  assert.equal(enBtn.textContent?.trim(), 'Open in Classic')

  await render({locale: 'nb-NO', strings: NB})
  const nbNotice = box.querySelector('[data-testid="freeform-readonly"]')
  assert.ok(nbNotice)
  assert.match(nbNotice.textContent ?? '', /Skrivebeskyttet — dette feltet er skrivebeskyttet for deg\./)
  const nbBtn = nbNotice.querySelector('button')
  assert.ok(nbBtn)
  assert.equal(nbBtn.textContent?.trim(), 'Åpne i Klassisk')

  await act(async () => {
    nbBtn.click()
    await new Promise((r) => setTimeout(r, 0))
  })
  assert.equal(history.location.pathname, '/structure/note;n2,view=classic', 'clicking Classic navigates to the Classic view')
  const classicTab = [...box.querySelectorAll('[role="tab"]')].find((el) => el.textContent?.trim() === 'Klassisk')
  assert.equal(classicTab?.getAttribute('aria-selected'), 'true', 'Classic tab becomes active')
  assert.ok(box.querySelector('[id="title"]'), 'Classic form renders')
  assert.ok(box.querySelector('[data-testid="freeform-readonly"]')?.closest('[hidden]'), 'Freeform notice hides once Classic is open')
})

test('Freeform canvas on a locked (scheduled) document says it is locked in en and nb-NO and opens Classic', async (t) => {
  const schema = noteSchema()
  const doc: Doc = {_id: 'n3', _publishedId: 'n3', _type: 'note', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '2026-12-08T00:00:00Z', title: 'Scheduled note', body: {blocks: []}}
  const {box, history, render, NB} = await mountPane(t, {
    url: '/structure/note;n3',
    schema,
    doc,
    schedule: {supported: true, schedule: {_id: 'sched-1', documentId: 'n3', type: 'note', status: 'scheduled', publishAt: '2027-01-01T10:00:00Z'}},
  })

  const notice = box.querySelector('[data-testid="freeform-readonly"]')
  assert.ok(notice, 'locked scheduled Freeform canvas shows read-only notice')
  assert.equal(notice.closest('[hidden]'), null)
  assert.match(notice.textContent ?? '', /Read-only — the document is locked\./)
  const btn = notice.querySelector('button')
  assert.equal(btn?.textContent?.trim(), 'Open in Classic')

  await render({locale: 'nb-NO', strings: NB})
  assert.match(box.querySelector('[data-testid="freeform-readonly"]')?.textContent ?? '', /Skrivebeskyttet — dokumentet er låst\./)
  assert.equal(box.querySelector('[data-testid="freeform-readonly"] button')?.textContent?.trim(), 'Åpne i Klassisk')

  await act(async () => {
    box.querySelector('[data-testid="freeform-readonly"]')?.querySelector('button')!.click()
    await new Promise((r) => setTimeout(r, 0))
  })
  assert.equal(history.location.pathname, '/structure/note;n3,view=classic')
  assert.ok(box.querySelector('[id="title"]'), 'Classic form renders after clicking Classic')
})

test('Freeform canvas for a read-only seat (!canWrite) says the document is locked even if body is also read-only', async (t) => {
  const schema = noteSchema({readOnly: true})
  const doc: Doc = {_id: 'n4', _publishedId: 'n4', _type: 'note', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '2026-12-08T00:00:00Z', title: 'Viewer note', body: {blocks: []}}
  const {box} = await mountPane(t, {url: '/structure/note;n4', schema, doc, canWrite: false})
  const notice = box.querySelector('[data-testid="freeform-readonly"]')
  assert.ok(notice)
  assert.match(notice.textContent ?? '', /Read-only — the document is locked\./)
})

test('alternative-mode document in Freeform with read-only field opens Classic by clearing view=freeform', async (t) => {
  const schema = articleAltSchema({readOnly: true})
  const doc: Doc = {_id: 'a1', _publishedId: 'a1', _type: 'article', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '2026-12-08T00:00:00Z', title: 'Alt article', summary: 'Locked', blocks: []}
  const {box, history} = await mountPane(t, {url: '/structure/article;a1,view=freeform', schema, doc})

  const notice = box.querySelector('[data-testid="freeform-readonly"]')
  assert.ok(notice, 'read-only alternative Freeform canvas shows notice')
  assert.match(notice.textContent ?? '', /Read-only — this field is read-only for you\./)
  await act(async () => {
    notice.querySelector('button')!.click()
    await new Promise((r) => setTimeout(r, 0))
  })
  assert.equal(history.location.pathname, '/structure/article;a1', 'alternative mode returns to default Classic URL')
  assert.ok(box.querySelector('[id="title"]'), 'Classic form renders')
})

test('Freeform canvas with empty body and hidden field on an optional block type shows nested-rule reason in en and nb-NO', async (t) => {
  const schema = noteSchema({
    blocks: {
      of: [
        {
          name: 'callout',
          fields: [
            {name: 'text', type: 'string'},
            {name: 'internalNote', type: 'string', hidden: true},
          ],
        },
      ],
    },
  })
  const doc: Doc = {_id: 'n5', _publishedId: 'n5', _type: 'note', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '2026-12-08T00:00:00Z', title: 'Empty body note', body: {blocks: []}}
  const {box, history, render, NB} = await mountPane(t, {url: '/structure/note;n5', schema, doc})

  const canvas = box.querySelector('bp-paper-canvas')
  assert.ok(canvas, 'Freeform canvas mounts read-only')
  assert.equal(canvas.getAttribute('editable'), 'false')

  const notice = box.querySelector('[data-testid="freeform-readonly"]')
  assert.ok(notice, 'read-only notice is shown above the read-only Freeform canvas')
  assert.equal(notice.closest('[hidden]'), null)
  assert.doesNotMatch(notice.textContent ?? '', /this field is read-only for you/i)
  assert.doesNotMatch(notice.textContent ?? '', /other fields/i)
  assert.match(notice.textContent ?? '', /Read-only — a block rule locks Freeform here\./)
  assert.equal(notice.querySelector('button')?.textContent?.trim(), 'Open in Classic')

  await render({locale: 'nb-NO', strings: NB})
  const nbNotice = box.querySelector('[data-testid="freeform-readonly"]')
  assert.ok(nbNotice)
  assert.doesNotMatch(nbNotice.textContent ?? '', /dette feltet er skrivebeskyttet for deg/i)
  assert.doesNotMatch(nbNotice.textContent ?? '', /andre felt/i)
  assert.match(nbNotice.textContent ?? '', /Skrivebeskyttet — en blokkregel låser Fritt her\./)
  assert.equal(nbNotice.querySelector('button')?.textContent?.trim(), 'Åpne i Klassisk')

  await act(async () => {
    nbNotice.querySelector('button')!.click()
    await new Promise((r) => setTimeout(r, 0))
  })
  assert.equal(history.location.pathname, '/structure/note;n5,view=classic')
  assert.ok(box.querySelector('[id="title"]'), 'Classic form renders')
  assert.equal(box.querySelector('.classic-body-open'), null, 'Classic does not loop back to read-only Freeform')
})

test('activating Open in Classic moves focus off the hidden button to the selected Classic tab and falls back to Classic form in Presentation', async (t) => {
  const schema = noteSchema({readOnly: true})
  const doc: Doc = {_id: 'n-focus-1', _publishedId: 'n-focus-1', _type: 'note', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '2026-12-08T00:00:00Z', title: 'Focus note', body: {blocks: []}}
  const standard = await mountPane(t, {url: '/structure/note;n-focus-1', schema, doc})

  const btn = standard.box.querySelector('[data-testid="freeform-readonly"] button') as unknown as HTMLButtonElement | null
  assert.ok(btn, 'Open in Classic button mounts')
  btn.focus()
  assert.equal(standard.win.document.activeElement, btn, 'keyboard focus starts on Open in Classic button')

  await act(async () => {
    btn.click()
    await new Promise((r) => setTimeout(r, 0))
  })
  assert.ok(btn.closest('[hidden]'), 'Open in Classic button is hidden after switching to Classic')
  const classicTab = [...standard.box.querySelectorAll('[role="tab"]')].find((el) => el.getAttribute('aria-selected') === 'true') as unknown as HTMLButtonElement | undefined
  assert.ok(classicTab, 'Classic tab is selected')
  assert.equal(classicTab.textContent?.trim(), 'Classic')
  assert.equal(classicTab.tabIndex, 0)
  assert.notEqual(standard.win.document.activeElement, btn, 'focus must not stay stuck on the hidden Open in Classic button')
  assert.equal((standard.win.document.activeElement as unknown as Element | null)?.closest('[hidden]'), null, 'focused control must be visible')
  assert.equal(standard.win.document.activeElement, classicTab, 'focus moves to the selected Classic tab')

  const lockedDoc: Doc = {_id: 'n-focus-2', _publishedId: 'n-focus-2', _type: 'note', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '2026-12-08T00:00:00Z', title: 'Locked focus note', body: {blocks: []}}
  const locked = await mountPane(t, {
    url: '/structure/note;n-focus-2',
    schema: noteSchema(),
    doc: lockedDoc,
    schedule: {supported: true, schedule: {_id: 'sched-focus', documentId: 'n-focus-2', type: 'note', status: 'scheduled', publishAt: '2027-01-01T10:00:00Z'}},
  })
  const lockedBtn = locked.box.querySelector('[data-testid="freeform-readonly"] button') as unknown as HTMLButtonElement | null
  assert.ok(lockedBtn)
  lockedBtn.focus()
  await act(async () => {
    lockedBtn.click()
    await new Promise((r) => setTimeout(r, 0))
  })
  const lockedClassicTab = [...locked.box.querySelectorAll('[role="tab"]')].find((el) => el.getAttribute('aria-selected') === 'true')
  assert.ok(lockedClassicTab)
  assert.equal(locked.win.document.activeElement, lockedClassicTab, 'locked doc also moves focus to the visible Classic tab')

  const presDoc: Doc = {_id: 'n-focus-3', _publishedId: 'n-focus-3', _type: 'note', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '2026-12-08T00:00:00Z', title: 'Presentation note', body: {blocks: []}}
  const pres = await mountPane(t, {url: '/structure/note;n-focus-3', schema, doc: presDoc, inPresentation: true})
  assert.equal(pres.box.querySelector('[role="tab"]'), null, 'Presentation hides view tabs')
  const presBtn = pres.box.querySelector('[data-testid="freeform-readonly"] button') as unknown as HTMLButtonElement | null
  assert.ok(presBtn)
  presBtn.focus()
  assert.equal(pres.win.document.activeElement, presBtn)
  await act(async () => {
    presBtn.click()
    await new Promise((r) => setTimeout(r, 0))
  })
  assert.ok(presBtn.closest('[hidden]'))
  const presActive = pres.win.document.activeElement as unknown as Element | null
  assert.notEqual(presActive, presBtn, 'Presentation must not leave focus on hidden button')
  assert.notEqual(presActive, pres.win.document.body, 'Presentation must not drop focus to document.body')
  assert.equal(presActive?.closest('[hidden]'), null, 'Presentation focused control must be visible')
  assert.ok(presActive?.closest('.doc-form'), 'Presentation falls back to a visible focusable control in the Classic form')
})

for (const hideSelect of [true, false]) {
  test(`grouped Presentation focuses the selected group tab when the select ${hideSelect ? 'is hidden' : 'cannot take focus'}`, async (t) => {
    const schema = {...noteSchema({readOnly: true}), groups: [{name: 'meta', default: true}]}
    schema.fields = schema.fields.map((field) => field.name === 'title' ? {...field, group: 'meta'} : field)
    const doc: Doc = {_id: 'n-focus-groups', _publishedId: 'n-focus-groups', _type: 'note', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '2026-12-08T00:00:00Z', body: {blocks: []}}
    const {box, win} = await mountPane(t, {url: '/structure/note;n-focus-groups', schema, doc, inPresentation: true})
    if (hideSelect) {
      const style = win.document.createElement('style')
      style.textContent = '.group-tabs-root .group-select { display: none; }'
      win.document.head.append(style)
    }
    // Happy DOM allows focusing CSS-hidden nodes. Simulate the browser's no-op.
    const focus = win.HTMLElement.prototype.focus
    let selectAttempts = 0
    t.mock.method(win.HTMLElement.prototype, 'focus', function (this: InstanceType<typeof win.HTMLElement>) {
      if (this.matches('.group-select select')) {
        selectAttempts++
        return
      }
      focus.call(this)
    })
    const openClassic = box.querySelector<HappyHTMLButtonElement>('[data-testid="freeform-readonly"] button')
    assert.ok(openClassic)
    openClassic.focus()
    await act(async () => openClassic.click())

    const selectBox = box.querySelector('.group-select')
    assert.ok(selectBox)
    assert.ok(selectBox.querySelector('select'))
    if (hideSelect) assert.equal(win.getComputedStyle(selectBox).display, 'none')
    const selectedGroup = box.querySelector('.group-tabs [tabindex="0"]')
    assert.ok(selectedGroup)
    assert.ok(win.document.activeElement === selectedGroup, 'focus moves to the selected group tab')
    assert.equal(selectAttempts, hideSelect ? 0 : 1)
  })
}

for (const settleInFreeform of [true, false]) {
  test(`superseded Classic navigation preserves focus ${settleInFreeform ? 'after settling in Freeform' : 'when another navigation opens Classic'}`, async (t) => {
    const schema = noteSchema({readOnly: true})
    const doc: Doc = {_id: 'n-focus-superseded', _publishedId: 'n-focus-superseded', _type: 'note', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '2026-12-08T00:00:00Z', body: {blocks: []}}
    const url = '/structure/note;n-focus-superseded'
    let settleNavigation!: () => void
    const navigation = new Promise<void>((resolve) => { settleNavigation = resolve })
    const navigate = t.mock.fn(() => navigation)
    const {box, history, win} = await mountPane(t, {url, schema, doc, navigate})
    const openClassic = box.querySelector<HappyHTMLButtonElement>('[data-testid="freeform-readonly"] button')
    assert.ok(openClassic)
    openClassic.focus()
    await act(async () => openClassic.click())
    assert.equal(navigate.mock.callCount(), 1)

    const otherInput = win.document.createElement('input')
    win.document.body.append(otherInput)
    otherInput.focus()
    if (settleInFreeform) {
      await act(async () => {
        history.push(`${url},inspect=meta`)
        settleNavigation()
      })
      assert.equal(openClassic.closest('[hidden]'), null)
      assert.ok(box.querySelector('[data-testid="freeform-readonly"]'))
      assert.ok(win.document.activeElement === otherInput, 'focus stays outside the pane in Freeform')
    }
    await act(async () => history.push(`${url},view=classic`))
    settleNavigation()

    assert.ok(box.querySelector('.doc-form'))
    assert.ok(win.document.activeElement === otherInput, 'focus stays outside the pane after an unrelated Classic switch')
  })
}

test('body-only document with a block rule does not promise other fields in Classic and moves focus on Open in Classic', async (t) => {
  const schema = bodyOnlySchema({
    blocks: {
      of: [
        {
          name: 'callout',
          fields: [
            {name: 'text', type: 'string'},
            {name: 'internalNote', type: 'string', hidden: true},
          ],
        },
      ],
    },
  })
  const doc: Doc = {_id: 'p1', _publishedId: 'p1', _type: 'paper', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '2026-12-08T00:00:00Z', body: {blocks: []}}
  const {box, history, render, NB, win} = await mountPane(t, {url: '/structure/paper;p1', schema, doc})

  const enNotice = box.querySelector('[data-testid="freeform-readonly"]')
  assert.ok(enNotice, 'body-only document shows Freeform read-only notice')
  const enMsg = enNotice.querySelector('.pane-banner-text')?.textContent?.trim() ?? ''
  assert.equal(enMsg, 'Read-only — a block rule locks Freeform here.')
  assert.doesNotMatch(enMsg, /other fields|edit/i, 'body-only en notice must not promise edits or other fields in Classic')

  await render({locale: 'nb-NO', strings: NB})
  const nbNotice = box.querySelector('[data-testid="freeform-readonly"]')
  assert.ok(nbNotice)
  const nbMsg = nbNotice.querySelector('.pane-banner-text')?.textContent?.trim() ?? ''
  assert.equal(nbMsg, 'Skrivebeskyttet — en blokkregel låser Fritt her.')
  assert.doesNotMatch(nbMsg, /andre felt|rediger/i, 'body-only nb-NO notice must not promise edits or other fields in Classic')

  const nbBtn = nbNotice.querySelector('button') as unknown as HTMLButtonElement | null
  assert.ok(nbBtn)
  nbBtn.focus()
  await act(async () => {
    nbBtn.click()
    await new Promise((r) => setTimeout(r, 0))
  })
  assert.equal(history.location.pathname, '/structure/paper;p1,view=classic')
  assert.ok(nbBtn.closest('[hidden]'), 'Open in Classic hides after switching')
  const classicTab = [...box.querySelectorAll('[role="tab"]')].find((el) => el.getAttribute('aria-selected') === 'true')
  assert.ok(classicTab)
  assert.equal(classicTab.textContent?.trim(), 'Klassisk')
  assert.equal(win.document.activeElement, classicTab, 'body-only doc moves focus to selected Classic tab even without editable Classic fields')
  assert.equal(box.querySelector('.doc-form input, .doc-form textarea, .doc-form select'), null, 'body-only doc has no other editable fields in Classic')
  assert.equal(box.querySelector('.classic-body-open'), null, 'body-only doc does not loop back to read-only Freeform')
})

test('Freeform read-only notice strings have complete en and nb-NO parity without stale nested-rule copy', async () => {
  const {NB} = await import('../i18n/nb.ts')
  const documentNb = (await import('../i18n/nb/document.ts')).default
  const expected: Record<string, string> = {
    'Read-only — the document is locked.': 'Skrivebeskyttet — dokumentet er låst.',
    'Read-only — this field is read-only for you.': 'Skrivebeskyttet — dette feltet er skrivebeskyttet for deg.',
    'Read-only — a block rule locks Freeform here.': 'Skrivebeskyttet — en blokkregel låser Fritt her.',
    'Read-only in Freeform.': 'Skrivebeskyttet i Fritt.',
    'Open in Classic': 'Åpne i Klassisk',
  }
  const source = readFileSync(new URL('../components/DocumentPane.tsx', import.meta.url), 'utf8')
  for (const [en, nb] of Object.entries(expected)) {
    assert.ok(source.includes(`t('${en}')`), `DocumentPane.tsx uses t('${en}')`)
    assert.equal(documentNb[en as keyof typeof documentNb], nb, `nb/document.ts translates "${en}"`)
    assert.equal(NB[en as keyof typeof NB], nb, `merged NB dictionary translates "${en}"`)
    assert.notEqual(nb, en, `nb-NO translation for "${en}" differs from English`)
  }
  const stale = 'Read-only — a block rule locks Freeform here. Use Classic to edit the other fields.'
  assert.equal(stale in documentNb, false, 'stale nested-rule key removed from nb/document.ts')
  assert.equal(stale in NB, false, 'stale nested-rule key removed from merged NB dictionary')
  assert.equal(source.includes(stale), false, 'stale nested-rule copy removed from DocumentPane.tsx')
})

test('Open in Classic from a sibling split pane keeps its inspector and focused field path', async (t) => {
  const schema = noteSchema({readOnly: true})
  const doc: Doc = {_id: 'n7', _publishedId: 'n7', _type: 'note', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '2026-12-08T00:00:00Z', title: 'Split note', body: {blocks: []}}
  const {box, history} = await mountPane(t, {
    url: '/structure/note;n7|,inspect=validation,path=body',
    schema,
    doc,
    paneIndex: 3,
  })

  const notice = box.querySelector('[data-testid="freeform-readonly"]')
  assert.ok(notice, 'sibling pane shows Freeform read-only notice')
  const btn = notice.querySelector('button')
  assert.equal(btn?.textContent?.trim(), 'Open in Classic')

  await act(async () => {
    btn!.click()
    await new Promise((r) => setTimeout(r, 0))
  })

  assert.equal(
    history.location.pathname,
    '/structure/note;n7|,view=classic,inspect=sanity%2Fstructure%2Fvalidation,path=body',
    'Open in Classic keeps both the inspector and path=body on the sibling pane',
  )
  const panes = parsePanes(history.location.pathname.replace(/^\/structure\/?/, ''))
  const sib = panes[3] as {view?: string; inspect?: string; path?: string; sibling?: boolean}
  assert.deepEqual([sib.view, sib.inspect, sib.path, sib.sibling], ['classic', 'validation', 'body', true])
  assert.ok(box.querySelector('[id="title"]'), 'Classic form renders in the sibling pane')
})

test('Classic body note hides Edit the body in Freeform when Freeform is read-only and keeps it when editable', async (t) => {
  const nestedSchema = noteSchema({
    blocks: {
      of: [
        {
          name: 'callout',
          fields: [
            {name: 'text', type: 'string'},
            {name: 'internalNote', type: 'string', hidden: true},
          ],
        },
      ],
    },
  })
  const nestedDoc: Doc = {_id: 'n8', _publishedId: 'n8', _type: 'note', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '2026-12-08T00:00:00Z', title: 'Nested rule note', body: {blocks: []}}
  const nested = await mountPane(t, {url: '/structure/note;n8,view=classic', schema: nestedSchema, doc: nestedDoc})

  const enNote = nested.box.querySelector('.classic-body-note')
  assert.ok(enNote, 'Classic body note renders for nested-rule document')
  assert.equal(
    enNote.textContent?.trim(),
    'This body is written in blocks, which the Classic form cannot save. It cannot be edited while Freeform is read-only.',
  )
  assert.doesNotMatch(nested.box.textContent ?? '', /Edit it in Freeform\./)
  assert.equal(nested.box.querySelector('.classic-body-open'), null, 'Edit the body in Freeform button is hidden when Freeform is read-only')
  assert.doesNotMatch(nested.box.textContent ?? '', /Edit the body in Freeform/)

  await nested.render({locale: 'nb-NO', strings: nested.NB})
  const nbNote = nested.box.querySelector('.classic-body-note')
  assert.ok(nbNote)
  assert.equal(
    nbNote.textContent?.trim(),
    'Denne brødteksten er skrevet i blokker, som det klassiske skjemaet ikke kan lagre. Den kan ikke redigeres mens Fritt er skrivebeskyttet.',
  )
  assert.doesNotMatch(nested.box.textContent ?? '', /Rediger den i Fritt\./)
  assert.equal(nested.box.querySelector('.classic-body-open'), null, 'Norwegian button is also hidden when Freeform is read-only')
  assert.doesNotMatch(nested.box.textContent ?? '', /Rediger brødteksten i Fritt/)

  const openSchema = noteSchema()
  const openDoc: Doc = {_id: 'n9', _publishedId: 'n9', _type: 'note', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '2026-12-08T00:00:00Z', title: 'Editable note', body: {blocks: []}}
  const editable = await mountPane(t, {url: '/structure/note;n9,view=classic', schema: openSchema, doc: openDoc})

  assert.equal(
    editable.box.querySelector('.classic-body-note')?.textContent?.trim(),
    'This body is written in blocks, which the Classic form cannot save. Edit it in Freeform.',
  )
  assert.equal(editable.box.querySelector('.classic-body-open')?.textContent?.trim(), 'Edit the body in Freeform')

  await editable.render({locale: 'nb-NO', strings: editable.NB})
  assert.equal(
    editable.box.querySelector('.classic-body-note')?.textContent?.trim(),
    'Denne brødteksten er skrevet i blokker, som det klassiske skjemaet ikke kan lagre. Rediger den i Fritt.',
  )
  assert.equal(editable.box.querySelector('.classic-body-open')?.textContent?.trim(), 'Rediger brødteksten i Fritt')
})

function parseVars(block: string): Record<string, string> {
  const vars: Record<string, string> = {}
  for (const m of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    vars[m[1]!] = m[2]!.trim()
  }
  return vars
}

type CssRule = {selector: string; declarations: Record<string, string>; order: number}
type Specificity = [number, number, number]

function splitTopLevel(input: string, sep: string): string[] {
  const out: string[] = []
  let depthParen = 0
  let depthBracket = 0
  let start = 0
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!
    if (ch === '(') depthParen++
    else if (ch === ')') depthParen--
    else if (ch === '[') depthBracket++
    else if (ch === ']') depthBracket--
    else if (ch === sep && depthParen === 0 && depthBracket === 0) {
      out.push(input.slice(start, i).trim())
      start = i + 1
    }
  }
  const tail = input.slice(start).trim()
  if (tail) out.push(tail)
  return out
}

function parseTopLevelRules(css: string): CssRule[] {
  const rules: CssRule[] = []
  let i = 0
  let order = 0
  while (i < css.length) {
    while (i < css.length && /\s/.test(css[i]!)) i++
    if (i >= css.length) break
    if (css[i] === '@') {
      const semi = css.indexOf(';', i)
      const brace = css.indexOf('{', i)
      if (semi !== -1 && (brace === -1 || semi < brace)) {
        i = semi + 1
        continue
      }
      if (brace === -1) break
      let depth = 1
      i = brace + 1
      while (i < css.length && depth > 0) {
        if (css[i] === '{') depth++
        else if (css[i] === '}') depth--
        i++
      }
      continue
    }
    const brace = css.indexOf('{', i)
    if (brace === -1) break
    const selectorText = css.slice(i, brace).trim()
    let depth = 1
    let end = brace + 1
    while (end < css.length && depth > 0) {
      if (css[end] === '{') depth++
      else if (css[end] === '}') depth--
      end++
    }
    const body = css.slice(brace + 1, end - 1)
    const declarations: Record<string, string> = {}
    for (const part of body.split(';')) {
      const colon = part.indexOf(':')
      if (colon === -1) continue
      const prop = part.slice(0, colon).trim().toLowerCase()
      const val = part.slice(colon + 1).trim()
      if (prop && val) declarations[prop] = val
    }
    for (const selector of splitTopLevel(selectorText, ',')) {
      if (selector) rules.push({selector, declarations, order: order++})
    }
    i = end
  }
  return rules
}

function compareSpec(a: Specificity, b: Specificity): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
}

function specificityOf(selector: string): Specificity {
  let a = 0
  let b = 0
  let c = 0
  let i = 0
  while (i < selector.length) {
    const ch = selector[i]!
    if (/[\s>+~*]/.test(ch)) {
      i++
      continue
    }
    if (ch === '#') {
      a++
      i++
      while (i < selector.length && /[\w-]/.test(selector[i]!)) i++
      continue
    }
    if (ch === '.') {
      b++
      i++
      while (i < selector.length && /[\w-]/.test(selector[i]!)) i++
      continue
    }
    if (ch === '[') {
      b++
      i++
      while (i < selector.length && selector[i] !== ']') i++
      if (i < selector.length) i++
      continue
    }
    if (ch === ':') {
      if (selector[i + 1] === ':') {
        c++
        i += 2
        while (i < selector.length && /[\w-]/.test(selector[i]!)) i++
        continue
      }
      i++
      const start = i
      while (i < selector.length && /[\w-]/.test(selector[i]!)) i++
      const name = selector.slice(start, i)
      if (selector[i] === '(') {
        let depth = 1
        const argStart = i + 1
        i++
        while (i < selector.length && depth > 0) {
          if (selector[i] === '(') depth++
          else if (selector[i] === ')') depth--
          i++
        }
        const args = selector.slice(argStart, i - 1)
        if (name === 'where') continue
        if (name === 'is' || name === 'not' || name === 'has') {
          let best: Specificity = [0, 0, 0]
          for (const item of splitTopLevel(args, ',')) {
            const spec = specificityOf(item)
            if (compareSpec(spec, best) > 0) best = spec
          }
          a += best[0]
          b += best[1]
          c += best[2]
        } else {
          b++
        }
        continue
      }
      b++
      continue
    }
    if (/[a-zA-Z_-]/.test(ch)) {
      c++
      while (i < selector.length && /[\w-]/.test(selector[i]!)) i++
      continue
    }
    i++
  }
  return [a, b, c]
}

function resolveCascade(rules: CssRule[], el: Element, property: string, opts: {hover?: boolean} = {}): {value: string; selector: string} | null {
  let winner: {value: string; selector: string; spec: Specificity; order: number} | null = null
  for (const rule of rules) {
    const val = rule.declarations[property]
    if (val === undefined) continue
    if (rule.selector.includes('::')) continue
    if (/:(?:focus|focus-visible|active)\b/.test(rule.selector)) continue
    if (!opts.hover && /:hover\b/.test(rule.selector)) continue
    const matchSel = opts.hover ? rule.selector.replace(/:hover\b/g, '') : rule.selector
    let matched = false
    try {
      matched = el.matches(matchSel)
    } catch {
      matched = false
    }
    if (!matched) continue
    const spec = specificityOf(rule.selector)
    if (!winner || compareSpec(spec, winner.spec) > 0 || (compareSpec(spec, winner.spec) === 0 && rule.order > winner.order)) {
      winner = {value: val, selector: rule.selector, spec, order: rule.order}
    }
  }
  return winner ? {value: winner.value, selector: winner.selector} : null
}

function tokenFromVar(value: string): string {
  const m = value.match(/^var\((--[\w-]+)\)$/)
  assert.ok(m, `expected a CSS custom property var(--...), got ${value}`)
  return m[1]!
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)]
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

function contrastRatio(a: string, b: string): number {
  const l1 = luminance(a)
  const l2 = luminance(b)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

test('Freeform read-only notice button CSS wins cascade and uses semantic light and dark tokens with AA contrast', async (t) => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const pdRules = [...css.matchAll(/[^{}]*\.pd-readonly[^{]*\{[^}]*\}/g)].map((m) => m[0])
  assert.ok(pdRules.length >= 1, 'styles.css defines .pd-readonly rules')
  for (const rule of pdRules) {
    assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(rule), false, `no hardcoded color in ${rule}`)
  }

  const schema = noteSchema({readOnly: true})
  const doc: Doc = {_id: 'n6', _publishedId: 'n6', _type: 'note', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '2026-12-08T00:00:00Z', title: 'Styled note', body: {blocks: []}}
  const {box, win} = await mountPane(t, {url: '/structure/note;n6', schema, doc})
  const styleEl = win.document.createElement('style')
  styleEl.textContent = css
  win.document.head.appendChild(styleEl)

  const notice = box.querySelector('[data-testid="freeform-readonly"]') as unknown as Element | null
  assert.ok(notice, 'read-only notice mounts')
  const icon = notice.querySelector('.pane-banner-text > svg')
  assert.ok(icon, 'notice icon mounts')
  const btn = notice.querySelector('button.btn')
  assert.ok(btn, 'Classic button mounts')

  const topRules = parseTopLevelRules(css)
  const marginRight = resolveCascade(topRules, btn, 'margin-right')
  assert.equal(marginRight?.value, '0', `Classic button margin-right must win as 0 (won via ${marginRight?.selector}: ${marginRight?.value})`)
  assert.equal(win.getComputedStyle(btn as never).marginRight, '0px', 'computed margin-right on Classic button is 0px')

  const noticeBg = tokenFromVar(resolveCascade(topRules, notice, 'background')?.value ?? '')
  const noticeFg = tokenFromVar(resolveCascade(topRules, notice, 'color')?.value ?? '')
  const iconFg = tokenFromVar(resolveCascade(topRules, icon, 'color')?.value ?? '')
  const btnBg = tokenFromVar(resolveCascade(topRules, btn, 'background')?.value ?? '')
  const btnFg = tokenFromVar(resolveCascade(topRules, btn, 'color')?.value ?? '')
  const btnHoverBg = resolveCascade(topRules, btn, 'background', {hover: true})
  const btnHoverFg = resolveCascade(topRules, btn, 'color', {hover: true})
  const btnHoverShadow = resolveCascade(topRules, btn, 'box-shadow', {hover: true})
  assert.equal(btnHoverBg?.value, 'var(--btn-secondary-hover-bg)', `hover background must win via secondary hover token (got ${btnHoverBg?.selector}: ${btnHoverBg?.value})`)
  assert.equal(btnHoverFg?.value, 'var(--btn-secondary-hover-fg)', `hover text color must win via secondary hover token (got ${btnHoverFg?.selector}: ${btnHoverFg?.value})`)
  assert.equal(btnHoverShadow?.value, 'inset 0 0 0 1px var(--btn-secondary-hover-ring)', `hover ring must win via secondary hover ring token (got ${btnHoverShadow?.selector}: ${btnHoverShadow?.value})`)
  const btnHoverBgToken = tokenFromVar(btnHoverBg.value)
  const btnHoverFgToken = tokenFromVar(btnHoverFg.value)

  const lightMatch = css.match(/:root\s*\{([^}]+)\}/)
  const darkMatch = css.match(/:root\[data-theme='dark'\]\s*\{([^}]+)\}/)
  assert.ok(lightMatch && darkMatch, 'styles.css defines :root and :root[data-theme="dark"] token blocks')
  const light = parseVars(lightMatch[1]!)
  const dark = parseVars(darkMatch[1]!)

  const usedTokens = ['--bg', '--border', '--btn-secondary-hover-ring', noticeBg, noticeFg, iconFg, btnBg, btnFg, btnHoverBgToken, btnHoverFgToken]
  for (const [themeName, tokens] of [['light', light], ['dark', dark]] as const) {
    for (const key of usedTokens) {
      assert.ok(tokens[key]?.startsWith('#'), `${themeName} theme defines ${key}`)
    }
    assert.notEqual(tokens[noticeBg], tokens['--bg'], `${themeName}: notice surface stands apart from page background`)
    assert.ok(contrastRatio(tokens[noticeFg]!, tokens[noticeBg]!) >= 4.5, `${themeName}: notice text (${noticeFg} on ${noticeBg}) meets WCAG AA`)
    assert.ok(contrastRatio(tokens[iconFg]!, tokens[noticeBg]!) >= 3.0, `${themeName}: notice icon (${iconFg} on ${noticeBg}) meets WCAG non-text contrast`)
    assert.ok(contrastRatio(tokens[btnFg]!, tokens[btnBg]!) >= 4.5, `${themeName}: Classic button text (${btnFg} on ${btnBg}) meets WCAG AA`)
    assert.ok(contrastRatio(tokens[btnHoverFgToken]!, tokens[btnHoverBgToken]!) >= 4.5, `${themeName}: Classic button hover text (${btnHoverFgToken} on ${btnHoverBgToken}) meets WCAG AA`)
  }
})
