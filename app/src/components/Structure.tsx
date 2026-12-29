import {tabTitle} from '../lib/tab-title'
import {studioName} from '../lib/studio-name'
import {createContext, Fragment, useCallback, useContext, useDeferredValue, useId, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {usePrefetchDocEditors} from './DocEditors'
import {MenuPopover} from './FocusScopes'
import {keepPreviousData, useQuery, useQueryClient} from '@tanstack/react-query'
import {cachedDoc, deskQuery, restQuery, docQuery, docTitle, isFixed, isSingleton, LIST_MAX, LIST_PAGE, listQuery, listSearchQuery, orderingSort, previewTitle, publishedListQuery, publishedQuery, refTypesOf, schemaOf, schemasQuery, type Doc, type Schema} from '../lib/data'
import {historyQuery} from '../lib/history'
import {defaultSortOf, defaultViewOf, deskIndex, emptyListText, listChoices, listFilter, newDocPreset, paneTitleOf, rootDesk, unsupportedOps, type DeskNode} from '../lib/desk'
import {newDocHref, usePublishedPerspective} from '../lib/perspective'
import {announce} from '../lib/announce'
import {acceptsWord} from '../lib/hotkeys'
import {ListPrefsContext, useListPrefs, type Sort, type View} from '../lib/list-prefs'
import {collapsed, NARROW, NarrowContext, OpenedPanesContext} from '../lib/layout'
import {useLive} from '../lib/live'
import {flushOnUnload} from '../lib/edits'
import {choicesFor, startNew, templateChoice, type Choice} from '../lib/templates'
import {studioDesk} from '../lib/structure-config'
import {toast} from './Toasts'
import {useCanWrite} from '../lib/session'
import {focusFirstField} from '../lib/focus'
import {closeFrom, closeSplit, isSplit, openAfter, paneKey, paneKeyAt, panesPath, type Pane} from '../lib/panes'
import {DocumentPane, usePrefetchDocPane} from './DocPane'
import {FocusModeContext, useFocusMode} from './FocusMode'
import {DeskIcon} from './DeskIcon'
import {Add, ArrowLeft, ChevronRight, Close, Ellipsis, Search, Sort as SortIcon, Stack, StackCompact, WarningOutline} from './icons'
import {DocPreview, RefsPrimed, useTitleRefs} from './Preview'
import {usePrimed} from '../lib/prime'
import {mediaRefs, textRefs} from '../lib/preview'
import {BulkBar} from './BulkBar'
import {MissingFixedRows} from './MissingFixedRows'
import {missingFixed, showsMissing} from '../lib/fixed-documents'
import {useOrderableRows} from './OrderableRows'
import {RANK_SORT} from '../lib/order-rank'
import {MAX_SELECTED} from '../lib/bulk'
import {AvatarStack} from './Presence'
import {usePresences, type Presence} from '../lib/presence'
import {InPresentationContext, PaneLink, usePaneNavigate} from './PaneLink'
import {PaneBoundary, ReadErrorCard} from './PaneError'
import {collate, t as tBrowser, useLocale, useT, type Locale} from '../lib/i18n'

// How long a list search's result count waits after the last key before it is announced.
const SEARCH_COUNT_SETTLE_MS = 600

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/** Width of the pane area. Starts from the server's hint (cookie) so SSR and the first paint agree. */
function usePaneWidth(hint: number) {
  const ref = useRef<HTMLElement>(null)
  const [width, setWidth] = useState(hint)
  useIsoLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      setWidth(el.clientWidth)
      document.cookie = `bp_vw=${el.clientWidth}; path=/; max-age=31536000; samesite=lax`
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, width] as const
}

/** A list longer than this draws only the rows near the view (RowWindow); a first page (LIST_PAGE) draws all. */
const WINDOW_FROM = 150
/** Rows drawn past each edge of the view. */
const OVERSCAN = 30
/**
 * ArrowDown steps rowKeys kept while more rows were loading (the list's data-pending): once
 * they are drawn, focus goes on by that many from the row that has it. Run by ListPane after
 * a render and by RowWindow once it has given focus back.
 */
function takePendingSteps(list: HTMLElement | null) {
  const n = Number(list?.dataset.pending) || 0
  if (!list || !n || list.hasAttribute('data-more')) return
  if (document.activeElement === document.body) return // RowWindow is still giving focus back
  const from = (document.activeElement as HTMLElement | null)?.closest?.('a[href]')
  delete list.dataset.pending
  if (!from || !list.contains(from)) return // the editor went elsewhere: the steps are dropped
  const links = [...list.querySelectorAll<HTMLAnchorElement>('[role="listitem"] a[href]')]
  const to = links[Math.min(links.length - 1, links.indexOf(from as HTMLAnchorElement) + n)]
  to?.focus()
  to?.scrollIntoView({block: 'nearest'})
}

/** rowKeys → RowWindow: Home / End in a windowed list (detail 'first' or 'last'). */
const GO_END = 'rowwindow-go'

/**
 * A long list's rows, drawn only near the view as Sanity's are, between two spacers that
 * keep the scroll height: with 2,000 rows drawn, a list search key waited 200-290 ms at 4x
 * CPU for React to remove a thousand of them (Sanity: 30-50). The window follows the pane's
 * scroll; its row height is the drawn rows' average.
 */
