import {getPref, putPref} from '../lib/prefs'
import {modKey} from './Tip'
import {memo, Suspense, useCallback, useEffect, useId, useRef, useState} from 'react'
import {keepPreviousData, useQueries, useQuery} from '@tanstack/react-query'
import {useNavigate} from '@tanstack/react-router'
import {schemaOf, schemasQuery, searchQuery, textSearchQuery, type Doc} from '../lib/data'
import {isDocumentType} from '../lib/creatable'
import {announce} from '../lib/announce'
import {collate, intlTag, useLocale, useT} from '../lib/i18n'
import {focusFirstField} from '../lib/focus'
import {useFocusScope} from '../lib/focus-scope'
import {ArrowLeft, Clock, Close, Controls, Search as SearchIcon} from './icons'
import {DocPreview} from './Preview'
import {useScopedHref} from './PaneLink'
import {linkPress, structureHref} from '../lib/link-click'
import {allFields, BUILTINS, filterLabel, isComplete, labelText, toRefFilter, type FilterField, type SearchFilter} from '../lib/search-filters'
import {loadSearchFilters, SearchFilters, SearchOrdering} from './Panels'
import {typesLabel, type SearchSort} from './search-labels'
import {compareBy, fitSort, orderExpr, sortKeys, typeOrderings, valueCompare} from '../lib/search-order'

/**
 * Global search, Sanity's: Cmd/Ctrl+K or the navbar button opens it, results
 * across every type with the first one active, arrows move, Enter opens the doc
 * as its type's list + the doc, and the caret lands in its first field. Esc
 * closes and gives focus back. J38: types, field filters and the order sit
 * under the input; an empty search lists the recent ones. Cmd/Ctrl+K again closes it.
 */
export function GlobalSearch() {
  const t = useT()
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // An editor that took the key (the Freeform canvas's link row on a selection,
      // as Barkdown's) keeps it: the search opens only for a Cmd/Ctrl+K nobody handled.
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && !e.defaultPrevented) {
        e.preventDefault()
        setOpen((o) => {
          if (o) opener.current?.focus()
          else opener.current = document.activeElement as HTMLElement
          return !o
        })
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
  const close = (restoreFocus: boolean) => {
    setOpen(false)
    if (restoreFocus) opener.current?.focus()
  }
  return (
    <>
      <button
        type="button"
        className="icon-btn nav-search"
        aria-label={t('Search')}
        data-tip={t('Search')}
        data-tip-keys={`${modKey()}+K`}
        aria-keyshortcuts="Control+K Meta+K"
        onClick={(e) => ((opener.current = e.currentTarget), setOpen(true))}
        onPointerEnter={loadSearchFilters}
        onFocus={loadSearchFilters}
      >
        <SearchIcon />
      </button>
      {open && <SearchDialog onClose={close} />}
    </>
  )
}

// Recent searches, Sanity's: the last five opened searches (query, types and
// filters), newest first, kept per editor on Barkpark (lib/prefs) so they follow
// them to another browser; this browser's copy shows at once and stands in when
// Barkpark can't keep them.
type Recent = {query: string; types: string[]; filters: Omit<SearchFilter, 'id'>[]}
const RECENT = 'bp-recent-searches'
const RECENT_PREF = 'studio.search.recent'
const readRecent = (): Recent[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT) ?? '[]') as (Recent | string)[]
    return raw.map((r) => (typeof r === 'string' ? {query: r, types: [], filters: []} : r))
  } catch {
    return []
  }
}
const writeRecent = (list: Recent[]) => {
  try {
    localStorage.setItem(RECENT, JSON.stringify(list))
  } catch {}
}
// Barkpark keeps a JSON object per key: the list rides as {searches: [...]}.
const fromPref = (v: unknown): Recent[] | null => {
  const list = (v as {searches?: unknown} | null)?.searches
  // Another tab or an older studio may have saved the same search twice: once each (React keys on it).
  return Array.isArray(list) ? (list as Recent[]).filter((r, i, all) => r && typeof r.query === 'string' && all.findIndex((x) => same(x, r)) === i).slice(0, 5) : null
}
function same(a: Recent, b: Recent) {
  return JSON.stringify(a) === JSON.stringify(b)
}
const addRecent = (list: Recent[], r: Recent) => [r, ...list.filter((x) => !same(x, r))].slice(0, 5)
const strip = (filters: SearchFilter[]) => filters.filter(isComplete).map(({id: _, ...f}) => f)

