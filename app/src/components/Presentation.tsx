import {useCallback, useEffect, useReducer, useRef, useState} from 'react'
import {useNavigate} from '@tanstack/react-router'
import {useQueries, useQuery, useQueryClient} from '@tanstack/react-query'
import {mintPreviewTokens, mintShare, revokeShares, shareState} from '../lib/preview-links'
import {toast} from './Toasts'
import {writeClipboardText} from '../lib/clipboard-text'
import {intlTag, useLocale, useT, useWorkspaceZone} from '../lib/i18n'
import {acceptsWord} from '../lib/hotkeys'
import {useNow, useZone} from '../lib/now'
import {linkExpiry} from '../lib/share-expiry'
import {deskQuery, docQuery, listQuery, previewTitle, schemaOf, schemasQuery} from '../lib/data'
import type {Pane} from '../lib/panes'
import {mainDocumentLookup, matchRoute, type MainDocument} from '../lib/presentation-routes'
import {findMainDocument} from '../lib/presentation-query'
import {Close, Desktop, Ellipsis, LaunchIcon, Mobile, RefreshIcon, Search, Share, WarningOutline} from './icons'
import {DialogBox, MenuPopover} from './FocusScopes'
import {InPresentationContext, PaneHrefContext} from './PaneLink'
import {RefPreview} from './Preview'
import {iconBody} from './DeskIcon'
import type {DeskNode} from '../lib/desk'
import {Structure} from './Structure'
import {LoadedAtContext} from '../lib/pane-clock'
import {usePresentationComlink} from '../lib/presentation-channels'
import {editPane, frameSrc, ownPath, startPath} from '../lib/presentation-comlink'
import {NARROW_TABS, narrowTabAfter, type NarrowTab} from '../lib/presentation-narrow'

/**
 * J58, Sanity's Presentation tool: the site in an iframe beside the document
 * panel, with Sanity's connection states (its presentation machine, sanity 6.17):
 *
 *   iframe loading ── 15 s, no load event ──▶ "Could not connect to the preview"
 *   (Loading.)                                [Retry] [Continue anyway]
 *        │ load
 *        ▼
 *   no hello yet ── 5 s ──▶ "Connecting." ── 3 s ──▶ "Unable to connect, …"
 *   (Loading.)                                        [Continue anyway]
 *        │ hello
 *        ▼
 *   connected: the overlays go, the page is usable
 *
 * The site talks to us with a few postMessage events (reference/preview-site/src/
 * barkpark.ts) where Sanity's uses comlink. "Continue anyway" on a failed connection
 * holds until the site connects, across reloads, as Sanity's does.
 */

export const LOAD_TIMEOUT = 15_000
export const SLOW_AFTER = 5_000
export const TIMEOUT_AFTER = 3_000

type State = {
  load: 'loading' | 'timedOut' | 'dismissed' | 'loaded'
  /** The site said hello since the iframe last (re)loaded, or since a refresh it asked for. */
  connected: boolean
  /**
   * Hellos so far. A page that loads again (a full navigation, a reload) says hello with
   * the frame already connected: what it is told (perspective, overlays, icons) follows
   * this, not `connected`, or the new page shows its own default (J63: drafts while the
   * panel showed Published).
   */
  hellos: number
  /** It has connected before on this page: a refresh reconnects without the overlays. */
  hadConnection: boolean
  wait: 'pending' | 'slow' | 'timedOut'
  /** "Continue anyway" after a failed connection, until one succeeds. */
  dismissed: boolean
  refreshing: boolean
}

type Action =
  | {type: 'reload'}
  | {type: 'refresh'}
  | {type: 'load timeout'}
  | {type: 'continue'}
  | {type: 'loaded'}
  | {type: 'hello'}
  | {type: 'slow'}
  | {type: 'wait timeout'}

const initial: State = {load: 'loading', connected: false, hellos: 0, hadConnection: false, wait: 'pending', dismissed: false, refreshing: false}

function reduce(s: State, a: Action): State {
  switch (a.type) {
    case 'reload':
      return {...s, load: 'loading', connected: false, hadConnection: false, wait: 'pending', refreshing: false}
    case 'refresh':
      return {...s, connected: false, refreshing: true}
    case 'load timeout':
      return s.load === 'loading' ? {...s, load: 'timedOut'} : s
    case 'continue':
      return s.load === 'timedOut' ? {...s, load: 'dismissed'} : {...s, dismissed: true}
    case 'loaded':
      return {...s, load: 'loaded', wait: 'pending'}
    case 'hello':
      return {...s, connected: true, hellos: s.hellos + 1, hadConnection: true, dismissed: false, refreshing: false}
    case 'slow':
      return s.wait === 'pending' ? {...s, wait: 'slow'} : s
    case 'wait timeout':
      return s.wait === 'slow' ? {...s, wait: 'timedOut'} : s
  }
}