function RowWindow({rows, renderRow, focused}: {rows: Doc[]; renderRow: (d: Doc, i: number) => ReactNode; focused: {current: string | null}}) {
  const before = useRef<HTMLDivElement>(null)
  // The list grew into its window (past WINDOW_FROM): every row was drawn anew, and the one
  // that had focus (a keyboard walk down the first page) lost it to the page. It gets it back
  // once the window draws it.
  const refocus = useRef<string | null | undefined>(undefined)
  useLayoutEffect(() => {
    // On mount (the old rows are gone by now): was focus in one of them?
    if (refocus.current === undefined) refocus.current = document.activeElement === document.body ? focused.current : null
    const href = refocus.current
    if (!href) return
    if (document.activeElement !== document.body) return void (refocus.current = null)
    const link = before.current?.parentElement?.querySelector<HTMLAnchorElement>(`[role="listitem"] a[href="${CSS.escape(href)}"]`)
    if (link) (refocus.current = null), link.focus({preventScroll: true}), takePendingSteps(link.closest('.list-rows'))
  })
  const after = useRef<HTMLDivElement>(null)
  const rowH = useRef(49)
  const [win, setWin] = useState({start: 0, end: Math.min(rows.length, 2 * OVERSCAN)})
  const n = rows.length
  const start = Math.min(win.start, n)
  const end = Math.min(win.end, n)
  useLayoutEffect(() => {
    const a = before.current
    const b = after.current
    const list = a?.closest<HTMLElement>('.list-rows')
    if (!a || !b || !list) return
    let frame = 0
    const place = () => {
      frame = 0
      const top = a.getBoundingClientRect().bottom
      const drawn = end - start
      if (drawn > 0) rowH.current = Math.max(20, (b.getBoundingClientRect().top - top) / drawn)
      const from = top - list.getBoundingClientRect().top + list.scrollTop - start * rowH.current
      const first = Math.floor((list.scrollTop - from) / rowH.current)
      const last = Math.ceil((list.scrollTop - from + list.clientHeight) / rowH.current)
      // Redrawn only once the view comes within half the overscan of an edge: a few frames
      // mount a batch of rows instead of every frame mounting one or two.
      const near = (first - start < OVERSCAN / 2 && start > 0) || (end - last < OVERSCAN / 2 && end < n) || first >= end || last <= start
      if (near || end > n) setWin({start: Math.max(0, first - OVERSCAN), end: Math.min(n, Math.max(0, last) + OVERSCAN)})
    }
    const onScroll = () => (frame ||= requestAnimationFrame(place))
    place()
    list.addEventListener('scroll', onScroll, {passive: true})
    const ro = new ResizeObserver(onScroll)
    ro.observe(list)
    return () => {
      list.removeEventListener('scroll', onScroll)
      ro.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [n, start, end])
  // Home / End: scroll there, and focus that row once the window has drawn it.
  const focusEnd = useRef<'first' | 'last' | null>(null)
  const [, redraw] = useState(0)
  useLayoutEffect(() => {
    const list = before.current?.closest<HTMLElement>('.list-rows')
    if (!list) return
    const go = (e: Event) => {
      focusEnd.current = (e as CustomEvent<'first' | 'last'>).detail
      list.scrollTop = focusEnd.current === 'first' ? 0 : list.scrollHeight
      redraw((k) => k + 1) // already drawn there: focus it now
    }
    list.addEventListener(GO_END, go)
    return () => list.removeEventListener(GO_END, go)
  }, [])
  useLayoutEffect(() => {
    const want = focusEnd.current
    if (!want || (want === 'first' ? start > 0 : end < n)) return
    focusEnd.current = null
    const links = [...before.current!.parentElement!.querySelectorAll<HTMLAnchorElement>('[role="listitem"] a[href]')]
    const row = want === 'first' ? links[0] : links.at(-1)
    row?.focus()
    row?.scrollIntoView({block: 'nearest'})
  })
  return (
    <>
      <div ref={before} role="none" style={{height: start * rowH.current}} />
      {rows.slice(start, end).map((d, k) => renderRow(d, start + k))}
      <div ref={after} role="none" style={{height: (n - end) * rowH.current}} />
    </>
  )
}

export function Structure({panes, widthHint}: {panes: Pane[]; widthHint: number}) {
  const [ref, width] = usePaneWidth(widthHint)
  usePrefetchDocEditors()
  usePrefetchDocPane()
  useEffect(() => {
    addEventListener('pagehide', flushOnUnload)
    return () => removeEventListener('pagehide', flushOnUnload)
  }, [])
  // Sanity's structure tool: Ctrl/Cmd+S says edits save themselves (one toast, however
  // often it is pressed) instead of the browser's Save page dialog.
  useEffect(() => {
    const save = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 's') return
      e.preventDefault()
      toast({key: 'auto-save-message', title: tBrowser('Your work is automatically saved!')})
    }
    addEventListener('keydown', save)
    return () => removeEventListener('keydown', save)
  }, [])
  const {data: schemas = []} = useQuery(schemasQuery)
  // Lists render reference subtitles too: keep those targets live even after
  // the document pane closes (J23).
  const refTypes = (type: string) =>
    (schemaOf(schemas, type)?.fields ?? []).flatMap((f) => [...refTypesOf(f), ...refTypesOf(f.of)])
  useLive(
    panes.flatMap((p) => (p.kind === 'doc' ? [p.id] : [])),
    // J40: an open document also listens for its comments.
    [...panes.flatMap((p) => (!('type' in p) || !schemaOf(schemas, p.type) ? [] : [p.type, ...refTypes(p.type)])), ...(panes.some((p) => p.kind === 'doc') ? ['studioComment'] : [])],
  )
  // Remembering a field in the URL is not pane navigation. Keep an expanded
  // earlier split open while its field path updates, or typing loses its input.
  const flat = panes.map((p) => p.kind === 'doc' ? {...p, path: undefined} : p)
  const path = panesPath(flat)
  // A clicked strip takes focus until the path changes.
  const [focus, setFocus] = useState<{path: string; index: number} | null>(null)
  const focusIndex = focus?.path === path ? focus.index : panes.length - 1
  // The panes the editor folded by their title (Sanity's PaneHeader), each by its own path,
  // so a fold stays while panes open or close after it.
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set())
  const paneIds = flat.map((_, i) => panesPath(flat.slice(0, i + 1)))
  const foldedAt = useRef<number | null>(null)
  const isCollapsed = collapsed(
    panes.map((p) => (p.kind === 'doc' && p.inspect && p.inspect !== 'on' ? 'docInspect' : p.kind)),
    width,
    focusIndex,
    paneIds.map((id) => folded.has(id)),
  )
  const fold = (i: number) => {
    setFolded((s) => new Set(s).add(paneIds[i]!))
    if (focusIndex === i) setFocus(null)
    foldedAt.current = i
  }
  const unfold = (i: number) => {
    setFolded((s) => {
      const next = new Set(s)
      next.delete(paneIds[i]!)
      return next
    })
    setFocus({path, index: i})
  }
  const chain = useRef({path: '', keys: [] as string[]})
  const opened = useRef(new Set<string>())
  if (chain.current.path !== path) {
    const keys = panes.map(paneKeyAt)
    opened.current = new Set(keys.filter((k) => !chain.current.keys.includes(k)))
    chain.current = {path, keys}
  }
  useEffect(() => void (opened.current = new Set()), [path])
  const previousPath = useRef(path)
  useIsoLayoutEffect(() => {
    const moved = previousPath.current !== path
    previousPath.current = path
    const area = ref.current
    // A folded pane's title button is gone: keyboard focus moves to its strip.
    const strip = foldedAt.current === null ? null : area?.querySelector<HTMLElement>(`[data-pane-collapsed][data-pane-index="${foldedAt.current}"]`)
    foldedAt.current = null
    if (strip && document.activeElement === document.body) strip.focus({preventScroll: true})
    const pane = area?.querySelector<HTMLElement>(`[data-pane-index="${focusIndex}"]`)
    if (!area || !pane) return
    // Expanding replaces the strip; following/closing a pane can remove the
    // focused link too. Keep keyboard navigation in the pane that replaces it.
    if ((moved || focus?.path === path) && document.activeElement === document.body) {
      pane.tabIndex = -1
      pane.focus({preventScroll: true})
    }
    // An arbitrarily long chain cannot fit all its strips beside the editor.
    // Scroll the pane area, not the page, and reveal the whole active pane.
    const bounds = area.getBoundingClientRect()
    const target = pane.getBoundingClientRect()
    if (target.right > bounds.right) area.scrollLeft += target.right - bounds.right
    else if (target.left < bounds.left) area.scrollLeft += target.left - bounds.left
  }, [path, focusIndex, focus, folded, width, ref])

  // J42: a narrow window shows only the last pane; its back link walks the URL back.
  const narrow = width < NARROW
  // J26: focus mode shows one document pane alone, until the panes change.
  const [focusMode, setFocusMode] = useState<{path: string; index: number} | null>(null)
  const focused = focusMode?.path === path && panes[focusMode.index]?.kind === 'doc' ? focusMode.index : null
  const focusCtx = useMemo(() => ({focused, toggle: (i: number) => setFocusMode(focused === i ? null : {path, index: i})}), [focused, path])
  // Every pane but the last folds by its title, where panes sit side by side.
  const foldCtx = !narrow && focused === null ? {fold, last: panes.length - 1} : null
  return (
    <NarrowContext.Provider value={narrow}>
      <FoldContext.Provider value={foldCtx}>
      <OpenedPanesContext.Provider value={opened}>
      <FocusModeContext.Provider value={focusCtx}>
      <main className="panes" ref={ref} data-testid="panes" data-narrow={narrow ? '' : undefined} data-focus-mode={focused !== null ? '' : undefined}>
        <TabTitle pane={panes[panes.length - 1]} />
        {panes.map((pane, i) => {
          // Every branch is the same keyed Fragment, its pane in the second slot, so turning
          // focus mode on or off keeps the pane mounted (and its focus).
          const shown = focused !== null ? i === focused : narrow ? i === panes.length - 1 : true
          const view = (
            <PaneBoundary kind={pane.kind}>
              <PaneView panes={panes} index={i} />
            </PaneBoundary>
          )
          const open = focused === null && !narrow
          return (
            <Fragment key={paneKeyAt(pane, i)}>
              {/* Sanity's divider: drag it to widen or narrow the pane on its left. */}
              {open && i > 0 && !isCollapsed[i - 1] && !isCollapsed[i] && <PaneResizer />}
              {open && isCollapsed[i] ? <Strip pane={pane} index={i} onOpen={() => unfold(i)} /> : shown && view}
            </Fragment>
          )
        })}
        {!narrow && focused === null && panes[panes.length - 1].kind !== 'doc' && <div className="pane filler" />}
      </main>
      </FocusModeContext.Provider>
      </OpenedPanesContext.Provider>
      </FoldContext.Provider>
    </NarrowContext.Provider>
  )
}

/** J42: in a narrow window, the way back: the URL without this pane's group (Sanity's BackLink). */
function BackLink({panes, index}: {panes: Pane[]; index: number}) {
  const narrow = useContext(NarrowContext)
  const t = useT()
  if (!narrow || index === 0) return null
  let start = index
  while (start > 1 && (panes[start] as {sibling?: boolean}).sibling) start--
  return (
    <PaneLink href={panesPath(panes.slice(0, start))} className="icon-btn back-link" aria-label={t('Back')} data-testid="pane-back">
      <ArrowLeft />
    </PaneLink>
  )
}

/** B12: a desk node by id, when the workspace has a declared desk. */
function useDeskNode(id: string | undefined): DeskNode | undefined {
  const {data: desk} = useQuery(deskQuery)
  const index = useMemo(() => {
    const root = rootDesk(desk, studioDesk())
    return root ? deskIndex(root) : undefined
  }, [desk])
  return id ? index?.get(id) : undefined
}

function usePaneTitle(pane: Pane) {
  const t = useT()
  const {data: schemas = []} = useQuery(schemasQuery)
  const {data: desk} = useQuery(deskQuery)
  const node = useDeskNode(pane.kind === 'types' ? undefined : pane.node)
  const {data: treeParent} = useQuery({...docQuery(pane.kind === 'list' ? pane.type : '', pane.kind === 'list' ? pane.treeParent ?? '' : ''), enabled: pane.kind === 'list' && !!pane.treeParent && !node?.child})
  const published = usePublishedPerspective()
  const id = pane.kind === 'doc' ? pane.id : ''
  const type = pane.kind === 'doc' ? pane.type : ''
  const known = !!schemaOf(schemas, type)
  const {data: live} = useQuery({...publishedQuery(type, id), enabled: pane.kind === 'doc' && known && published})
  const {data: draft} = useQuery({...docQuery(type, id), enabled: pane.kind === 'doc' && known && (!published || live === null)})
  // J04: Published with no published version: named by its draft, as Sanity's.
  const doc = published ? (live === null && draft ? draft : live) : draft
  // J32: a doc someone deleted is "Untitled", as Sanity's (its pane reads this history already).
  const {data: revisions} = useQuery({...historyQuery(type, id), enabled: pane.kind === 'doc' && known && doc === null})
  // J56: a title path through a reference ("author.name") reads its target.
  const titleRefs = useTitleRefs(pane.kind === 'doc' ? doc : treeParent)
  if (pane.kind === 'types') return desk?.title ?? t('Content')
  if (pane.kind === 'menu' || pane.kind === 'component') return paneTitleOf(node) ?? pane.node
  // J18: a child list is titled by its declaration ("Posts"), its parent list by its own ("Authors").
  if (pane.kind === 'list' && pane.treeParent && node?.child) return node.child.title ?? schemaOf(schemas, pane.type)?.title ?? pane.type
  if (pane.kind === 'list' && pane.treeParent) return previewTitle(treeParent, schemaOf(schemas, pane.type), t, titleRefs)
  if (pane.kind === 'list' && node?.child) return node.listTitle ?? paneTitleOf(node) ?? pane.type
  if (pane.kind === 'list') return paneTitleOf(node) ?? schemaOf(schemas, pane.type)?.title ?? t('Unknown pane type')
  const schema = schemaOf(schemas, pane.type)
  if (!schema) return t('Unknown document type')
  if (doc === null) return revisions?.[0]?.action === 'delete' && !published ? t('Untitled') : t('The document was not found')
  // A desk singleton is named by its desk row (Sanity's S.document().title()).
  if (pane.node && node?.title) return node.title
  return doc && schema ? docTitle(doc, schema, t, titleRefs) : previewTitle(doc, schema, t, titleRefs)
}

