import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {register, registerHooks} from 'node:module'
import {test} from 'node:test'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createMemoryHistory, createRootRoute, createRouter, RouterContextProvider} from '@tanstack/react-router'
import {Window} from 'happy-dom'
import {act, createElement as h, useSyncExternalStore} from 'react'
import type {Block} from './blocks.ts'
import type {Doc, Schema} from './data.ts'
import type {LocaleData} from './i18n.tsx'
import {parsePanes} from './panes.ts'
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

async function mountPane(t: {after: (fn: () => void) => void}, opts: {
  url: string
  schema: Schema
  doc: Doc
  canWrite?: boolean
  schedule?: {supported: boolean; schedule: Schedule | null}
  locale?: LocaleData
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
    assert.ok(options.href)
    if (options.replace) history.replace(options.href)
    else history.push(options.href)
  }
  await router.load()

  function LivePane() {
    const pathname = useSyncExternalStore(history.subscribe, () => history.location.pathname)
    const rest = pathname.replace(/^\/structure\/?/, '')
    const panes = parsePanes(rest)
    const index = panes.findIndex((p) => p.kind === 'doc')
    return h(DocumentPane, {
      panes,
      index,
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
          h(RouterContextProvider, {router} as never, h(LocaleProvider, {data: currentLocale, children: h(LivePane)})),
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

function parseVars(block: string): Record<string, string> {
  const vars: Record<string, string> = {}
  for (const m of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    vars[m[1]!] = m[2]!.trim()
  }
  return vars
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

test('Freeform read-only notice uses only semantic light and dark tokens with AA contrast', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const rules = [...css.matchAll(/\.pd-readonly[^{]*\{[^}]*\}/g)].map((m) => m[0])
  assert.ok(rules.length >= 1, 'styles.css defines .pd-readonly rules')
  for (const rule of rules) {
    assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(rule), false, `no hardcoded color in ${rule}`)
  }

  const lightMatch = css.match(/:root\s*\{([^}]+)\}/)
  const darkMatch = css.match(/:root\[data-theme='dark'\]\s*\{([^}]+)\}/)
  assert.ok(lightMatch && darkMatch, 'styles.css defines :root and :root[data-theme="dark"] token blocks')
  const light = parseVars(lightMatch[1]!)
  const dark = parseVars(darkMatch[1]!)

  const required = [
    '--bg',
    '--fg',
    '--border',
    '--banner-neutral-bg',
    '--banner-neutral-icon',
    '--banner-btn-bg',
    '--banner-btn-ring',
    '--banner-btn-fg',
    '--btn-secondary-hover-bg',
    '--btn-secondary-hover-ring',
    '--btn-secondary-hover-fg',
  ]
  for (const [themeName, tokens] of [['light', light], ['dark', dark]] as const) {
    for (const key of required) {
      assert.ok(tokens[key]?.startsWith('#'), `${themeName} theme defines ${key}`)
    }
    assert.notEqual(tokens['--banner-neutral-bg'], tokens['--bg'], `${themeName}: notice surface stands apart from page background`)
    assert.ok(contrastRatio(tokens['--fg']!, tokens['--banner-neutral-bg']!) >= 4.5, `${themeName}: notice text meets WCAG AA`)
    assert.ok(contrastRatio(tokens['--banner-neutral-icon']!, tokens['--banner-neutral-bg']!) >= 3.0, `${themeName}: notice icon meets WCAG non-text contrast`)
    assert.ok(contrastRatio(tokens['--banner-btn-fg']!, tokens['--banner-btn-bg']!) >= 4.5, `${themeName}: Classic button text meets WCAG AA`)
    assert.ok(contrastRatio(tokens['--btn-secondary-hover-fg']!, tokens['--btn-secondary-hover-bg']!) >= 4.5, `${themeName}: Classic button hover text meets WCAG AA`)
  }
})