type PageDoc = {_id: string; _type: string}

/**
 * The page's state lives in the URL, like Sanity's: `?preview=` is the site's path and
 * `?pane=` the document panel's pane chain (a structure path), so the panel is the
 * same panes as /structure, hosted here (PaneHrefContext maps their hrefs).
 */
export function Presentation({previewUrl, preview, panes, at, mainDocuments = [], viewport, perspective}: {previewUrl: string; preview?: string; panes: Pane[] | null; at?: number; mainDocuments?: MainDocument[]; viewport?: 'mobile'; perspective?: string}) {
  const t = useT()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const origin = new URL(previewUrl).origin
  const frame = useRef<HTMLIFrameElement>(null)
  // `?preview=` is anyone's link: a path on the preview site, or previewUrl's own path (never another site in the frame).
  if (!ownPath(preview)) preview = startPath(previewUrl)
  const [src, setSrc] = useState(() => frameSrc(preview, previewUrl))
  const [url, setUrl] = useState(src)
  const [typed, setTyped] = useState<string | null>(null)
  const [docs, setDocs] = useState<PageDoc[]>([])
  // Sanity's "Search list" over the documents on the page: by their preview titles.
  const [docsQuery, setDocsQuery] = useState('')
  const {data: schemas = []} = useQuery(schemasQuery)
  // The message listener below reads the schema as it is now, not as it was when it was added.
  const schemasRef = useRef(schemas)
  schemasRef.current = schemas
  const docData = useQueries({queries: docs.map((d) => docQuery(d._type, d._id))}).map((q) => q.data)
  const docTitles = docData.map((d) => (d ? previewTitle(d, schemaOf(schemas, d._type), t) : ''))
  // Sanity's "…" menu: by appearance on the page (as the site reported them), or last edited first.
  const [docsOrder, setDocsOrder] = useState<'appearance' | 'edited'>('appearance')
  const edited = (i: number) => docData[i]?._updatedAt ?? ''
  const order = docs.map((_, i) => i)
  if (docsOrder === 'edited') order.sort((a, b) => edited(b).localeCompare(edited(a)))
  const shownDocs = order.filter((i) => !docsQuery.trim() || docTitles[i]!.toLowerCase().includes(docsQuery.trim().toLowerCase())).map((i) => docs[i]!)
  const [missing, setMissing] = useState<string | null>(null)
  const previewRef = useRef(preview)
  previewRef.current = preview
  // A page opened together with a document (a location link, a URL naming both)
  // keeps that document in the panel, as Sanity's does; moving on in the site
  // brings the main document back.
  const keepPane = useRef<string | null>(panes?.some((p) => p.kind === 'doc') ? preview : null)
  const [s, send] = useReducer(reduce, initial)
  // The site said our bridge's hello: it is spoken to that way, and comlink stays off.
  const [bridge, setBridge] = useState(false)
  const bridgeRef = useRef(bridge)
  bridgeRef.current = bridge
  // The frame mounts after hydration: one rendered on the server can fire its load
  // event before React listens, and the overlay would wait forever.
  const [mounted, setMounted] = useState(false)
  // J46/J59: the tab shown under 900 px (lib/presentation-narrow.ts).
  const [narrowTab, setNarrowTab] = useState<NarrowTab>('preview')
  useEffect(() => setMounted(true), [])
  // Overlays only while the page has never connected since it loaded.
  const connecting = s.load === 'loaded' && !s.connected && !s.hadConnection && !s.dismissed

  useEffect(() => {
    if (s.load !== 'loading') return
    const timer = setTimeout(() => send({type: 'load timeout'}), LOAD_TIMEOUT)
    return () => clearTimeout(timer)
  }, [s.load, src])
  useEffect(() => {
    if (!connecting) return
    const timer = s.wait === 'pending' ? setTimeout(() => send({type: 'slow'}), SLOW_AFTER) : s.wait === 'slow' ? setTimeout(() => send({type: 'wait timeout'}), TIMEOUT_AFTER) : undefined
    return () => clearTimeout(timer)
  }, [connecting, s.wait])

  // The overlay says "check the browser console": this is what it finds there.
  useEffect(() => {
    if (s.load === 'timedOut') console.error(`The preview iframe hasn't finished loading after ${LOAD_TIMEOUT}ms (${src}).`)
  }, [s.load])
  useEffect(() => {
    if (connecting && s.wait === 'timedOut')
      console.error(`Unable to connect to the preview at ${origin}. The site has to answer Sanity's comlink handshake from this origin (<VisualEditing> of @sanity/visual-editing), or post {bp: 'preview', type: 'hello'} to its parent (see reference/preview-site/README.md).`)
  }, [connecting, s.wait])
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== origin || e.source !== frame.current?.contentWindow || e.data?.bp !== 'preview') return
      if (e.data.type === 'hello') (setBridge(true), send({type: 'hello'}))
      // The site asks for single-use preview tokens before each read (lib/preview-links.ts).
      if (e.data.type === 'tokens' && typeof e.data.id === 'string') {
        const reply = (tokens: string[] | null) => frame.current?.contentWindow?.postMessage({bp: 'studio', type: 'tokens', id: e.data.id, tokens}, origin)
        void mintPreviewTokens({data: Number(e.data.n) || 1}).then(reply, (err: Error) => (console.error(`Could not mint a preview token: ${err.message}`), reply(null)))
      }
      if (e.data.type === 'location' && ownPath(e.data.url)) onPage(e.data.url)
      // J59: a click on an outlined value opens its field in the panel.
      // At phone width the document tab follows, or the field opens in a hidden panel.
      // Checked as a comlink focus is (editPane): the page never puts another pane or a parameter into ?pane=.
      const pane = e.data.type === 'edit' ? editPane(e.data, (type) => !!schemaOf(schemasRef.current, type)) : null
      if (pane) {
        void navigate({to: '/presentation', search: (prev: Record<string, unknown>) => ({...prev, pane})})
        setNarrowTab((tab) => narrowTabAfter(tab, {type: 'open pane'}))
      }
      // Sanity's overlay keys while the page has the focus: Cmd/Ctrl+\ and a held Alt.
      if (e.data.type === 'overlays-toggle') setOverlays((o) => !o)
      if (e.data.type === 'alt' && typeof e.data.held === 'boolean') setAltHeld(e.data.held)
      if (e.data.type === 'documents' && Array.isArray(e.data.documents)) setDocs(e.data.documents.filter((d: PageDoc) => typeof d?._id === 'string' && typeof d?._type === 'string'))
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [origin])

  // J61: the site moved (a link, the URL bar, back): the URL follows it, and the panel
  // shows the page's main document; a route whose document is missing shows the
  // documents on the page and says so.
  const onPage = async (path: string) => {
    setUrl(new URL(path, origin).toString())
    setTyped(null)
    setDocs([])
    if (keepPane.current === path) {
      keepPane.current = null
      setMissing(null)
      return void navigate({to: '/presentation', search: (prev: Record<string, unknown>) => ({...prev, preview: path}), replace: true})
    }
    keepPane.current = null
    const pathname = path.split('?')[0]!
    const hit = matchRoute(mainDocuments, pathname)
    let pane: string | undefined
    const look = hit && mainDocumentLookup(hit, {path: pathname, origin})
    if (look) {
      // lib/presentation-routes.ts: by id, by a field (a plain value, else a slug's current), or by Sanity's filter.
      const doc =
        'id' in look
          ? await qc.fetchQuery(docQuery(look.type, look.id)).catch(() => undefined)
          : (('field' in look ? (await qc.fetchQuery(listQuery(look.type, 'updated', 1, {[look.field]: {eq: look.value}})).catch(() => undefined))?.docs[0] : undefined) ??
            (await findMainDocument(look.groq).catch(() => null)))
      if (doc?._publishedId) pane = `${doc._type};${doc._publishedId}`
    }
    setMissing(hit && !pane ? path : null)
    // As Sanity's: a page no route claims keeps the panel as it is.
    void navigate({to: '/presentation', search: (prev: Record<string, unknown>) => ({...prev, preview: path, ...(hit ? {pane} : {})}), replace: true})
  }

  // The URL bar: a path or a URL on the site's origin; the site navigates itself when
  // connected, else the frame loads it.
  const go = (value: string) => {
    let target: URL
    try {
      target = new URL(value, origin)
    } catch {
      return
    }
    if (target.origin !== origin) return setTyped(null)
    const path = target.pathname + target.search
    if (comlink.connected) comlink.go(path)
    else if (s.connected) frame.current?.contentWindow?.postMessage({bp: 'studio', type: 'navigate', url: path}, origin)
    else {
      setUrl(target.toString())
      send({type: 'reload'})
      setSrc(target.toString())
      setGeneration((g) => g + 1)
    }
    setTyped(null)
  }

  // J59: Sanity's Edit switch (and Alt, held, flips it; Cmd/Ctrl+\ toggles it): the outlines and click-to-edit.
  const [overlays, setOverlays] = useState(true)
  const [altHeld, setAltHeld] = useState(false)
  const overlaysOn = overlays !== altHeld
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Alt' && !e.repeat) setAltHeld(true)
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') (e.preventDefault(), setOverlays((o) => !o))
    }
    const up = (e: KeyboardEvent) => e.key === 'Alt' && setAltHeld(false)
    const reset = () => setAltHeld(false)
    addEventListener('keydown', down)
    addEventListener('keyup', up)
    addEventListener('blur', reset)
    return () => (removeEventListener('keydown', down), removeEventListener('keyup', up), removeEventListener('blur', reset))
  }, [])

  // J63: the site shows the perspective the document panel shows (its Published /
  // Draft chips set ?perspective=), told again on every hello.
  const shownPerspective = perspective === 'published' ? 'published' : 'drafts'
  const tell = useCallback((msg: Record<string, unknown>) => bridgeRef.current && frame.current?.contentWindow?.postMessage({bp: 'studio', ...msg}, origin), [origin])
  useEffect(() => {
    if (s.connected) tell({type: 'perspective', perspective: shownPerspective})
  }, [s.connected, s.hellos, shownPerspective, tell])
  useEffect(() => {
    if (s.connected) tell({type: 'overlays', enabled: overlaysOn && shownPerspective === 'drafts'})
  }, [s.connected, s.hellos, overlaysOn, shownPerspective, tell])

  // J59: the overlay label's icon is the document type's, as Sanity's (the desk's icon
  // for the type; Sanity's DocumentIcon when it has none): told once connected.
  const {data: desk} = useQuery(deskQuery)
  useEffect(() => {
    if (!s.connected) return
    const icons: Record<string, string> = {}
    const walk = (n: DeskNode) => (n.typeName && n.icon && !icons[n.typeName] && (icons[n.typeName] = iconBody(n.icon, n.iconSvg)), n.items?.forEach(walk))
    if (desk) walk(desk)
    tell({type: 'icons', icons, fallback: iconBody()})
  }, [s.connected, s.hellos, desk, tell])

  // J60: an edit to a document on the page reaches the site as it is typed (the
  // editor's cache changes before the save), not after the save comes back round.
  const pageIds = useRef(new Set<string>())
  pageIds.current = new Set(docs.map((d) => d._id))
  useEffect(() => {
    if (!s.connected || shownPerspective !== 'drafts') return
    return qc.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'success') return
      const [kind, id] = event.query.queryKey as [string, string]
      const doc = event.query.state.data as {_id?: string} | null | undefined
      if (kind === 'doc' && pageIds.current.has(id) && doc?._id) tell({type: 'doc', doc})
    })
  }, [s.connected, shownPerspective, qc, tell])

  // J62: a location link (or Back) changes ?preview=: the site goes there.
  useEffect(() => {
    if (preview === new URL(url).pathname + new URL(url).search) return
    if (panes?.some((p) => p.kind === 'doc')) keepPane.current = preview
    go(preview)
  }, [preview])

  // Pane hrefs (`/structure/…`) stay in Presentation: the chain goes in `?pane=`.
  const paneHref = useCallback((href: string) => {
    if (!href.startsWith('/structure')) return href
    const u = new URL(href, 'http://x')
    const splat = decodeURIComponent(u.pathname.replace(/^\/structure\/?/, ''))
    const q = new URLSearchParams(u.search)
    q.set('preview', previewRef.current)
    if (splat) q.set('pane', splat)
    return `/presentation?${q}`
  }, [])
  const docPane = panes && panes[panes.length - 1]?.kind === 'doc'
  const last = panes?.[panes.length - 1]
  const shareDoc = last?.kind === 'doc' ? {type: last.type, id: last.id} : null

  // A new frame each reload: assigning the same src to one still loading is ignored.
  const [generation, setGeneration] = useState(0)
  const reload = () => {
    send({type: 'reload'})
    setSrc(url)
    setGeneration((g) => g + 1)
  }
  // Sanity's refresh: a connected site reloads itself and says hello again; otherwise
  // the frame reloads.
  const refresh = () => {
    if (!s.connected) return reload()
    send({type: 'refresh'})
    if (comlink.connected) comlink.refresh()
    else frame.current?.contentWindow?.postMessage({bp: 'studio', type: 'refresh'}, origin)
  }

  // A next-sanity site (Sanity's comlink: <VisualEditing>, useLiveMode) beside our bridge:
  // a site that never says our hello is offered Sanity's handshake once its frame has loaded.
  const lastDoc = last?.kind === 'doc' ? last : null
  const comlink = usePresentationComlink({
    frame,
    origin,
    generation,
    enabled: mounted && !bridge && (s.load === 'loaded' || s.load === 'dismissed'),
    perspective: shownPerspective,
    overlays: overlaysOn,
    panelDoc: lastDoc?.id ?? null,
    focus: lastDoc?.path ? {id: lastDoc.id, path: lastDoc.path} : null,
    onConnected: () => send({type: 'hello'}),
    onFocus: () => setNarrowTab((tab) => narrowTabAfter(tab, {type: 'open pane'})),
    onPage: (path) => void onPage(path),
    onDocuments: setDocs,
    onOverlays: (enabled) => setOverlays(enabled !== altHeld),
    onReload: reload,
  })

  const busy = s.load === 'loading' || s.refreshing || connecting
  const status = s.load === 'loading' ? t('Loading.') : s.refreshing ? t('Refreshing.') : undefined
  // While an overlay covers the frame it is hidden too (as Sanity's), so a preview site
  // that is down never shows the browser's broken-page icon under the spinner.
  const blocked = s.load === 'loading' || s.load === 'timedOut' || connecting
  const [panelWidth, setPanelWidth] = usePanelWidth()
  return (
    <div className="presentation" data-narrow-tab={narrowTab} style={{'--presentation-panel-w': `${panelWidth}px`} as React.CSSProperties}>
      {/* J46: Sanity's narrow tab bar (under 900 px): one panel at a time, the page or the document. */}
      <div className="presentation-narrow-tabs" role="tablist" aria-label={t('Presentation')}>
        {NARROW_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            id={`presentation-narrow-tab-${tab}`}
            aria-controls={`presentation-narrow-panel-${tab}`}
            aria-selected={narrowTab === tab}
            tabIndex={narrowTab === tab ? 0 : -1}
            onClick={() => setNarrowTab(narrowTabAfter(narrowTab, {type: 'click', tab}))}
            onKeyDown={(e) => {
              const next = narrowTabAfter(narrowTab, {type: 'key', key: e.key})
              if (next === narrowTab) return
              e.preventDefault()
              setNarrowTab(next)
              document.getElementById(`presentation-narrow-tab-${next}`)?.focus()
            }}
          >
            {tab === 'preview' ? t('Presentation') : t('Structure')}
          </button>
        ))}
      </div>
      <section className="presentation-preview" id="presentation-narrow-panel-preview" aria-label={t('Presentation')}>
        <div className="presentation-toolbar">
          <label className="presentation-edit" data-tip={overlaysOn ? t('Disable edit overlay') : t('Enable edit overlay')} data-tip-keys="Alt">
            <span className="switch">
              <input type="checkbox" role="switch" checked={overlaysOn} onChange={(e) => setOverlays(e.target.checked !== altHeld)} />
              <span />
            </span>
            {t('Edit')}
          </label>
          {/* Sanity's: refresh, the URL and Open preview share one bordered field. */}
          <div className="presentation-url-group">
            <button type="button" className="icon-btn" aria-label={t('Refresh preview')} data-tip={status ?? t('Refresh preview')} aria-busy={s.refreshing || s.load === 'loading'} onClick={refresh}>
              <RefreshIcon />
            </button>
            <input
              className="input presentation-url"
              aria-label="URL"
              title={comlink.title || undefined}
              value={typed ?? url}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !acceptsWord(e)) go(e.currentTarget.value)
                if (e.key === 'Escape') setTyped(null)
              }}
              onBlur={() => setTyped(null)}
            />
            <a className="icon-btn" href={url} target="_blank" rel="noopener" aria-label={t('Open preview')} data-tip={t('Open preview')}>
              <LaunchIcon />
            </a>
          </div>
          {/* J64: Sanity's viewport toggle, kept in the URL (?viewport=mobile). */}
          <button
            type="button"
            className="icon-btn"
            aria-label={t('Toggle viewport size')}
            data-tip={viewport === 'mobile' ? t('Switch to full viewport') : t('Switch to narrow viewport')}
            aria-pressed={viewport === 'mobile'}
            onClick={() => void navigate({to: '/presentation', search: (prev: Record<string, unknown>) => ({...prev, viewport: viewport === 'mobile' ? undefined : ('mobile' as const)}), replace: true})}
          >
            {viewport === 'mobile' ? <Desktop /> : <Mobile />}
          </button>
          <ShareMenu doc={shareDoc} pageUrl={url} />
        </div>
        <div className="presentation-frame" data-viewport={viewport ?? 'desktop'} style={{cursor: busy ? 'wait' : undefined}}>
          {mounted && <iframe key={generation} ref={frame} src={src} title={t('Presentation')} style={{visibility: blocked ? 'hidden' : undefined}} onLoad={() => send({type: 'loaded'})} />}
          {s.load === 'loading' ? (
            <Status text={t('Loading.')} />
          ) : s.load === 'timedOut' ? (
            <div className="presentation-overlay error" role="alert">
              <div className="presentation-error">
                <h2>{t('An error occurred')}</h2>
                <p>{t('Could not connect to the preview')}</p>
                <div>
                  <button type="button" className="btn" onClick={reload}>
                    {t('Retry')}
                  </button>
                  <button type="button" className="btn continue" onClick={() => send({type: 'continue'})}>
                    {t('Continue anyway')}
                  </button>
                </div>
              </div>
            </div>
          ) : connecting && s.wait === 'pending' ? (
            <Status text={t('Loading.')} />
          ) : connecting ? (
            <div className="presentation-overlay connecting" data-timed-out={s.wait === 'timedOut' || undefined}>
              <div className="presentation-status" role="status" data-tone={s.wait === 'timedOut' ? 'caution' : undefined}>
                <span className="spinner" aria-hidden="true" />
                {s.wait === 'timedOut' ? t('Unable to connect, check the browser console for more information.') : t('Connecting.')}
              </div>
              {s.wait === 'timedOut' && (
                <button type="button" className="btn danger" onClick={() => send({type: 'continue'})}>
                  {t('Continue anyway')}
                </button>
              )}
            </div>
          ) : null}
        </div>
      </section>
      <PanelResizer width={panelWidth} onWidth={setPanelWidth} />
      <PaneHrefContext.Provider value={paneHref}>
        {docPane ? (
          <aside className="presentation-panel docked" id="presentation-narrow-panel-content" aria-label={t('Document')}>
            <InPresentationContext.Provider value={true}>
              <LoadedAtContext.Provider value={at}>
                <Structure panes={panes} widthHint={325} />
              </LoadedAtContext.Provider>
            </InPresentationContext.Provider>
          </aside>
        ) : (
          <aside className="presentation-panel" id="presentation-narrow-panel-content" aria-label={t('Documents on this page')}>
            {missing && (
              <p className="presentation-missing" role="status">
                <WarningOutline /> <span>{t('Missing a main document for')} <code>{missing}</code></span>
              </p>
            )}
            <div className="presentation-panel-head">
              <h2>{t('Documents on this page')}</h2>
              <DocsOrderMenu order={docsOrder} onOrder={setDocsOrder} />
            </div>
            <PageDocsSearch query={docsQuery} onQuery={setDocsQuery} />
            {shownDocs.length ? (
              <div className="presentation-docs">
                {shownDocs.map((d) => (
                  <RefPreview key={d._id} type={d._type} id={d._id} href={`/structure/${d._type};${d._id}`} selected={false} />
                ))}
              </div>
            ) : (
              <p className="presentation-empty">{t('No matching documents')}</p>
            )}
          </aside>
        )}
      </PaneHrefContext.Provider>
    </div>
  )
}