/** The last pane owns the tab title, including cached edits and browser history. */
function TabTitle({pane}: {pane: Pane}) {
  const title = usePaneTitle(pane)
  useEffect(() => {
    document.title = tabTitle(title, studioName)
    return () => { document.title = studioName }
  }, [title])
  return null
}

function Strip({pane, index, onOpen}: {pane: Pane; index: number; onOpen: () => void}) {
  const t = useT()
  const title = usePaneTitle(pane)
  return (
    <div
      className="pane strip"
      role="button"
      tabIndex={0}
      aria-label={t('Expand {title}', {title})}
      data-testid="pane-strip"
      data-pane-index={index}
      data-pane-collapsed=""
      onClick={onOpen}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen())}
    >
      <div className="strip-title">{title}</div>
    </div>
  )
}

function PaneView({panes, index}: {panes: Pane[]; index: number}) {
  const pane = panes[index]
  const t = useT()
  const {focused} = useFocusMode()
  const {data: schemas = []} = useQuery(schemasQuery)
  const inPresentation = useContext(InPresentationContext)
  // e2e probe (J50): this pane throws while rendering, as a bug would.
  if ((globalThis as {__crashPane?: string}).__crashPane === paneKey(pane)) throw new Error(`e2e probe: ${paneKey(pane)} crashed`)
  const next = panes[index + 1]
  if (pane.kind === 'types' || pane.kind === 'menu') return <RootPane panes={panes} index={index} />
  if (pane.kind === 'component') return <ComponentPane panes={panes} index={index} id={pane.node} />
  // J02: Sanity's words. A document of a type the schema lacks, or a list pane of one.
  if (!schemaOf(schemas, pane.type)) return (
    <section className="pane" data-pane-index={index}>
      <header className="pane-header"><BackLink panes={panes} index={index} /><span className="title">{pane.kind === 'doc' ? t('Unknown document type') : t('Unknown pane type')}</span></header>
      <div className="pane-body pane-not-found">
        {pane.kind === 'doc' ? (
          <>
            <h2>{t('Unknown document type:')} <code>{pane.type}</code></h2>
            <p>
              {t('This document has the schema type')} <code>{pane.type}</code>
              {t(', which is not defined as a type in the local content studio schema.')}
            </p>
          </>
        ) : (
          <>
            <h2>{t('Unknown pane type')}</h2>
            <p>
              {t('Structure item of type')} <code>{pane.type}</code> {t('is not a known entity.')}
            </p>
          </>
        )}
        <PaneLink className="btn" href={closeFrom(panes, index)}>{t('Go back')}</PaneLink>
      </div>
    </section>
  )
  if (pane.kind === 'list')
    return <ListPane panes={panes} index={index} type={pane.type} node={pane.node} treeParent={pane.treeParent} selected={next?.kind === 'doc' ? next.id : next?.kind === 'list' ? next.treeParent : undefined} />
  return (
    <DocumentPane
      panes={panes}
      index={index}
      split={isSplit(panes, index)}
      closeHref={isSplit(panes, index) ? closeSplit(panes, index) : closeFrom(panes, index)}
      header={
        <span className="title-row">
          {/* Presentation's document pane closes from its header instead, as Sanity's. */}
          {!inPresentation && <BackLink panes={panes} index={index} />}
          {focused === index ? <FocusCrumbs panes={panes} index={index} /> : <PaneTitle pane={pane} index={index} />}
        </span>
      }
      closeIcon={<Close />}
    />
  )
}

/**
 * J26: in focus mode the title line is Sanity's breadcrumb: the panes it hides, each a
 * way back to there (which ends focus mode), then this document.
 */
function FocusCrumbs({panes, index}: {panes: Pane[]; index: number}) {
  const t = useT()
  const navigate = usePaneNavigate()
  return (
    <nav className="focus-crumbs" aria-label={t('Breadcrumb')}>
      {panes.slice(0, index).map((p, i) => (
        <Fragment key={paneKeyAt(p, i)}>
          <button type="button" className="crumb" onClick={() => navigate({href: panesPath(panes.slice(0, i + 1))})}>
            <PaneTitle pane={p} />
          </button>
          <span aria-hidden="true">/</span>
        </Fragment>
      ))}
      <span className="crumb current" aria-current="page">
        <PaneTitle pane={panes[index]!} />
      </span>
    </nav>
  )
}

/** Folds a pane into a strip; null where panes don't fold (a narrow window, focus mode). */
const FoldContext = createContext<{fold: (index: number) => void; last: number} | null>(null)

/** A pane's title; given its index, Sanity's title button that folds the pane into a strip. */
function PaneTitle({pane, index}: {pane: Pane; index?: number}) {
  return <FoldTitle index={index}>{usePaneTitle(pane)}</FoldTitle>
}

/** A title cut short by its pane's width shows in full on hover; one that fits gets no tooltip. */
const fullTitle = (e: {currentTarget: HTMLElement}, title: string) => {
  const el = e.currentTarget
  el.title = el.scrollWidth > el.clientWidth ? title : ''
}

function FoldTitle({index, children}: {index?: number; children: string}) {
  const ctx = useContext(FoldContext)
  const t = useT()
  if (index === undefined || !ctx || index >= ctx.last)
    return (
      <span className="title" onPointerEnter={(e) => fullTitle(e, children)}>
        {children}
      </span>
    )
  return (
    <button type="button" className="title pane-fold" aria-label={t('Collapse {title}', {title: children})} onPointerEnter={(e) => fullTitle(e, children)} onClick={() => ctx.fold(index)}>
      {children}
    </button>
  )
}

/** The first pane, and a nested desk list: the declared desk's items, or the plain type list. */
function RootPane({panes, index}: {panes: Pane[]; index: number}) {
  const {data: desk, isPending} = useQuery(deskQuery)
  const schemas = useQuery(schemasQuery)
  const t = useT()
  const pane = panes[index]
  const menu = useDeskNode(pane.kind === 'menu' ? pane.node : undefined)
  const next = panes[index + 1]
  // A slow Barkpark's first load: the server sent the shell, desk and schemas are on their way.
  if (pane.kind === 'types' && (isPending || schemas.isPending))
    return (
      <section className="pane types" aria-label={t('Content')} aria-busy="true" data-testid="pane" data-pane="types" data-pane-index={index}>
        <header className="pane-header">
          <span className="title">{t('Content')}</span>
        </header>
        <div className="pane-loading" aria-busy="true" data-testid="root-loading">{t('Loading…')}</div>
      </section>
    )
  // Without a declared desk the first pane is the type list; a nested list of the studio's
  // own structure items (J18, Sanity's S.list() under an S.listItem()) is its own pane.
  if (!desk && pane.kind !== 'menu') return <TypesPane panes={panes} index={index} selected={next?.kind === 'list' ? next.node ?? next.type : next?.kind === 'menu' || next?.kind === 'component' ? next.node : next?.kind === 'doc' ? next.id : undefined} />
  return <DeskPane panes={panes} index={index} node={pane.kind === 'menu' ? menu : desk ?? undefined} />
}

/** A studio config item's own pane (Sanity's S.component()): its component, under the item's title. */
function ComponentPane({panes, index, id}: {panes: Pane[]; index: number; id: string}) {
  const node = useDeskNode(id)
  const t = useT()
  const title = paneTitleOf(node) ?? id
  const Body = node?.type === 'component' ? node.component : undefined
  return (
    <section className="pane component" aria-label={title} data-testid="pane" data-pane={`component:${id}`} data-pane-index={index}>
      <header className="pane-header">
        <BackLink panes={panes} index={index} />
        <FoldTitle index={index}>{title}</FoldTitle>
      </header>
      <div className="pane-body">{Body ? <Body /> : <p className="list-empty">{t('Unknown pane type')}</p>}</div>
    </section>
  )
}

/** Barkpark's "…Rest" row for a type with no schema (orphaned): a count, nothing to open. */
const orphan = (item: DeskNode) => item.type === 'document' && !item.docId && item.id.startsWith('rest-')