type Kept = {q: string; types: string[]; filters: SearchFilter[]; sort: SearchSort}
// Sanity keeps the search (query, types, filters, order) while the Studio is open:
// it comes back on reopen, across navigation. Module state, so only this tab has it.
const kept: {current: Kept} = {current: {q: '', types: [], filters: [], sort: 'best'}}

function SearchDialog({onClose}: {onClose: (restoreFocus: boolean) => void}) {
  const t = useT()
  const tag = intlTag(useLocale())
  const navigate = useNavigate()
  const schemaResult = useQuery(schemasQuery)
  const schemas = schemaResult.data ?? []
  // Sanity searches document types only: an object type (a page-builder section) owns no documents.
  const docTypes = schemas.filter(isDocumentType)
  const input = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState(kept.current.q)
  const [query, setQuery] = useState(kept.current.q.trim())
  const [types, setTypes] = useState(kept.current.types)
  const [filters, setFilters] = useState(kept.current.filters)
  const [picked, setSort] = useState(kept.current.sort)
  // A type's own ordering holds only while that type alone is picked; then best match again.
  // Before the schemas arrive the kept sort stands (a reopen must not lose it).
  const sort = schemaResult.data ? fitSort(picked, schemas, types) : picked
  useEffect(() => void (sort !== picked && setSort(sort)), [sort, picked])
  kept.current = {q, types, filters, sort}
  const [recent, setRecent] = useState(readRecent)
  // The editor's own list from Barkpark, once it arrives (another device's searches too),
  // unless this dialog already changed it.
  const touched = useRef(false)
  useEffect(() => {
    let live = true
    void getPref({data: RECENT_PREF}).then((v) => {
      const list = fromPref(v)
      if (live && list && !touched.current) (setRecent(list), writeRecent(list))
    }).catch(() => {})
    return () => void (live = false)
  }, [])
  // Phone width: search is full screen with a back arrow, and the filters fold behind a toggle (Sanity's).
  const [filtersShown, setFiltersShown] = useState(true)
  const [active, setActive] = useState(0)
  const listId = useId()
  const scope = useFocusScope<HTMLDivElement>({trap: true, onDismiss: () => onClose(true)})
  useEffect(() => {
    const timer = setTimeout(() => setQuery(q.trim()), 120)
    return () => clearTimeout(timer)
  }, [q])
  const fields = new Map<string, FilterField>([...BUILTINS, ...allFields(docTypes)].map((f) => [f.key, f]))
  // A field filter only asks the types that have that field.
  const asked = (types.length ? docTypes.filter((s) => types.includes(s.name)) : docTypes).flatMap((s) => {
    const filter = toRefFilter(s, filters, fields)
    return filter ? [{s, filter}] : []
  })
  // Sanity's results replace the recent searches once there is a query, a type or a filter that applies.
  const searching = !!q.trim() || types.length > 0 || filters.some(isComplete)
  const showRecent = !searching && recent.length > 0
  // Ask once the typed query has settled (debounced), never for the empty one in between.
  const asking = !!query || types.length > 0 || filters.some(isComplete)
  const keys = sortKeys(sort, typeOrderings(schemas, types))
  const order = orderExpr(keys)
  // A query searches every text field at once, ranked by Sanity's score (lib/text-search);
  // types and filters alone list each type in the chosen order.
  const textResult = useQuery({
    ...textSearchQuery(query, asked.map(({s, filter}) => ({type: s.name, filter})), sort === 'best' ? '_score:desc' : order, 50),
    enabled: !!query && asked.length > 0,
    placeholderData: keepPreviousData,
    retry: false,
  })
  const listResults = useQueries({
    queries: asking && !query ? asked.map(({s, filter}) => ({...searchQuery(s.name, '', filter, order, 50), placeholderData: keepPreviousData, retry: false})) : [],
  })
  const perType = query ? [textResult] : listResults
  const results: Doc[] = !searching
    ? []
    : query
      ? (textResult.data ?? [])
      : perType
          .flatMap((r) => r.data ?? [])
          .sort(compareBy(keys, valueCompare(collate)))
          .slice(0, 50)
  const rows = showRecent ? recent.length : results.length
  useEffect(() => setActive(0), [query, types, filters, sort, showRecent])
  // Drawn near the view, as Sanity's list: the first rows, then more as the end scrolls near or
  // the keyboard nears it. All of up to 200 results on every response was most of global
  // search's script time per key at 4x CPU (task-69da2b03bcdba09f).
  const [shown, setShown] = useState(ROWS_STEP)
  useEffect(() => setShown(ROWS_STEP), [query, types, filters, sort])
  const drawn = Math.max(shown, active + ROWS_STEP)
  const more = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = more.current
    if (!el) return
    const io = new IntersectionObserver((es) => es.some((x) => x.isIntersecting) && setShown((n) => n + ROWS_STEP))
    io.observe(el)
    return () => io.disconnect()
  }, [drawn, results.length])
  // Keep keyboard selection visible without moving the caret out of search. A row lit by
  // the pointer stays where it is, as Sanity's: one half in view must not scroll the list.
  const byPointer = useRef(false)
  useEffect(() => {
    if (!byPointer.current) document.getElementById(`${listId}-${active}`)?.scrollIntoView({block: 'nearest'})
  }, [active, listId, rows])
  // Enter pressed before the results for what is typed have arrived opens the
  // first of THOSE results, not a stale row from the previous query.
  const offline = schemaResult.fetchStatus === 'paused' || perType.some((r) => r.fetchStatus === 'paused')
  const failed = schemaResult.isError || perType.some((r) => r.isError)
  const loading = query !== q.trim() || schemaResult.isFetching || perType.some((r) => r.isFetching)
  const settled = !offline && !failed && !loading && schemaResult.isSuccess && perType.every((r) => r.isSuccess)
  // J47: how many results, once they are in (a screen reader hears it after typing stops).
  const resultCount = settled && searching ? results.length : -1
  useEffect(() => {
    if (resultCount >= 0) announce(resultCount ? t(resultCount === 1 ? '{n} result' : '{n} results', {n: resultCount}) : t('No results found'))
  }, [resultCount, query, types, filters])
  const [pendingEnter, setPendingEnter] = useState(false)
  useEffect(() => {
    if (pendingEnter && (offline || failed)) setPendingEnter(false)
    else if (pendingEnter && settled) (setPendingEnter(false), openDoc(results[0]))
  })

  const remember = (list: Recent[]) => {
    touched.current = true
    setRecent(list)
    writeRecent(list)
    void putPref({data: {key: RECENT_PREF, value: {searches: list}}}).catch(() => {})
  }
  // Steady for the memoized rows (ResultRow): a keystroke re-renders the rows whose doc changed.
  const hover = useCallback((i: number) => ((byPointer.current = true), setActive(i)), [])
  const opener = useRef<(d: Doc, here: boolean) => void>(() => {})
  const open = useCallback((d: Doc, here: boolean) => opener.current(d, here), [])
  // `here` false: the browser opens the result in a new tab (Mod-click, middle click);
  // the search is still remembered, and the dialog stays open, as Sanity's.
  const openDoc = (d: Doc | undefined, here = true) => {
    if (!d || !settled) return
    remember(addRecent(recent, {query, types, filters: strip(filters)}))
    if (!here) return
    onClose(false)
    void navigate({href: structureHref(d)})
    focusFirstField(d._publishedId)
  }
  // A recent search comes back whole (query, types, filters) and moves to the top.
  const applyRecent = (r: Recent) => {
    setQ(r.query)
    setQuery(r.query)
    setTypes(r.types)
    setFilters(r.filters.map((f) => ({...f, id: crypto.randomUUID().slice(0, 8)})))
    remember(addRecent(recent, r))
    input.current?.focus()
  }

  opener.current = openDoc
  return (
    <div className="search-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose(true)}>
      <div ref={scope} className="search-dialog" role="dialog" aria-modal="true" aria-label={t('Search')}>
        <div className="search-bar">
          <button type="button" className="icon-btn search-back" aria-label={t('Close search')} tabIndex={-1} onClick={() => onClose(true)}>
            <ArrowLeft />
          </button>
          <SearchIcon />
          <input
            ref={input}
            autoFocus
            role="combobox"
            aria-label={t(searching ? 'Search results' : 'Recent searches')}
            aria-expanded={rows > 0}
            aria-controls={rows > 0 ? listId : undefined}
            aria-activedescendant={active < rows ? `${listId}-${active}` : undefined}
            placeholder={t('Search')}
            spellCheck={false}
            autoComplete="off"
            value={q}
            onChange={(e) => { setPendingEnter(false); setQ(e.target.value) }}
            onKeyDown={(e) => {
              byPointer.current = false
              if (e.key === 'ArrowDown') (e.preventDefault(), setActive((a) => Math.max(0, Math.min(a + 1, rows - 1))))
              else if (e.key === 'ArrowUp') (e.preventDefault(), setActive((a) => Math.max(a - 1, 0)))
              else if (e.key === 'Enter' && showRecent) (e.preventDefault(), recent[active] && applyRecent(recent[active]))
              else if (e.key === 'Enter') (e.preventDefault(), settled ? openDoc(results[active]) : !offline && !failed && setPendingEnter(true))
            }}
          />
          {q && (
            <button type="button" className="icon-btn" aria-label={t('Clear')} tabIndex={-1} onClick={() => (setQ(''), input.current?.focus())}>
              <Close />
            </button>
          )}
          <button type="button" className={`icon-btn search-toggle${filtersShown ? ' on' : ''}`} aria-label={t(filtersShown ? 'Hide filters' : 'Show filters')} onClick={() => setFiltersShown(!filtersShown)}>
            <Controls />
          </button>
        </div>
        <Suspense fallback={null}>
          {filtersShown && <SearchFilters schemas={docTypes} fields={fields} types={types} onTypes={setTypes} filters={filters} onFilters={setFilters} />}
          {/* Sanity drops the order row when nothing matches. */}
          {filtersShown && searching && !(results.length === 0 && settled) && <SearchOrdering sort={sort} onSort={setSort} schemas={docTypes} types={types} />}
        </Suspense>
        {searching && (offline ? <p className="search-empty" role="status">{t("You're offline. Reconnect to search.")}</p> : failed ? (
          <div className="search-empty" role="alert">
            <p>{t('Could not fetch search results. Please retry.')}</p>
            <button type="button" className="btn" onClick={() => {
              input.current?.focus()
              if (schemaResult.isError) void schemaResult.refetch()
              for (const r of perType) if (r.isError) void r.refetch()
            }}>{t('Retry search')}</button>
          </div>
        ) : null)}
        {(searching || showRecent) && (
          <div className="search-results">
            {showRecent && <p className="search-section-label">{t('Recent searches')}</p>}
            {rows > 0 && (
            <div role="listbox" id={listId} aria-label={t(showRecent ? 'Recent searches' : 'Search results')} aria-busy={searching && loading}>
            {showRecent &&
              recent.map((r, i) => (
                <div
                  key={JSON.stringify(r)}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  aria-label={[r.query, r.types.length ? typesLabel(schemas, r.types, t) : '', ...r.filters.map((f) => labelText(filterLabel({...f, id: ''}, fields.get(f.field), t, tag)))].filter(Boolean).join(', ')}
                  className="search-recent"
                  onMouseEnter={() => ((byPointer.current = true), setActive(i))}
                  onMouseDown={(e) => (e.preventDefault(), applyRecent(r))}
                >
                  <Clock />
                  {r.query && <span className="recent-query">{r.query}</span>}
                  {r.types.length > 0 && <span className="recent-pill">{typesLabel(schemas, r.types, t)}</span>}
                  {r.filters.map((f, k) => (
                    <span key={k} className="recent-pill filter">{labelText(filterLabel({...f, id: ''}, fields.get(f.field), t, tag))}</span>
                  ))}
                  <button
                    type="button"
                    className="icon-btn recent-remove"
                    aria-label={t('Remove recent search')}
                    tabIndex={-1}
                    onMouseDown={(e) => (e.preventDefault(), e.stopPropagation(), remember(recent.filter((_, k) => k !== i)), input.current?.focus())}
                  >
                    <Close />
                  </button>
                </div>
              ))}
            {results.slice(0, drawn).map((d, i) => (
              <ResultRow key={d._id} doc={d} index={i} listId={listId} selected={i === active} badge={schemaOf(schemas, d._type)?.title} onHover={hover} onOpen={open} />
            ))}
            {results.length > drawn && <div ref={more} className="search-more" aria-hidden="true" />}
            </div>
            )}
            {showRecent && (
              <button type="button" className="link-btn search-clear-recent" onClick={() => (remember([]), input.current?.focus())}>
                {t('Clear recent searches')}
              </button>
            )}
            {searching && loading && results.length === 0 && !offline && !failed && (
              <div className="search-skeleton" role="status" aria-label={t('Searching…')}>
                {Array.from({length: 6}, (_, i) => <span key={i} />)}
              </div>
            )}
            {searching && results.length === 0 && settled && (
              <div className="search-none" role="status">
                <p>{t('No results found')}</p>
                <p className="muted">{t('Try another keyword or adjust your filters')}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

const ROWS_STEP = 40

/**
 * One result row, memoized: typing re-rendered every row's preview on each key (up to 200 of
 * them), about half of global search's script time per key at 4x CPU (task-69da2b03bcdba09f).
 * A link to its document, as Sanity's: a plain press opens it here, Mod-click or the middle
 * button opens a new tab and the search stays open, and the context menu offers the link.
 */
const ResultRow = memo(function ResultRow({doc, index, listId, selected, badge, onHover, onOpen}: {doc: Doc; index: number; listId: string; selected: boolean; badge?: string; onHover: (i: number) => void; onOpen: (d: Doc, here: boolean) => void}) {
  const scoped = useScopedHref()
  return (
    <a
      id={`${listId}-${index}`}
      role="option"
      aria-selected={selected}
      href={scoped(structureHref(doc))}
      tabIndex={-1}
      onMouseEnter={() => onHover(index)}
      // Any button: the caret stays in the input.
      onMouseDown={(e) => {
        e.preventDefault()
        const press = linkPress(e)
        if (press !== 'none') onOpen(doc, press === 'here')
      }}
      // A plain click is ours (opened on the press, or waiting for the results): never a page load.
      onClick={(e) => linkPress(e) === 'here' && e.preventDefault()}
    >
      <DocPreview doc={doc} selected={false} badge={badge} />
    </a>
  )
}, (a, b) =>
  // Each typed prefix's results are new objects for the same docs: the same revision is the same row.
  a.doc._id === b.doc._id && a.doc._rev === b.doc._rev && a.doc._updatedAt === b.doc._updatedAt &&
  a.index === b.index && a.selected === b.selected && a.badge === b.badge && a.listId === b.listId && a.onHover === b.onHover && a.onOpen === b.onOpen)