/**
 * J64, Sanity's share menu: sharing on/off, a QR code of the shared link, Copy
 * preview link. Barkpark links one document, draft included, for 24 hours; the
 * shared page shows the panel's document as it is now. An editor who may write may
 * share (Barkpark #22488) and stop what they shared (#22556); a read-only seat sees why not.
 */
function ShareMenu({doc, pageUrl}: {doc: {type: string; id: string} | null; pageUrl: string}) {
  const t = useT()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const key = doc && `bp-share:${doc.type}:${doc.id}`
  const {data: state, refetch} = useQuery({queryKey: ['share', doc?.type, doc?.id], queryFn: () => shareState({data: doc!}), enabled: open && !!doc, staleTime: 0})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const remembered = (): {token: string; id: string; expiresAt?: string} | null => {
    try {
      return key ? JSON.parse(localStorage.getItem(key) ?? 'null') : null
    } catch {
      return null
    }
  }
  const mine = remembered()
  // Barkpark lists links only to an admin: otherwise the one this browser made, while live.
  const active = !state?.allowed ? [] : state.listed ? state.active : mine?.expiresAt && Date.parse(mine.expiresAt) > Date.now() ? [{id: mine.id, expiresAt: mine.expiresAt}] : []
  const token = mine && active.some((l) => l.id === mine.id) ? mine.token : null
  const on = active.length > 0
  // The link this browser made (the QR's), else the one that lasts longest: when it stops working.
  const until = active.find((l) => l.id === mine?.id)?.expiresAt ?? active.reduce<string | undefined>((last, l) => (!last || l.expiresAt > last ? l.expiresAt : last), undefined)
  const locale = useLocale()
  const workspaceZone = useWorkspaceZone()
  const browserZone = useZone()
  useNow() // a render every 30 s keeps the time left current
  const expiry = on && until ? linkExpiry(until, t, intlTag(locale), Date.now(), workspaceZone ?? browserZone) : null
  const url = token ? `${pageUrl}${pageUrl.includes('?') ? '&' : '?'}bp-share=${token}` : null
  useEffect(() => {
    if (!url) return setQr(null)
    let live = true
    void import('qrcode').then((QR) => QR.toDataURL(url, {margin: 1, width: 216}).then((d) => live && setQr(d)))
    return () => void (live = false)
  }, [url])
  const toggle = async () => {
    if (!doc) return
    setBusy(true)
    setError(null)
    try {
      if (on) {
        if (!(await revokeShares({data: active.map((l) => l.id)})))
          throw new Error(t('Only an admin can stop a shared link. It stops working by itself {when}.', {when: new Date(active[0]!.expiresAt).toLocaleString()}))
        if (key) localStorage.removeItem(key)
      } else {
        // The draft when there is one: the link shows what the editor sees.
        const draft = qc.getQueryData<{_draft?: boolean}>(['doc', doc.id])?._draft
        const link = await mintShare({data: {type: doc.type, id: draft ? `drafts.${doc.id}` : doc.id}})
        if (key) localStorage.setItem(key, JSON.stringify({token: link.token, id: link.id, expiresAt: link.expiresAt}))
      }
      await refetch()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const why = !doc ? t('Open a document to share its page') : state && !state.allowed ? t("You don't have permission to share previews.") : undefined
  return (
    <div className="menu-wrap" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && close()} onKeyDown={(e) => open && e.key === 'Escape' && (e.stopPropagation(), close())}>
      <button type="button" className="icon-btn" aria-label={t('Share this preview')} data-tip={t('Share this preview')} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Share />
      </button>
      {open && (
        <DialogBox className="popover share-preview" aria-label={t('Share this preview')} onClose={close}>
          <label className="share-toggle" title={why ?? (on ? t('Disable sharing') : t('Enable sharing'))}>
            <span className="switch">
              {/* Busy is aria-disabled, not disabled: a control turning disabled drops focus, and the popover closes on blur. */}
              <input type="checkbox" role="switch" checked={on} disabled={!!why || !state} aria-disabled={busy || undefined} onChange={() => !busy && void toggle()} />
              <span />
            </span>
            <span>
              {t('Share this preview')}
              <small>{t('with anyone who has the link')}</small>
            </span>
          </label>
          {expiry && <p className="share-why share-expiry">{expiry}</p>}
          {(why || error) && (
            <p className="share-why" role={error ? 'alert' : undefined}>
              {error ?? why}
            </p>
          )}
          <div className="share-qr">{qr ? <img src={qr} alt={t('A QR Code which encodes the URL: {url}', {url: url!})} /> : <span aria-hidden="true">{t('QR code will appear here')}</span>}</div>
          <p className="share-note">{t('Scan the QR Code to open the preview on your phone.')}</p>
          <hr />
          <button
            type="button"
            className="menu-item"
            disabled={!url}
            onClick={() =>
              void writeClipboardText(url!)
                .then(() => toast({title: t('The URL is copied to the clipboard')}))
                .catch(() => toast({tone: 'critical', title: t('Copy failed')}))
            }
          >
            {t('Copy preview link')}
          </button>
        </DialogBox>
      )}
    </div>
  )
}

function Status({text}: {text: string}) {
  return (
    <div className="presentation-overlay">
      <div className="presentation-loading" role="status">
        <span className="spinner" aria-hidden="true" />
        {text}
      </div>
    </div>
  )
}

/** "Search list" over the documents on the page, as Sanity's panel (and our lists) has it. */
function PageDocsSearch({query, onQuery}: {query: string; onQuery: (q: string) => void}) {
  const t = useT()
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="search">
      <span className="search-icon">
        <Search />
      </span>
      <input ref={input} type="search" aria-label={t('Search list')} placeholder={t('Search list')} value={query} onChange={(e) => onQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && onQuery('')} />
      {query && (
        <button type="button" className="icon-btn search-clear" aria-label={t('Clear search')} onClick={() => (input.current?.focus(), onQuery(''))}>
          <Close />
        </button>
      )}
    </div>
  )
}