/** The pane a desk node opens: one of its rows. */
function opens(item: DeskNode): Pane | undefined {
  if (item.type === 'list') return {kind: 'menu', node: item.id}
  if (item.type === 'component') return {kind: 'component', node: item.id}
  if (orphan(item)) return undefined
  if (item.type === 'document') return {kind: 'doc', id: item.docId ?? item.id, type: item.typeName ?? '', node: item.id}
  if (item.type === 'document_type_list') return {kind: 'list', type: item.typeName ?? '', node: item.id}
}

/** B12: a declared desk list, Sanity's S.list(): rows, titled dividers, singletons. */
/**
 * A desk row's icon. A type's own list (Sanity's S.documentTypeListItem: no filter, its id the
 * type's name) draws the type's icon, as Sanity's does; any other row its named icon, and in a
 * nested list Sanity's FolderIcon where none is named (its showIcons default). The first pane's
 * rows only the named ones.
 */
function rowIcon(item: DeskNode, isRoot: boolean, schemas: Schema[]): {name?: string; svg?: string} {
  if (item.icon) return {name: item.icon, svg: item.iconSvg}
  if (isRoot) return {}
  const own = item.type === 'document_type_list' && !item.filter && item.typeName && item.id === item.typeName ? schemaOf(schemas, item.typeName) : undefined
  return own?.icon ? {name: own.icon, svg: own.iconSvg} : {name: 'folder'}
}

function DeskPane({panes, index, node}: {panes: Pane[]; index: number; node: DeskNode | undefined}) {
  const {data: schemas = []} = useQuery(schemasQuery)
  const next = panes[index + 1]
  const selected = next && next.kind !== 'types' ? next.node : undefined
  const isRoot = panes[index].kind === 'types'
  const t = useT()
  return (
    <section className="pane types" aria-label={paneTitleOf(node) ?? (isRoot ? t('Content') : t('List'))} data-testid="pane" data-pane={isRoot ? 'types' : `menu:${node?.id ?? ''}`} data-pane-index={index}>
      <header className="pane-header">
        <BackLink panes={panes} index={index} />
        <FoldTitle index={index}>{paneTitleOf(node) ?? (isRoot ? t('Content') : '')}</FoldTitle>
      </header>
      <div className="pane-body" onKeyDown={rowKeys}>
        {!node && <p className="list-empty">{t('This list is not in the desk')}</p>}
        {node?.items?.map((item, i) => {
          if (item.type === 'divider') return item.title ? <div key={item.id ?? i} className="desk-divider">{item.title}</div> : <hr key={item.id ?? i} className="desk-divider" />
          const target = opens(item)
          if (!target) return orphan(item) ? <RestOrphan key={item.id} item={item} /> : null
          return (
            <PaneLink key={item.id} className="type-row" href={openAfter(panes, index, target)} aria-current={selected === item.id && index === panes.length - 2} data-selected={selected === item.id ? '' : undefined} data-desk-node={item.id}>
              {/* A nested list shows every row's icon, Sanity's FolderIcon where none is named
                  (its showIcons default); the first pane's rows only the named ones. */}
              <DeskIcon {...rowIcon(item, isRoot, schemas)} />
              {item.title ?? item.id}
              <span className="chev">
                <ChevronRight />
              </span>
            </PaneLink>
          )
        })}
      </div>
    </section>
  )
}

/** A "…Rest" type with no schema: its documents exist, but there is no form to open them in. */
function RestOrphan({item}: {item: DeskNode}) {
  const t = useT()
  return (
    <div className="type-row type-row-static" aria-disabled="true" title={t('No schema for this type')} data-desk-node={item.id}>
      <DeskIcon name={item.icon} svg={item.iconSvg} />
      {item.title ?? item.id}
    </div>
  )
}

function TypesPane({panes, index, selected}: {panes: Pane[]; index: number; selected?: string}) {
  const t = useT()
  const {data: schemas = [], isSuccess} = useQuery(schemasQuery)
  // Barkpark's "…Rest": doc types in the dataset that no row here places (a type left
  // out of the schema list, or orphaned): never silently out of reach, as in LiveView.
  const {data: restAll = []} = useQuery(restQuery)
  // Sanity's default structure: one row per document type, in schema order.
  const order = ['post', 'author', 'category']
  // Types not named here keep the schema's order, after these (they used to sort first).
  const rank = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length)
  const types = [...schemas].filter((s) => !s.singleton).sort((a, b) => rank(a.name) - rank(b.name))
  // B13: singletons are not lists. Like Barkpark's default desk they sit under Settings,
  // each opening its one document (id = the type's name).
  const singletons = schemas.filter((s) => s.singleton)
  const own = studioDesk()?.items ?? []
  const listed = new Set([...schemas.map((s) => s.name), ...own.map((i) => i.typeName)])
  const rest = restAll.filter((i) => !(i.type === 'document_type_list' && listed.has(i.typeName ?? '')))
  // A dataset with no schema yet: Sanity's "No document types" card, not an empty pane (and
  // not the studio's own items, which list types that are not there).
  if (isSuccess && schemas.length === 0)
    return (
      <section className="pane types" aria-label={t('Content')} data-testid="pane" data-pane="types" data-pane-index={index}>
        <header className="pane-header">
          <span className="title">{t('Content')}</span>
        </header>
        <div className="pane-body">
          <div className="no-types" role="status">
            <WarningOutline />
            <div>
              <p className="no-types-title">{t('No document types')}</p>
              <p>{t('Please define at least one document type in your schema.')}</p>
              <a href="https://github.com/FRIKKern/barkpark/blob/main/docs/contracts/schema-reference.md" target="_blank" rel="noreferrer">
                {t('Learn how to add a document type →')}
              </a>
            </div>
          </div>
        </div>
      </section>
    )
  return (
    <section className="pane types" aria-label={t('Content')} data-testid="pane" data-pane="types" data-pane-index={index}>
      <header className="pane-header">
        <FoldTitle index={index}>{t('Content')}</FoldTitle>
      </header>
      <div className="pane-body" onKeyDown={rowKeys}>
        {types.map((s) => (
          <PaneLink key={s.name} className="type-row" href={openAfter(panes, index, {kind: 'list', type: s.name})} aria-current={selected === s.name && index === panes.length - 2} data-selected={selected === s.name ? '' : undefined}>
            {s.title}
            <span className="chev">
              <ChevronRight />
            </span>
          </PaneLink>
        ))}
        {singletons.length > 0 && <div className="desk-divider">{t('Settings')}</div>}
        {singletons.map((s) => (
          <PaneLink key={s.name} className="type-row" href={openAfter(panes, index, {kind: 'doc', id: s.name, type: s.name, node: s.name})} aria-current={selected === s.name && index === panes.length - 2} data-selected={selected === s.name ? '' : undefined}>
            {s.title}
            <span className="chev">
              <ChevronRight />
            </span>
          </PaneLink>
        ))}
        {/* J18: the studio config's own structure items, after a divider (Sanity's S.divider()). */}
        {own.length > 0 && <hr className="desk-divider" />}
        {own.map((item, i) => {
          // A divider among them, as in a nested list (Sanity's S.divider(), titled or not).
          if (item.type === 'divider') return item.title ? <div key={item.id ?? i} className="desk-divider">{item.title}</div> : <hr key={item.id ?? i} className="desk-divider" />
          const to = opens(item)
          return to ? (
            <PaneLink key={item.id} className="type-row" href={openAfter(panes, index, to)} aria-current={selected === item.id && index === panes.length - 2} data-selected={selected === item.id ? '' : undefined}>
              {item.title}
              <span className="chev">
                <ChevronRight />
              </span>
            </PaneLink>
          ) : null
        })}
        {rest.length > 0 && <div className="desk-divider">{t('…Rest')}</div>}
        {rest.map((item) => {
          const to = opens(item)
          return to ? (
            <PaneLink key={item.id} className="type-row" href={openAfter(panes, index, to)} aria-current={selected === item.id && index === panes.length - 2} data-selected={selected === item.id ? '' : undefined} data-desk-node={item.id}>
              {item.title}
              <span className="chev">
                <ChevronRight />
              </span>
            </PaneLink>
          ) : (
            <RestOrphan key={item.id} item={item} />
          )
        })}
      </div>
    </section>
  )
}

// A doc's search text, once per version: typing in a doc gives the list a new array on every
// key, and walking every doc again (a 200-row one too) was ~1.5 ms a key at 4x CPU, with no
// search typed. Only while one is, and only for the docs that changed.
const searchTexts = new WeakMap<Doc, string>()
const searchText = (doc: Doc) => {
  let text = searchTexts.get(doc)
  if (text === undefined) searchTexts.set(doc, (text = listSearchText(doc)))
  return text
}

// Search text in nested fields and rich-text blocks as well as scalar fields.
// System metadata (ids, revisions and block keys) is not editor content.
function listSearchText(value: unknown): string {
  if (typeof value === 'string') return value.toLowerCase()
  if (Array.isArray(value)) return value.map(listSearchText).join(' ')
  if (value && typeof value === 'object') return Object.entries(value).filter(([key]) => !key.startsWith('_')).map(([, item]) => listSearchText(item)).join(' ')
  return ''
}

/**
 * Sanity's list keys: ArrowDown / ArrowUp move from row to row, Home / End to the first /
 * last loaded row; Enter opens (the row link's own). A list is one Tab stop, as Sanity's:
 * Tab from a row leaves the list (Shift+Tab goes back before it), unless the list is
 * selecting (B03), when Tab walks the ticks. Only from a row: the search box and the bulk
 * ticks keep their keys.
 */