function DocsOrderMenu({order, onOrder}: {order: 'appearance' | 'edited'; onOrder: (o: 'appearance' | 'edited') => void}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <div className="menu-wrap" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <button type="button" className="icon-btn" aria-label={t('Sort documents')} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Ellipsis />
      </button>
      {open && (
        <MenuPopover className="popover menu presentation-order" onClose={() => setOpen(false)}>
          {(['appearance', 'edited'] as const).map((o) => (
            <button key={o} type="button" role="menuitemradio" aria-checked={order === o} className="menu-item check" onClick={() => (onOrder(o), setOpen(false))}>
              {o === 'appearance' ? t('By appearance') : t('Last edited')}
            </button>
          ))}
        </MenuPopover>
      )}
    </div>
  )
}

// Sanity's Presentation: the divider between the preview and the panel drags, and the
// split holds across reloads (it keeps it in localStorage too). The panel starts at a
// quarter of the window, never narrower than 325 px (Sanity's: 325 at 1024 and 1300,
// 360 at 1440, 480 at 1920); the preview keeps at least 360 px. Like Sanity's, the split
// is kept as a share of the window from its first layout on: a wider window, a wider
// panel (opened at 1024, 325 px; widened to 1280, 406 px), now and after a reload.
const PANEL_KEY = 'presentation/panel-share'
const OLD_PANEL_KEY = 'presentation/panel-width' // pixels, before the share
const PANEL_MIN = 325
const PREVIEW_MIN = 360
const clampPanel = (w: number, total: number) => Math.round(Math.max(PANEL_MIN, Math.min(w, total - PREVIEW_MIN)))
const keepShare = (share: number) => {
  try {
    localStorage.setItem(PANEL_KEY, String(share))
  } catch {}
}
function usePanelWidth(): [number, (w: number) => void] {
  const [share, setShare] = useState<number | null>(null)
  const [windowWidth, setWindowWidth] = useState(0)
  useEffect(() => {
    const measure = () => setWindowWidth(window.innerWidth)
    measure()
    addEventListener('resize', measure)
    const total = window.innerWidth
    let kept = 0
    try {
      kept = Number(localStorage.getItem(PANEL_KEY)) || Number(localStorage.getItem(OLD_PANEL_KEY)) / total
    } catch {}
    const first = kept > 0 && kept < 1 ? kept : clampPanel(total / 4, total) / total
    if (first !== kept) keepShare(first)
    setShare(first)
    return () => removeEventListener('resize', measure)
  }, [])
  const set = useCallback((w: number) => {
    const next = w / window.innerWidth
    setShare(next)
    keepShare(next)
  }, [])
  return [share === null || !windowWidth ? PANEL_MIN : clampPanel(share * windowWidth, windowWidth), set]
}

function PanelResizer({width, onWidth}: {width: number; onWidth: (w: number) => void}) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const total = () => ref.current?.parentElement?.getBoundingClientRect() ?? {right: window.innerWidth, width: window.innerWidth}
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const box = total()
    const move = (ev: PointerEvent) => onWidth(clampPanel(box.right - ev.clientX, box.width))
    const up = () => (el.removeEventListener('pointermove', move), el.removeEventListener('pointerup', up), el.removeEventListener('pointercancel', up))
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    const box = total()
    const next = {ArrowLeft: width + 16, ArrowRight: width - 16, Home: box.width - PREVIEW_MIN, End: PANEL_MIN}[e.key]
    if (next === undefined) return
    e.preventDefault()
    onWidth(clampPanel(next, box.width))
  }
  return (
    <div
      ref={ref}
      className="presentation-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('Resize the panel')}
      aria-valuenow={width}
      aria-valuemin={PANEL_MIN}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
    />
  )
}