function rowKeys(e: React.KeyboardEvent<HTMLElement>) {
  const from = (e.target as HTMLElement).closest('a[href]')
  if (e.key === 'Tab' && from && !e.currentTarget.hasAttribute('data-selecting') && !e.altKey && !e.metaKey && !e.ctrlKey) return leaveList(e, e.currentTarget)
  const step = ({ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity} as Record<string, number>)[e.key]
  if (step === undefined || !from || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return
  const list = e.currentTarget
  const rows = [...list.querySelectorAll<HTMLAnchorElement>('a[href]')].filter((a) => a.offsetParent)
  const at = rows.indexOf(from as HTMLAnchorElement)
  if (at < 0) return
  // Past the last row while the rest is still loading: the step waits and is taken once the
  // rows are there (ListPane), so a held key ends where it would on a loaded list.
  if (step === 1 && at === rows.length - 1 && list.hasAttribute('data-more')) {
    e.preventDefault()
    list.dataset.pending = String((Number(list.dataset.pending) || 0) + 1)
    return
  }
  // ArrowUp, Home and End cancel steps still waiting for the next page.
  if (step !== 1) delete list.dataset.pending
  if (Math.abs(step) === Infinity && list.hasAttribute('data-windowed')) {
    // A long list draws only the rows near the view: RowWindow goes to the end and focuses its row once drawn.
    e.preventDefault()
    list.dispatchEvent(new CustomEvent(GO_END, {detail: step < 0 ? 'first' : 'last'}))
    return
  }
  const next = rows[Math.min(rows.length - 1, Math.max(0, step === -Infinity ? 0 : step === Infinity ? rows.length - 1 : at + step))]
  e.preventDefault()
  next?.focus()
  next?.scrollIntoView({block: 'nearest'})
}

const TABBABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Tab out of a list: focus the first tabbable after it (or, with Shift, the last before it).
 * Nothing after it (the last pane): focus leaves the list for the page, as Sanity's does.
 */
function leaveList(e: React.KeyboardEvent<HTMLElement>, list: HTMLElement) {
  const all = [...document.querySelectorAll<HTMLElement>(TABBABLE)].filter((el) => el.tabIndex >= 0 && el.offsetParent && !list.contains(el))
  const after = (el: HTMLElement) => !!(list.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
  const to = e.shiftKey ? all.filter((el) => !after(el)).at(-1) : all.find(after)
  e.preventDefault()
  if (to) return to.focus()
  // Past the last pane focus leaves for the page; the next Tab starts at its top, as after
  // Sanity's one-stop list. A blur alone leaves the browser's starting point on this row, so
  // the next Tab would land on the row under it: move that point to the page's end first.
  const end = document.createElement('span')
  end.tabIndex = -1
  document.body.append(end)
  end.focus({preventScroll: true})
  end.remove()
}

function ListPane({panes, index, type, node: nodeId, treeParent, selected}: {panes: Pane[]; index: number; type: string; node?: string; treeParent?: string; selected?: string}) {
  const t = useT()
  const locale = useLocale()
  const {canWrite, canPublish, createReason} = useCanWrite()
  const {data: schemas = []} = useQuery(schemasQuery)
  const qc = useQueryClient()
  const navigate = usePaneNavigate()
  const published = usePublishedPerspective()
  const {prefs} = useContext(ListPrefsContext)
  const node = useDeskNode(nodeId)
  // B12: a desk list reads its own filter (or one tree level) and opens in its own order.
  const filter = listFilter(node, treeParent)
  const missingOps = unsupportedOps(filter)
  const {set} = useListPrefs(type)
  const defaultSort = defaultSortOf(node)
  const defaultView = defaultViewOf(node)
  const view = prefs[type]?.view ?? defaultView
  const sort = prefs[type]?.sort ?? defaultSort
  const tree = !!node?.tree
  const {data: parentDoc} = useQuery({...docQuery(type, treeParent ?? ''), enabled: tree && !!treeParent})
  // J18: a list whose rows open their own child list (Sanity's .child((id) => …)).
  const child = treeParent ? undefined : node?.child
  const childTemplate = treeParent && node?.child?.template ? templateChoice(node.child.template.id, {[node.child.template.param]: treeParent}) : undefined
  // A structure item's `templates` narrow its own "+" (Sanity's initialValueTemplates), not its child list's.
  const createChoices = childTemplate ? [childTemplate] : listChoices(treeParent && node?.child ? undefined : node, choicesFor(schemas, type))
  const declaredOne = !childTemplate && node?.templates && createChoices.length === 1 ? createChoices[0] : undefined
  // J41: the first LIST_PAGE rows; near the end, up to LIST_MAX (Sanity's numbers).
  const [limit, setLimit] = useState(LIST_PAGE)
  const readable = !missingOps.length
  const draftList = useQuery({...listQuery(type, sort, limit, filter), enabled: readable && !published, placeholderData: keepPreviousData})
  const publishedList = useQuery({...publishedListQuery(type, sort, limit, filter), enabled: readable && published, placeholderData: keepPreviousData})
  const listQ = published ? publishedList : draftList
  const page = listQ.data
  // Ops the server itself refused (a Barkpark without `$or` groups) join the advisory.
  const shownMissing = [...missingOps, ...(page?.unsupported ?? [])]
  // A new sort shows the old page until the server's answer: sorting that page on the
  // client would show the wrong first rows of a longer list for a moment.
  const resolvedSort = useRef(sort)
  if (!listQ.isPlaceholderData && page) resolvedSort.current = sort
  const sortBusy = listQ.isPlaceholderData && !!page?.hasMore && resolvedSort.current !== sort
  const order = sortBusy ? resolvedSort.current : sort
  const [query, setQuery] = useState('')
  // With 2,000 rows here, filtering and redrawing them on every key held that key's frame
  // 75-290 ms at 4x CPU (Sanity: 8-50). The box shows each key at once; the rows follow
  // when React has time, and a newer key drops a redraw still under way.
  const shownQuery = useDeferredValue(query)
  const searchInput = useRef<HTMLInputElement>(null)
  // The same id on the server and in the browser: keys typed into the server-drawn box before
  // React has it are put in again by that id (lib/hydrated.ts); they were lost.
  const searchId = useId()
  // Sanity's list search is a combobox over its rows: typing lights the first result,
  // ArrowDown/ArrowUp move the light, Enter opens it; the box names it (aria-activedescendant).
  const listId = useId()
  const [lit, setLit] = useState(0)
  const enterWhenDrawn = useRef(false)
  useEffect(() => {
    setLit(0)
    enterWhenDrawn.current = false
  }, [query])
  // A list with more on the server is searched there too, so search reaches every doc (a filtered list's too: the server keeps the hits its filter holds).
  const [q, setQ] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setQ(query.trim()), 150)
    return () => clearTimeout(t)
  }, [query])
  const needsRemote = !!query.trim() && !!page?.hasMore
  const searchQ = useQuery({...listSearchQuery(type, q, filter, published), enabled: !!q && needsRemote, placeholderData: keepPreviousData, retry: false})
  const found = searchQ.data
  const searchOffline = needsRemote && searchQ.fetchStatus === 'paused'
  const searchFailed = needsRemote && searchQ.isError && !searchQ.isFetching
  const searchPending = needsRemote && (q !== query.trim() || searchQ.isPending || searchQ.isFetching || searchQ.isPlaceholderData)
  const searchComplete = !needsRemote || (!searchOffline && !searchFailed && !searchPending)
  const docs = useMemo(() => {
    if (!q || !found || !page?.hasMore) return page?.docs
    const seen = new Set(page.docs.map((d) => d._publishedId))
    return [...page.docs, ...found.filter((d) => !seen.has(d._publishedId))]
  }, [page, found, q])
  const sentinel = useRef<HTMLDivElement>(null)
  // The row link that last had focus (RowWindow gives it back when the rows are drawn anew).
  const focusedRow = useRef<string | null>(null)
  // ArrowDown steps taken past the last row while more were loading (rowKeys): once the rows
  // are drawn, focus goes on by that many.
  const listBody = useRef<HTMLDivElement>(null)
  // A new search lights the first row. Show it even when filtering takes the list out of RowWindow.
  const lastShownQuery = useRef(shownQuery)
  useIsoLayoutEffect(() => {
    if (lastShownQuery.current === shownQuery) return
    lastShownQuery.current = shownQuery
    if (listBody.current) listBody.current.scrollTop = 0
  }, [shownQuery])
  useLayoutEffect(() => takePendingSteps(listBody.current))
  const canGrow = !!page?.hasMore && limit < LIST_MAX && !query
  useEffect(() => {
    const el = sentinel.current
    if (!el || !canGrow) return
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && setLimit(LIST_MAX), {rootMargin: '600px'})
    io.observe(el)
    return () => io.disconnect()
  }, [canGrow])
  // A manual order is moved in on the whole list: it loads at once, not on scroll.
  useEffect(() => void (sort === RANK_SORT && canGrow && setLimit(LIST_MAX)), [sort, canGrow])
  // J07: whose doc is open where, as avatars on the rows (only those rows re-render).
  const people = usePresences()
  const open = useMemo(() => {
    const m = new Map<string, Presence[]>()
    for (const p of people) if (p.documentId) m.set(p.documentId, [...(m.get(p.documentId) ?? []), p])
    return m
  }, [people])
  // J24: filter as you type, on the list already here (no request per key). Every
  // word must appear in one of the doc's text values, Sanity-style.
  const shown = useMemo(() => {
    const terms = shownQuery.toLowerCase().split(/\s+/).filter(Boolean)
    const hits = terms.length ? (docs ?? []).filter((doc) => terms.every((w) => searchText(doc).includes(w))) : (docs ?? [])
    if (terms.length) {
      // Sorted by relevance, like Sanity: words of the title that start with a
      // search term count most, then the list's own order. Scored once per row, not per comparison.
      const scores = new Map<Doc, number>()
      for (const d of hits) {
        // Words are letters and digits in any script: æøå are letters, not separators.
        const words = previewTitle(d, schemaOf(schemas, type)).toLowerCase().split(/[^\p{L}\p{N}]+/u)
        scores.set(d, terms.filter((t) => words.some((w) => w.startsWith(t))).length)
      }
      return [...hits].sort((a, b) => scores.get(b)! - scores.get(a)! || b._updatedAt.localeCompare(a._updatedAt))
    }
    const builtIn: Record<string, (a: Doc, b: Doc) => number> = {
      title: (a, b) => collate(previewTitle(a, schemaOf(schemas, type)), previewTitle(b, schemaOf(schemas, type)), locale),
      updated: (a, b) => b._updatedAt.localeCompare(a._updatedAt),
      created: (a, b) => String(b._createdAt ?? '').localeCompare(String(a._createdAt ?? '')),
    }
    return [...hits].sort(builtIn[order] ?? byOrder(order, locale))
  }, [docs, shownQuery, order, schemas, type, locale])
  // F11: growing to LIST_MAX once mounted ~1,900 rows (a 350 ms frame, then 60 a task
  // apart); a list that long now draws only the rows near the view (RowWindow).
  // Manual order (Sanity's orderable document list): under the orderRank sort, on the whole
  // list, a row drags to a new place (OrderableRows). Off when searching, read-only, or in
  // the Published perspective; the rows are then `shown` as they are.
  const manual = sort === RANK_SORT && !published
  const ord = useOrderableRows({on: manual && canWrite && !query.trim() && !shownQuery.trim() && !!page && !page.hasMore && !listQ.isPlaceholderData, capped: manual && canWrite && !!page?.hasMore && limit >= LIST_MAX && !listQ.isPlaceholderData ? LIST_MAX : undefined, type, shown, direct: canPublish})
  const rows = ord.rows
  const rowHref = useCallback(
    (d: Doc) => {
      if (tree) return openAfter(panes, index, {kind: 'list', type, node: nodeId, treeParent: d._publishedId})
      if (child) return openAfter(panes, index, {kind: 'list', type: child.typeName, node: nodeId, treeParent: d._publishedId})
      return openAfter(panes, index, {kind: 'doc', id: d._publishedId, type})
    },
    [panes, index, tree, type, nodeId, child],
  )
  // Scrolling can unmount the marked row. Open its destination without moving the window.
  const openLit = () => {
    const row = rows[lit]
    if (row) void navigate({href: rowHref(row)})
  }
  useEffect(() => {
    if (enterWhenDrawn.current && shownQuery === query) (enterWhenDrawn.current = false), openLit()
  })
  // A fixed type's listed pages with no document yet (task-b3f4ccc4f9cfe129): rows of their own, after
  // the documents, on the whole plain list only (lib/fixed-documents.ts showsMissing), so "not there" is true.
  const notCreated = page && showsMissing({canWrite, published, filtered: !!filter, searching: !!query.trim(), tree: tree || !!treeParent, hasMore: !!page.hasMore}) ? missingFixed(schemaOf(schemas, type), page.docs.map((d) => d._publishedId)) : []
  const searching = !!shownQuery.trim() && rows.length > 0 // as drawn: the first key leaves the rows to the deferred redraw
  // B03: rows ticked for a bulk publish / unpublish (LiveView's multi-select), by id.
  const [picked, setPicked] = useState<Map<string, Doc>>(() => new Map())
  // Ticks show only while selecting: after "Select documents" in the list menu, a Cmd/Ctrl- or
  // Shift-click, or once a row is ticked. A plain hover keeps Sanity's row (and its image).
  const [selecting, setSelecting] = useState(false)
  const lastPick = useRef<string | null>(null)
  const stopSelecting = () => (setPicked(new Map()), setSelecting(false), (lastPick.current = null))
  const warnLimit = () => toast({tone: 'caution', title: t('Selection limit reached ({max})', {max: MAX_SELECTED})})
  const pick = (d: Doc) => {
    lastPick.current = d._publishedId
    if (!picked.has(d._publishedId) && picked.size >= MAX_SELECTED) return warnLimit()
    setPicked((m) => {
      const next = new Map(m)
      if (!next.delete(d._publishedId)) next.set(d._publishedId, d)
      return next
    })
  }
  // Ticked docs as the list has them now (a live edit since the tick is taken into account).
  const pickedDocs = useMemo(() => [...picked.values()].map((d) => docs?.find((x) => x._publishedId === d._publishedId) ?? d), [picked, docs])
  // B03: ticks only for a token that may publish (read-only: none, as in Sanity and LiveView).
  const selectable = canWrite && !tree && !published && !isSingleton(schemas, type)
  // J47: a list says what it holds when it opens, and what a search found (the last pane only).
  const listTitle = paneTitleOf(node) ?? schemaOf(schemas, type)?.title ?? type
  const isLastPane = index === panes.length - 1
  const heard = useRef('')
  useEffect(() => {
    if (!isLastPane || !docs || !searchComplete) return
    const q = shownQuery.trim()
    const text = q
      ? shown.length
        ? shown.length === 1
          ? t('1 result for {q}', {q})
          : t('{n} results for {q}', {n: shown.length, q})
        : t('No results found')
      : page?.hasMore
        ? t('{title}, {n} or more documents', {title: listTitle, n: docs.length})
        : docs.length === 1
          ? t('{title}, 1 document', {title: listTitle})
          : t('{title}, {n} documents', {title: listTitle, n: docs.length})
    if (text === heard.current) return
    if (!q) return void ((heard.current = text), announce(text))
    // A search's count waits until typing pauses (screen-reader scout, task-70ad149bfd690929):
    // said per key it was 8 counts for "Fixture post 0", over the reader's own key echo.
    const timer = setTimeout(() => ((heard.current = text), announce(text)), SEARCH_COUNT_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [isLastPane, docs, shown.length, searchComplete, shownQuery, listTitle, page?.hasMore])
  // Typing in the search box re-renders this pane; the rows are only redrawn when what they show changes.
  const renderRow = useCallback(
    (d: Doc, i: number) => {
        // Drawn a window at a time (RowWindow), a row still says where it is: "3 of 2,000".
        const lightProps = {id: `${listId}-item-${i}`, 'data-lit': searching && i === lit ? '' : undefined, ...(rows.length > WINDOW_FROM && {'aria-setsize': rows.length, 'aria-posinset': i + 1}), ...ord.rowProps(d, i)}
        const row = (
          <DocPreview
            key={d._publishedId}
            doc={d}
            href={rowHref(d)}
            selected={selected === d._publishedId}
            active={index === panes.length - 2}
            testId="pane-item"
            extra={open.has(d._publishedId) ? <AvatarStack people={open.get(d._publishedId)!} max={2} editing /> : undefined}
          />
        )
        if (!selectable) return <div key={d._publishedId} role="listitem" className="rows-item" {...lightProps}>{ord.handle(d, i)}{row}</div>
        return (
          <div
            key={d._publishedId}
            role="listitem"
            className="bulk-row"
            {...lightProps}
            data-picked={picked.has(d._publishedId) || undefined}
            onClickCapture={(e) => {
              // Cmd/Ctrl-click ticks one row; Shift-click ticks the run from the last tick (Finder's way).
              if (!(e.metaKey || e.ctrlKey || e.shiftKey) || (e.target as HTMLElement).closest('.bulk-check')) return
              e.preventDefault()
              e.stopPropagation()
              if (!e.shiftKey) return pick(d)
              const anchor = rows.findIndex((x) => x._publishedId === lastPick.current)
              lastPick.current = d._publishedId
              // A missing anchor makes a one-row range. Keep the rows nearest the anchor first.
              const from = anchor < 0 ? i : anchor
              const step = from > i ? -1 : 1
              const add: Doc[] = []
              for (let j = from; j !== i + step; j += step) {
                const row = rows[j]!
                if (picked.has(row._publishedId)) continue
                if (picked.size + add.length >= MAX_SELECTED) {
                  warnLimit()
                  break
                }
                add.push(row)
              }
              if (!add.length) return
              if (step < 0) add.reverse() // Keep bulk actions in list order within the range.
              setPicked((m) => {
                const next = new Map(m)
                for (const x of add) if (next.size < MAX_SELECTED) next.set(x._publishedId, x)
                return next
              })
            }}
          >
            {ord.handle(d, i)}
            {/* Out of the tab order and the accessibility tree until selecting: hidden ticks read as 31 stray checkboxes. */}
            <label className="bulk-check" inert={!(selecting || picked.size > 0)}>
              <input type="checkbox" aria-label={t('Select {title}', {title: previewTitle(d, schemaOf(schemas, type), t)})} checked={picked.has(d._publishedId)} onChange={() => pick(d)} />
            </label>
            {row}
          </div>
        )
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pick() reads picked and t, both listed
    [rows, searching, lit, listId, selectable, selecting, picked, open, selected, panes, index, rowHref, type, schemas, t],
  )
  const rowEls = useMemo(() => (rows.length > WINDOW_FROM ? null : rows.map(renderRow)), [rows, renderRow])
  // The documents the rows' preview paths cross (`heroImage.asset.url`, `parent.parent.title`),
  // read in batches for the whole list before any row reads its own (lib/prime.ts): one
  // batch per reference depth. Read anew each render, so a later depth is batched once the
  // one before it lands. A loaded one (the server's pane load read it) is no row's to wait
  // for. The rows see a new answer only when the set of read ids changes (they are memoised).
  const preview = schemaOf(schemas, type)?.listPreview
  const loaded = useMemo(() => cachedDoc(qc), [qc])
  const refIds = preview?.media || preview?.subtitle || preview?.title ? [...new Set(rows.flatMap((d) => [...mediaRefs(preview.media, d, loaded), ...textRefs(preview.subtitle, d, loaded), ...textRefs(preview.title, d, loaded)]))].filter((id) => loaded(id) === undefined) : []
  const primedNow = usePrimed(refIds.map((id) => ({types: null, id})))
  const primedKey = refIds.filter(primedNow).join(' ')
  const refsPrimed = useMemo(() => {
    const ids = new Set(primedKey.split(' '))
    return (id: string) => ids.has(id) || loaded(id) !== undefined
  }, [primedKey, loaded])
  return (
    <section className="pane list" aria-label={listTitle} aria-busy={!page || sortBusy || undefined} data-testid="pane" data-pane={`list:${type}`} data-desk-node={nodeId} data-pane-index={index}>
      <header className="pane-header">
        <BackLink panes={panes} index={index} />
        <PaneTitle pane={panes[index]} index={index} />
        {/* B13: a singleton type has its one document, never a new one. */}
        {/* A fixed set of documents (lib/fixed-documents.ts) is not added to here either. */}
        {/* An item declaring no templates (`templates: []`) has no "+". */}
        {!isSingleton(schemas, type) && !isFixed(schemas, type) && createChoices.length > 0 && (
          <NewInList
            choices={createChoices}
            label={childTemplate ? childTemplate.title : declaredOne && declaredOne.id !== type ? declaredOne.title : t('Create new {type}', {type: schemaOf(schemas, type)?.title ?? type})}
            disabledReason={canWrite ? undefined : createReason}
            onPick={(choice) => {
              // J18: a new doc opens in the next pane with the chosen template's values;
              // it is created on its first edit (Sanity's way: leaving it costs nothing).
              // D04: a type with an Expectation is created at once: Barkpark builds its
              // block list from the schema's layout and fills it from its prefill.
              const id = crypto.randomUUID()
              // A declared list's initialValues go on top (Barkpark's desk initialValues).
              startNew(qc, schemas, choice, id, {...newDocPreset(node, !!childTemplate), ...ord.newDocValues()}).catch((err) => toast({tone: 'critical', title: t('Could not create the document'), description: (err as Error).message}))
              // A child list's template opens the new doc under its type's own list, as Sanity's create intent does.
              // Its URL names the template (and parameters), as Sanity's: a reload before the first edit rebuilds it.
              const made = {kind: 'doc' as const, id, type, template: choice.id, ...(choice.params && {templateParams: choice.params})}
              // A new document opens in Drafts, never as the Published perspective's read-only stub.
              void navigate({href: newDocHref(childTemplate ? panesPath([{kind: 'types'}, {kind: 'list', type}, made]) : openAfter(panes, index, made))})
              focusFirstField(id)
            }}
          />
        )}
        {/* J18: a structure's child list is Sanity's S.documentList(): no menu items, so no "…". */}
        {!childTemplate && !(treeParent && node?.child) && <ListMenu schema={schemaOf(schemas, type)} sort={sort} defaultSort={defaultSort} view={view} defaultView={defaultView} set={set} selecting={selectable ? selecting || picked.size > 0 : undefined} onSelecting={(on) => (on ? setSelecting(true) : stopSelecting())} onResetOrder={ord.on ? ord.reset : undefined} />}
      </header>
      <div className="search">
        <span className="search-icon">
          <Search />
        </span>
        <input
          ref={searchInput}
          id={searchId}
          type="search"
          aria-label={t('Search list')}
          placeholder={t('Search list')}
          spellCheck={false}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={searching}
          aria-controls={listId}
          aria-activedescendant={searching ? `${listId}-item-${lit}` : undefined}
          onKeyDown={(e) => {
            if (e.key === 'Escape') return setQuery('')
            if (!searching) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const next = Math.min(rows.length - 1, Math.max(0, lit + (e.key === 'ArrowDown' ? 1 : -1)))
              setLit(next)
              document.getElementById(`${listId}-item-${next}`)?.scrollIntoView({block: 'nearest'})
            } else if (acceptsWord(e)) {
              e.stopPropagation()
            } else if (e.key === 'Enter') {
              e.preventDefault()
              if (shownQuery !== query) enterWhenDrawn.current = true // the rows still show an older search
              else openLit()
            }
          }}
        />
        {query && (
          <button type="button" className="icon-btn search-clear" aria-label={t('Clear search')} onClick={() => { searchInput.current?.focus(); setQuery('') }}>
            <Close />
          </button>
        )}
      </div>
      {query && (
        <div className="sorted-by">
          <SortIcon />
          {t('Sorted by relevance')}
        </div>
      )}
      {ord.notice}
      {query.trim() && filter && page?.hasMore && (
        <p className="list-empty" role="status">
          {t('Search covers the {n} loaded documents in this list. Clear search and scroll to load more.', {n: page.docs.length})}
        </p>
      )}
      <div
        ref={listBody}
        className={`pane-body list-rows${view === 'detailed' ? ' detailed' : ''}`}
        data-more={canGrow || (listQ.isPlaceholderData && listQ.isFetching) ? '' : undefined}
        data-windowed={rowEls ? undefined : ''}
        data-selecting={selectable && (selecting || picked.size > 0) ? '' : undefined}
        onKeyDown={(e) => (e.key === 'Escape' && (selecting || picked.size > 0) ? stopSelecting() : ord.onKey(e) || rowKeys(e))}
        onFocus={(e) => void (focusedRow.current = (e.target as HTMLElement).closest('[role="listitem"] a[href]')?.getAttribute('href') ?? null)}
      >
        {shownMissing.length > 0 && <p className="list-empty">{t("This list filters with {ops}, which Barkpark's query API does not offer yet", {ops: shownMissing.join(', ')})}</p>}
        {tree && treeParent && parentDoc && (
          <>
            <DocPreview doc={parentDoc} href={openAfter(panes, index, {kind: 'doc', id: treeParent, type})} selected={selected === treeParent} active={index === panes.length - 2} testId="pane-item" />
            <div className="desk-divider">{docs ? t('{n} under {title}', {n: docs.length, title: previewTitle(parentDoc, schemaOf(schemas, type), t)}) : ''}</div>
          </>
        )}
        {searchOffline ? <p className="list-empty" role="status">{t("You're offline. Reconnect to search all documents.")}</p> : searchFailed ? (
          <div className="list-search-error" role="alert">
            <p>{t('Could not search all documents. Retry to see all matches.')}</p>
            <button type="button" className="btn" onClick={() => { searchInput.current?.focus(); void searchQ.refetch() }}>{t('Retry search')}</button>
          </div>
        ) : searchPending && <p className="list-empty" role="status">{t('Searching all documents…')}</p>}
        {readable && !page &&
          (listQ.failureCount > 0 ? (
            <ReadErrorCard title={t('Could not fetch list items')} error={listQ.failureReason ?? listQ.error} failures={listQ.failureCount} retrying={listQ.fetchStatus !== 'idle'} onRetry={() => void listQ.refetch()} />
          ) : (
            <ListSkeleton />
          ))}
        {/* A tree level with no children says nothing; a list for one parent (Posts by author's author) says, as Sanity's.
            A filtered list says no document matches, as Sanity's when its filter is more than the type: the type has documents, the list's filter leaves none. */}
        {docs && shown.length === 0 && !notCreated.length && searchComplete && (!(tree && treeParent) || query.trim()) && <p className={`list-empty${query.trim() ? ' list-none' : ''}`}>{t(emptyListText(!!query.trim(), filter))}</p>}
        {/* J47: the rows are a list, so a reader hears "3 of 30" (Sanity: a listbox). display: contents keeps the layout. */}
        {shown.length > 0 && <div role="list" id={listId} aria-label={listTitle} className="rows-list">
        <RefsPrimed.Provider value={refsPrimed}>{rowEls ?? <RowWindow rows={rows} renderRow={renderRow} focused={focusedRow} />}</RefsPrimed.Provider>
        </div>}
        <MissingFixedRows type={type} ids={notCreated} panes={panes} index={index} selected={selected} />
        {canGrow && <div ref={sentinel} className="list-sentinel" />}
        {!query && page?.hasMore && limit >= LIST_MAX && (
          listQ.isPlaceholderData
            ? <p className="list-max" role="status" aria-busy="true">{t('Loading more documents…')}</p>
            : <p className="list-max">{t('Displaying a maximum of {max} documents', {max: LIST_MAX})}</p>
        )}
      </div>
      {picked.size > 0 && <BulkBar picked={pickedDocs} onClear={stopSelecting} onKeep={(keep) => (keep.length ? setPicked((m) => new Map([...m].filter(([id]) => keep.includes(id)))) : stopSelecting())} />}
    </section>
  )
}

/** Sanity's loading list: placeholder rows in the shape of the real ones. */
function ListSkeleton() {
  const t = useT()
  return (
    <div className="list-loading" aria-busy="true" aria-label={t('Loading documents')} data-testid="list-loading">
      {Array.from({length: 30}, (_, i) => (
        <div key={i} className="preview skeleton">
          <span className="media" />
          <span className="text">
            <div className="t" />
            <div className="s" />
          </span>
        </div>
      ))}
    </div>
  )
}

/** Sanity's default "Sort by …" names the field the row's title comes from ("Name" for authors). */
const titleFieldTitle = (schema: Schema | undefined, t: (en: string) => string) => {
  const name = schema?.listPreview?.title ?? 'title'
  return schema?.fields.find((f) => f.name === name)?.title ?? t('Title')
}

/** J55: compare by an order expression ("publishedAt:desc,title:asc"), the way the server sorts; empty values last. */
function byOrder(sort: string, locale: Locale) {
  const keys = sort.split(',').map((k) => k.split(':') as [string, string])
  const at = (d: Doc, path: string) => path.split('.').reduce<unknown>((v, k) => (v as Record<string, unknown> | undefined)?.[k], d)
  return (a: Doc, b: Doc) => {
    for (const [path, dir] of keys) {
      const x = at(a, path)
      const y = at(b, path)
      if (x == null || y == null) {
        if (x !== y) return x == null ? 1 : -1
        continue
      }
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : collate(String(x), String(y), locale)
      if (c) return dir === 'desc' ? -c : c
    }
    return String(a._createdAt ?? '').localeCompare(String(b._createdAt ?? ''))
  }
}

/**
 * J25 + J55: the list's "…" menu, Sanity's: the type's own orderings when it
 * declares any, else "Sort by <title field>"; then last edited, created; layout.
 */
function ListMenu({schema, sort, defaultSort, view, defaultView, set, selecting, onSelecting, onResetOrder}: {schema: Schema | undefined; sort: Sort; /** J55: the list's declared order, else Last edited. */ defaultSort: Sort; view: View; /** The list's declared layout, else compact. */ defaultView: View; set: (p: {sort?: Sort; view?: View}) => void; selecting?: boolean; onSelecting?: (on: boolean) => void; /** Under the manual order: Sanity's "Reset Order". */ onResetOrder?: () => void}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  // A choice already in use stays hoverable (aria-disabled, not disabled) for Sanity's tooltip saying so.
  // checked null: an action (Default sort, Reset order, Default view), a plain menuitem, not an unchecked radio.
  const item = (label: string, checked: boolean | null, run: () => void, disabled: false | string = false, icon?: ReactNode) => (
    <button type="button" role={checked === null ? 'menuitem' : 'menuitemradio'} aria-checked={checked ?? undefined} aria-disabled={disabled ? true : undefined} data-tip={disabled || undefined} className="menu-item check" onClick={() => disabled || (setOpen(false), run())}>
      <span className="menu-item-label">
        {icon}
        {label}
      </span>
    </button>
  )
  return (
    <div
      className="menu-wrap"
      ref={ref}
      onKeyDown={(e) => {
        const items = [...(ref.current?.querySelectorAll<HTMLElement>(':is([role=menuitem], [role=menuitemradio]):not(:disabled, [aria-disabled=true])') ?? [])]
        const i = items.indexOf(document.activeElement as HTMLElement)
        if (e.key === 'Escape') setOpen(false)
        if (e.key === 'ArrowDown' && open) (e.preventDefault(), items[(i + 1) % items.length]?.focus())
        if (e.key === 'ArrowUp' && open) (e.preventDefault(), items[i < 0 ? items.length - 1 : (i - 1 + items.length) % items.length]?.focus())
      }}
    >
      <button type="button" className="icon-btn" aria-label={t('List options')} data-tip={t('Show more')} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Ellipsis />
      </button>
      {open && (
        // Sanity's: the menu itself takes focus (no item lit by a click); the first arrow picks one.
        <MenuPopover focusMenu onClose={() => setOpen(false)}>
          <div className="menu-label">{t('Actions')}</div>
          {schema?.orderings?.length
            ? schema.orderings.map((o) => <Fragment key={o.name}>{item(t('Sort by {field}', {field: o.title}), sort === orderingSort(o), () => set({sort: orderingSort(o)}), false, <SortIcon />)}</Fragment>)
            : item(t('Sort by {field}', {field: titleFieldTitle(schema, t)}), sort === 'title', () => set({sort: 'title'}), false, <SortIcon />)}
          {item(t('Sort by Last Edited'), sort === 'updated', () => set({sort: 'updated'}), false, <SortIcon />)}
          {item(t('Sort by Created'), sort === 'created', () => set({sort: 'created'}), false, <SortIcon />)}
          {/* J55: clears the kept sort, so the list opens in its declared order again (Sanity's defaultOrdering). */}
          {item(t('Default sort'), null, () => set({sort: undefined}), sort === defaultSort && t('Already using the default sort order'))}
          {onResetOrder && item(t('Reset order'), null, onResetOrder)}
          <hr />
          <div className="menu-label">{t('Layout')}</div>
          {item(t('Compact view'), view === 'compact', () => set({view: 'compact'}), false, <StackCompact />)}
          {item(t('Detailed view'), view === 'detailed', () => set({view: 'detailed'}), false, <Stack />)}
          {/* Clears the kept view, so the list opens in its declared layout again (Sanity's defaultLayout). */}
          {item(t('Default view'), null, () => set({view: undefined}), view === defaultView && t('Already using the default view'))}
          {selecting !== undefined && onSelecting && (
            <>
              <hr />
              {item(selecting ? t('Stop selecting') : t('Select documents'), selecting, () => onSelecting(!selecting))}
            </>
          )}
        </MenuPopover>
      )}
    </div>
  )
}

/**
 * A list's "+" (J18): one way to start the type, one button; several (templates), a menu
 * of them, Sanity's multi-action "+".
 */
function NewInList({choices, label, disabledReason, onPick}: {choices: Choice[]; label: string; disabledReason?: string; onPick: (choice: Choice) => void}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  if (choices.length === 1)
    return (
      <button type="button" className="icon-btn" aria-label={label} disabled={!!disabledReason} data-tip={t('Create new document')} title={disabledReason} onClick={() => onPick(choices[0]!)}>
        <Add />
      </button>
    )
  return (
    <div className="menu-wrap" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <button type="button" className="icon-btn" aria-label={label} disabled={!!disabledReason} data-tip={t('Create new document')} title={disabledReason} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Add />
      </button>
      {open && (
        // Sanity's: centred on the +, each choice with its + icon.
        <MenuPopover centered className="popover menu new-in-list" onClose={() => setOpen(false)}>
          {choices.map((c, i) => (
            <button key={c.id} type="button" role="menuitem" className="menu-item" autoFocus={i === 0} onClick={() => (setOpen(false), onPick(c))}>
              <span className="menu-icon-text">
                <Add /> {c.title}
              </span>
            </button>
          ))}
        </MenuPopover>
      )}
    </div>
  )
}

/**
 * Sanity's pane divider: drag it (or use the arrow keys) to set the width of the pane on its
 * left, at least 320 px. The width holds while that pane stays open; like Sanity's, it is not
 * kept across a reload.
 */
const PANE_MIN = 320
function PaneResizer() {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const pane = () => ref.current?.previousElementSibling as HTMLElement | null
  const setWidth = (w: number) => {
    const el = pane()
    if (!el) return
    const width = Math.max(PANE_MIN, Math.round(w))
    el.style.flex = `0 0 ${width}px`
    el.style.maxWidth = 'none'
    ref.current?.setAttribute('aria-valuenow', String(width))
  }
  // A focusable separator says its value (axe: aria-required-attr).
  useEffect(() => {
    const el = pane()
    if (el) ref.current?.setAttribute('aria-valuenow', String(Math.round(el.getBoundingClientRect().width)))
  })
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = pane()
    if (!el) return
    e.preventDefault()
    const handle = e.currentTarget
    handle.setPointerCapture(e.pointerId)
    const [x0, w0] = [e.clientX, el.getBoundingClientRect().width]
    const move = (ev: PointerEvent) => setWidth(w0 + ev.clientX - x0)
    const up = () => (handle.removeEventListener('pointermove', move), handle.removeEventListener('pointerup', up), handle.removeEventListener('pointercancel', up))
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', up)
    handle.addEventListener('pointercancel', up)
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = {ArrowLeft: -16, ArrowRight: 16}[e.key]
    const el = pane()
    if (!step || !el) return
    e.preventDefault()
    setWidth(el.getBoundingClientRect().width + step)
  }
  return <div ref={ref} className="pane-resizer" role="separator" aria-orientation="vertical" aria-label={t('Resize pane')} aria-valuemin={PANE_MIN} tabIndex={0} onPointerDown={onPointerDown} onKeyDown={onKeyDown} />
}
