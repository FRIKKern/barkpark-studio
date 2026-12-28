import {useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type DragEvent, type FormEvent, type KeyboardEvent as ReactKeyboardEvent} from 'react'
import {onlineManager, useInfiniteQuery, useQuery, useQueryClient, type QueryClient} from '@tanstack/react-query'
import {assetQuery, assetsQuery, collectionsQuery, createFolder, KINDS, kindCountsQuery, REFINE, type Refine, saveAssetMeta, SORTS, type Sort, setCheckout, setMember, type Kind, type LibraryAsset, type Visibility} from '../lib/media-library'
import {reasonOf, unsavedElsewhere} from '../lib/edits'
import {Close, DocumentIcon, Search, Upload} from './icons'
import {toast} from './Toasts'
import {intlTag, useLocale, useT, type T} from '../lib/i18n'
import {mediaBytes} from '../lib/files'
import {folderTitle as titled} from '../lib/media-folder-title'
import {meQuery, useCanWrite} from '../lib/session'
import {MEDIA_TYPED} from '../lib/held-for'
import {uploadFile} from '../lib/upload'
import {batchToast, uploadBatch} from '../lib/media-drop'
import {imageSrc, TILE_PX} from '../lib/image'
import {AssetDeleteDialog, fetchUsage} from './AssetDelete'
import {RefPreview} from './Preview'
import {usePrimed} from '../lib/prime'
import {gridStop, onGridKey} from '../lib/grid-step'

// B08: the Media tool, after Barkpark's LiveView media library: folders, a visibility
// filter, and the checkout lock on an asset's edits. Laid out like Sanity's media
// browser: folders left, tiles in the middle, the picked asset's inspector right.

const SORT_TITLES: Record<Sort, string> = {'created-desc': 'Newest first', 'created-asc': 'Oldest first', 'updated-desc': 'Recently updated', relevance: 'Best match'}
const KIND_TITLES: Record<Kind, string> = {image: 'Images', video: 'Video', audio: 'Audio', document: 'Documents', other: 'Other'}
const REFINE_TITLES: Record<(typeof REFINE)[number], string> = {mimeType: 'Format', processing: 'Processing', status: 'Status'}
/** One asset's kind, as LiveView's list and inspector name it. */
const KIND_NAMES: Record<Kind, string> = {image: 'image', video: 'video', audio: 'audio', document: 'document', other: 'other'}
const fail = (title: string) => (e: unknown) => toast({tone: 'critical', title, description: reasonOf((e as Error).message) ?? (e as Error).message})

// Title and alt text typed and not saved yet, per asset (they wait for Save). They were the panel's
// own, so another pick, Close and Escape emptied them, unasked. The query cache holds them: they
// outlast a visit to another tool, Sign out drops them with everything else read or typed, and a
// lost session keeps them for the same editor only (lib/held-for.ts, components/SessionGate.tsx).
const FIELDS = ['title', 'altText'] as const
type Meta = Partial<Record<(typeof FIELDS)[number], string>>
/** `now`: the fields typed; `was`: what the asset read in each when its typing began. */
type Typed = {name: string; now: Meta; was: Meta}
const NONE: Record<string, Typed> = {}
const typedOf = (qc: QueryClient) => qc.getQueryData<Record<string, Typed>>(MEDIA_TYPED) ?? NONE
// A write outlives the inspector that started it. Keep its marker beside the edits until refresh ends.
const writeKey = (id: string) => ['media-writing', id]
const writing = (qc: QueryClient, id: string) => !!qc.getQueryData(writeKey(id))
/** What of `held` is still unsaved once the asset reads `saved`. */
const unsavedOf = (held: Typed, saved: Meta): Typed => {
  const left = FIELDS.filter((f) => held.now[f] !== undefined && held.now[f] !== saved[f])
  return {name: held.name, now: Object.fromEntries(left.map((f) => [f, held.now[f]])), was: Object.fromEntries(left.map((f) => [f, held.was[f]]))}
}
// Any asset's unsaved details, shown or not, make leaving the page ask first (B11's prompt).
let typedIn: QueryClient | undefined
const unsavedDetails = () => !!typedIn && Object.keys(typedOf(typedIn)).length > 0
function setTyped(qc: QueryClient, id: string, next: Typed | undefined) {
  const all = {...typedOf(qc)}
  if (next && Object.keys(next.now).length) all[id] = next
  else delete all[id]
  qc.setQueryDefaults(MEDIA_TYPED, {gcTime: Infinity})
  qc.setQueryData(MEDIA_TYPED, all)
  typedIn = qc
  unsavedElsewhere.add(unsavedDetails)
}
/** Read from the cache itself, not through useQuery: that renders a moment later, and the caret jumps to the end. */
function useTyped() {
  const qc = useQueryClient()
  const watch = useCallback((changed: () => void) => qc.getQueryCache().subscribe(changed), [qc])
  return useSyncExternalStore(watch, () => typedOf(qc), () => NONE)
}

/** What the URL keeps of the tool (routes/media.tsx): defaults are left out. */
export type MediaSearch = {kind?: Kind; folder?: string; q?: string; visibility?: Visibility; sort?: Sort; view?: 'list'}

export function MediaLibrary({search: kept, onSearch}: {search: MediaSearch; onSearch: (patch: Partial<MediaSearch>) => void}) {
  const t = useT()
  const locale = useLocale()
  const qc = useQueryClient()
  // One place picked on the left, as LiveView's: the whole library, a kind, or a folder. It,
  // the search, visibility, sort and view are the URL's (Back, a reload, a shared link).
  const {folder, kind} = kept
  const choice = useRef(0)
  const choose = (patch: MediaSearch) => {
    choice.current++
    onSearch(patch)
  }
  const setFolder = (f: string | undefined) => choose({folder: f, kind: undefined})
  const setKind = (k: Kind | undefined) => choose({kind: k, folder: undefined})
  const [q, setQ] = useState(kept.q ?? '')
  const [query, setQuery] = useState(kept.q ?? '')
  const visibility = kept.visibility ?? ''
  const setVisibility = (v: Visibility | '') => onSearch({visibility: v || undefined})
  // LiveView's Refine column: a format, processing state or status, each picked or not.
  const [refine, setRefine] = useState<Refine>({})
  const sort = kept.sort ?? 'created-desc'
  const setSort = (s: Sort) => onSearch({sort: s === 'created-desc' ? undefined : s})
  const view = kept.view ?? 'grid'
  const setView = (v: 'grid' | 'list') => onSearch({view: v === 'list' ? 'list' : undefined})
  // The search as typed goes to the URL once it settles; a URL that moves (Back) brings it here.
  // LiveView's: a search sorts by Best match (from Newest first), and cleared, Newest first again.
  useEffect(() => {
    if ((kept.q ?? '') === query) return
    const resort = query && sort === 'created-desc' ? {sort: 'relevance' as const} : !query && sort === 'relevance' ? {sort: undefined} : {}
    onSearch({q: query || undefined, ...resort})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query])
  useEffect(() => {
    if ((kept.q ?? '') !== query) (setQ(kept.q ?? ''), setQuery(kept.q ?? ''))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kept.q])
  // LiveView's Size slider: how wide a grid tile is.
  const [tile, setTile] = useState(150)
  const [picked, setPicked] = useState<string>()
  const typed = useTyped()
  useEffect(() => {
    const timer = setTimeout(() => setQuery(q.trim()), 200)
    return () => clearTimeout(timer)
  }, [q])
  // LiveView's "/ to focus": / outside a text field puts the caret in the search.
  const search = useRef<HTMLInputElement>(null)
  // Keys typed into the server-drawn box before React has it are put in again by this id (lib/hydrated.ts).
  const searchId = useId()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      if ((e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role=dialog]')) return
      e.preventDefault()
      search.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // A folder with no title is named in the studio's language (the server sends it empty).
  const folders = useQuery({...collectionsQuery, select: (cs) => cs.map((c) => ({...c, title: titled(c, t)}))})
  const filter = {collection: folder, kind, q: query || undefined, visibility: visibility || undefined, sort, refine}
  const pages = useInfiniteQuery(assetsQuery(filter))
  const list = pages.data?.pages.flatMap((p) => p.assets)
  const counts = useQuery(kindCountsQuery({q: filter.q, visibility: filter.visibility, refine})).data
  const [naming, setNaming] = useState<string | null>(null)
  const folderName = useRef<HTMLInputElement>(null)
  const creating = useRef(false)
  const [creatingFolder, setCreatingFolder] = useState(false)
  const {canWrite, createReason} = useCanWrite()
  const newFolder = async (e: FormEvent) => {
    e.preventDefault()
    // Keep Create focusable while saving. Guard every submit, including Enter from the field.
    if (creating.current) return
    const title = naming?.trim()
    if (!title) return setNaming(null)
    const input = folderName.current
    const turn = ++choice.current
    creating.current = true
    setCreatingFolder(true)
    let id: string
    try {
      id = await createFolder({data: {title}})
    } catch (err) {
      fail(t('Could not create collection'))(err)
      return
    } finally {
      creating.current = false
      setCreatingFolder(false)
    }
    // Escape can leave a new form with the very same name. Refresh the list either way.
    const unchanged = input && input === folderName.current && input.value === naming
    if (unchanged) setNaming(null)
    await qc.invalidateQueries({queryKey: ['media', 'collections']})
    if (unchanged && turn === choice.current && browse.current) setFolder(id)
  }
  const folderTitle = folders.data?.find((f) => f.id === folder)?.title
  // Upload (LiveView's Upload button, or files dropped on the browse area as on Sanity's):
  // each file in turn, into the library and the collection open now; one toast says how it went.
  const picker = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState<{done: number; of: number} | null>(null)
  const upload = async (files: File[]) => {
    if (!files.length || uploading) return
    const into = folder ? (folderTitle ?? t('the collection')) : undefined
    setUploading({done: 0, of: files.length})
    const result = await uploadBatch(files, {
      collection: folder,
      uploadFile: (file) => uploadFile(file, () => {}, new AbortController().signal),
      setMember,
      onProgress: (done, of) => setUploading({done, of}),
      reason: (e) => reasonOf((e as Error).message) ?? (e as Error).message,
    })
    setUploading(null)
    toast(batchToast(result, t, into))
    await qc.invalidateQueries({queryKey: ['media', 'assets']})
  }
  // The drop area: files dragged over the browse area show the overlay where it is scrolled to
  // (`over`: its scrollTop); without write access, or mid-upload, a drop is refused, never opened.
  const [over, setOver] = useState<number | null>(null)
  const takes = canWrite && !uploading
  const hasFiles = (e: DragEvent<HTMLElement>) => e.dataTransfer.types.includes('Files')
  const dropTarget = {
    onDragEnter: (e: DragEvent<HTMLElement>) => hasFiles(e) && takes && setOver(e.currentTarget.scrollTop),
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = takes ? 'copy' : 'none'
    },
    onDragLeave: (e: DragEvent<HTMLElement>) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(null),
    onDrop: (e: DragEvent<HTMLElement>) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      setOver(null)
      if (takes) void upload([...e.dataTransfer.files])
    },
  }
  const shown = list?.length ?? 0
  // Keyboard (QUALITY F5, F13): the grid is one Tab stop (the tile last focused), arrows move
  // between tiles; a picked asset's panel takes focus, and Close or Escape hand it back to the
  // tile (the search, when the tile is not listed), or after a delete to the tile that took its place.
  const [at, setAt] = useState(0)
  const browse = useRef<HTMLElement>(null)
  const focusAsset = (id: string | undefined) => id && (browse.current?.querySelector<HTMLElement>(`[data-asset="${CSS.escape(id)}"]`) ?? search.current)?.focus()
  const close = () => (setPicked(undefined), focusAsset(picked))
  const deleted = () => {
    const i = list?.findIndex((a) => a.id === picked) ?? -1
    const next = i < 0 ? undefined : (list![i + 1] ?? list![i - 1])
    if (picked) setTyped(qc, picked, undefined)
    setPicked(undefined)
    if (next) focusAsset(next.id)
    else search.current?.focus()
  }
  const total = pages.data?.pages[0]?.total ?? null
  return (
    <main className="media-tool">
      <nav className="media-folders" aria-label={t('Library')}>
        <h1>{t('Media')}</h1>
        <button type="button" className="type-row" aria-current={!folder && !kind} onClick={() => setFolder(undefined)}>
          {t('All media')}
          {counts && <span className="media-kind-count">{counts.total}</span>}
        </button>
        {KINDS.map((k) => (
          <button key={k} type="button" className="type-row media-kind" aria-current={kind === k} onClick={() => setKind(k)}>
            {t(KIND_TITLES[k])}
            {counts && <span className="media-kind-count">{counts.kinds[k] ?? 0}</span>}
          </button>
        ))}
        {counts && REFINE.some((f) => counts.refine[f].length) && <div className="desk-divider media-refine-head">{t('Refine')}</div>}
        {counts &&
          REFINE.filter((f) => counts.refine[f].length).map((f) => (
            <div key={f} className="media-refine" role="group" aria-label={t(REFINE_TITLES[f])}>
              <h2>{t(REFINE_TITLES[f])}</h2>
              {counts.refine[f].map((c) => (
                <button key={c.value} type="button" className="type-row" aria-pressed={refine[f] === c.value} onClick={() => setRefine({...refine, [f]: refine[f] === c.value ? undefined : c.value})}>
                  {c.value}
                  <span className="media-kind-count">{c.count}</span>
                </button>
              ))}
            </div>
          ))}
        <div className="desk-divider media-collections-head">
          {t('Collections')}
          <button type="button" className="icon-btn" aria-label={t('New collection')} data-tip={t('New collection')} disabled={!canWrite || naming !== null} title={createReason} onClick={() => (choice.current++, setNaming(''))}>
            +
          </button>
        </div>
        {folders.isError && (
          <p className="muted" role="alert">
            {t('Could not load collections.')} <button type="button" className="btn-text" onClick={() => void folders.refetch()}>{t('Retry')}</button>
          </p>
        )}
        {folders.data?.length === 0 && naming === null && <p className="muted media-empty-note">{t('No collections yet — click + to create one.')}</p>}
        {folders.data?.map((f) => (
          <button key={f.id} type="button" className="type-row" aria-current={folder === f.id} onClick={() => setFolder(f.id)}>
            {f.title}
          </button>
        ))}
        {naming !== null && (
          <form onSubmit={newFolder} className="media-new-folder">
            <input ref={folderName} className="input" aria-label={t('Collection name')} placeholder={t('Enter a collection name')} autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setNaming(null)} />
            <button type="submit" className="btn" aria-disabled={creatingFolder || undefined}>{creatingFolder ? t('Saving…') : t('Create')}</button>
          </form>
        )}
        {/* Every asset with unsaved details, whatever the search or collection lists; in view however long the nav is. */}
        {Object.keys(typed).length > 0 && (
          <div role="group" aria-label={t('Not saved')} style={{position: 'sticky', bottom: 0, maxHeight: '40vh', overflow: 'auto', flex: 'none', maxWidth: '100%', background: 'var(--bg)'}}>
            {Object.entries(typed).map(([id, {name}]) => (
              <button key={id} type="button" className="type-row" data-asset={id} aria-pressed={picked === id} title={name} onClick={() => setPicked(id)}>
                <span className="media-name">{name}</span>
                <span className="media-kind-count" style={{flex: 'none'}}>{t('Not saved')}</span>
              </button>
            ))}
          </div>
        )}
      </nav>
      <section ref={browse} className="media-browse" aria-label={folderTitle ?? (kind ? t(KIND_TITLES[kind]) : t('All media'))} {...dropTarget}>
        {over !== null && takes && (
          <div className="drop-overlay" aria-live="polite" style={{top: over, bottom: -over}}>
            <Upload /> {folderTitle ? t('Drop to upload to {collection}', {collection: folderTitle}) : t('Drop to upload')}
          </div>
        )}
        <header className="media-bar">
          <div className="search">
            <span className="search-icon"><Search /></span>
            <input ref={search} id={searchId} type="search" aria-label={t('Search media')} aria-keyshortcuts="/" placeholder={t('Search media')} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="input media-visibility" aria-label={t('Visibility')} value={visibility} onChange={(e) => setVisibility(e.target.value as Visibility | '')}>
            <option value="">{t('Any visibility')}</option>
            <option value="public">{t('Public')}</option>
            <option value="private">{t('Private')}</option>
          </select>
          <div className="media-views" role="group" aria-label={t('Result view')}>
            <button type="button" className="btn" aria-pressed={view === 'grid'} onClick={() => setView('grid')}>{t('Grid')}</button>
            <button type="button" className="btn" aria-pressed={view === 'list'} onClick={() => setView('list')}>{t('List')}</button>
          </div>
          <select className="input media-sort" aria-label={t('Sort')} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            {SORTS.map((o) => (
              <option key={o} value={o}>{t(SORT_TITLES[o])}</option>
            ))}
          </select>
          <input ref={picker} type="file" multiple hidden onChange={(e) => (void upload([...(e.target.files ?? [])]), (e.target.value = ''))} />
          <button type="button" className="publish media-upload" disabled={!canWrite || !!uploading} title={createReason} onClick={() => picker.current?.click()}>
            {uploading ? t('Uploading {done} of {of}…', uploading) : t('Upload')}
          </button>
        </header>
        {view === 'grid' && (
          <label className="media-size-slider">
            {t('Size')}
            <input type="range" min={100} max={300} step={25} value={tile} onChange={(e) => setTile(Number(e.target.value))} />
          </label>
        )}
        {list && shown > 0 && (
          <p className="media-count muted" role="status">
            {total !== null && total > shown ? t('Showing {shown} of {total} assets', {shown, total}) : (total ?? shown) === 1 ? t('1 asset') : t('{total} assets', {total: total ?? shown})}
          </p>
        )}
        {pages.isPending && <p className="list-empty" role="status">{t('Loading media…')}</p>}
        {pages.isError && (
          <div className="list-search-error" role="alert">
            <p>{t('Could not load the media library.')}</p>
            <button type="button" className="btn" onClick={() => void pages.refetch()}>{t('Retry')}</button>
          </div>
        )}
        {list?.length === 0 && <p className="list-empty" role="status">{query || visibility || kind || Object.values(refine).some(Boolean) ? t('No matching media') : folder ? t('This collection is empty') : t('No media yet')}</p>}
        {view === 'grid' ? (
          <ul className="media-grid" style={{gridTemplateColumns: `repeat(auto-fill, minmax(${tile}px, 1fr))`}} onKeyDown={(e) => onGridKey(e)}>
            {list?.map((a, i) => (
              <li key={a.id}>
                <Tile asset={a} picked={picked === a.id} unsaved={!!typed[a.id]} tabIndex={gridStop(i, at, shown)} onFocus={() => setAt(i)} onPick={() => setPicked(a.id)} />
              </li>
            ))}
          </ul>
        ) : (
          // LiveView's list: name (with its thumbnail), kind, format, size.
          !!list?.length && (
            <table className="media-list">
              <thead>
                <tr>
                  <th scope="col">{t('Name')}</th>
                  <th scope="col">{t('Kind')}</th>
                  <th scope="col">{t('Format')}</th>
                  <th scope="col" className="num">{t('Size')}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((a) => (
                  <tr key={a.id} aria-selected={picked === a.id}>
                    <td>
                      <button type="button" className="media-row" data-asset={a.id} aria-pressed={picked === a.id} onClick={() => setPicked(a.id)}>
                        <Thumb asset={a} />
                        <span className="media-name">{a.name}</span>
                      </button>
                    </td>
                    <td>{a.kind ? t(KIND_NAMES[a.kind as Kind] ?? a.kind) : ''}</td>
                    <td className="mono">{a.mimeType}</td>
                    <td className="num">{mediaBytes(a.size, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}
        {pages.hasNextPage && (
          <p className="media-more">
            <button type="button" className="btn" disabled={pages.isFetchingNextPage} onClick={() => void pages.fetchNextPage()}>
              {pages.isFetchingNextPage ? t('Loading media…') : total !== null ? t('Load more · {count} remaining', {count: total - shown}) : t('Load more')}
            </button>
          </p>
        )}
      </section>
      {picked && <Inspector id={picked} typed={typed[picked]} folder={folder} folders={folders.data ?? []} onClose={close} onDeleted={deleted} />}
    </main>
  )
}

/** A tile's thumbnail. While Barkpark makes it (a fresh image's first view), a spinner shows after 300 ms. */
function Thumb({asset}: {asset: LibraryAsset}) {
  const img = useRef<HTMLImageElement>(null)
  const [loaded, setLoaded] = useState(false)
  // A cached image may load before hydration, when onLoad is not listening yet.
  useEffect(() => void (img.current?.complete && setLoaded(true)), [])
  if (!asset.mimeType.startsWith('image/')) return <span className="media-thumb"><DocumentIcon /></span>
  return (
    <span className="media-thumb" aria-busy={!loaded || undefined}>
      <img ref={img} src={imageSrc(asset.id, TILE_PX)} alt="" loading="lazy" decoding="async" onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} />
      {!loaded && <span className="spinner" aria-hidden="true" />}
    </span>
  )
}

function Tile({asset, picked, unsaved, tabIndex, onFocus, onPick}: {asset: LibraryAsset; picked: boolean; unsaved: boolean; tabIndex: number; onFocus: () => void; onPick: () => void}) {
  const t = useT()
  const locale = useLocale()
  return (
    <button type="button" className="media-tile" data-asset={asset.id} aria-pressed={picked} tabIndex={tabIndex} onFocus={onFocus} onClick={onPick} title={asset.name}>
      <Thumb asset={asset} />
      <span className="media-name">{asset.name}</span>
      <span className="media-size muted">{mediaBytes(asset.size, locale)}</span>
      <span className="media-badges">
        {asset.checkedOutBy && <span className="badge" title={checkedOutBy(t, asset.checkedOutBy)}>{t('Locked')}</span>}
        {asset.visibility === 'private' && <span className="badge">{t('Private')}</span>}
        {unsaved && <span className="badge">{t('Not saved')}</span>}
      </span>
    </button>
  )
}

function Inspector({id, typed, folder, folders, onClose, onDeleted}: {id: string; typed?: Typed; folder?: string; folders: {id: string; title: string}[]; onClose: () => void; onDeleted: () => void}) {
  const t = useT()
  const locale = useLocale()
  const qc = useQueryClient()
  const {data: a, isError, refetch} = useQuery(assetQuery(id))
  const email = useQuery(meQuery).data?.email ?? null
  const watch = useCallback((changed: () => void) => qc.getQueryCache().subscribe(changed), [qc])
  const busy = useSyncExternalStore(watch, () => writing(qc, id), () => false)
  // Where it is used, as the image field's "Show usage" (Sanity's "Documents using file").
  const {data: uses, isError: usesFailed} = useQuery({queryKey: ['media-usage', id], queryFn: () => fetchUsage(id)})
  // One read per using document was an N+1 (task-3cd385d88d90944e): read in batches.
  const primedUse = usePrimed((uses ?? []).map((u) => ({types: [u._type], id: u._id})))
  const [deleting, setDeleting] = useState(false)
  // A picked asset's panel takes focus once it shows, unless focus has moved on elsewhere
  // (the search typed into meanwhile); once per asset, never on a refresh.
  const heading = useRef<HTMLHeadingElement>(null)
  const focusedFor = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!a || focusedFor.current === a.id) return
    focusedFor.current = a.id
    const active = document.activeElement
    if (!active || active === document.body || active.closest('[data-asset], .media-inspector')) heading.current?.focus()
  }, [a])
  // Escape closes the panel (a native select's own Escape, the delete dialog's and an input
  // method's stay theirs); in a text field it only leaves the field, for the panel's heading.
  const onEscape = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.nativeEvent.isComposing || deleting || (e.target as Element).closest('select')) return
    e.preventDefault()
    if ((e.target as Element).closest('input')) heading.current?.focus()
    else onClose()
  }
  const saved = {title: a?.title ?? '', altText: a?.altText ?? ''}
  const meta = {...saved, ...typed?.now}
  const type = (field: keyof Meta, value: string) => {
    const held = typedOf(qc)[id]
    setTyped(qc, id, {name: a?.name ?? id, now: {...held?.now, [field]: value}, was: {[field]: saved[field], ...held?.was}})
  }
  const discard = () => (setTyped(qc, id, undefined), heading.current?.focus())
  // Typed back to what is saved (or a colleague saved the same words): nothing left to save. Not
  // while a save is on its way: what is saved is about to change.
  useEffect(() => {
    // A write can start after render, or finish before useQuery delivers the new title.
    if (!a || !typed || busy || writing(qc, id) || a !== qc.getQueryData(assetQuery(id).queryKey)) return
    const left = unsavedOf(typed, {title: a.title ?? '', altText: a.altText ?? ''})
    if (Object.keys(left.now).length < Object.keys(typed.now).length) setTyped(qc, id, left)
  }, [qc, id, a, typed, busy])
  /** `run`, failing at once with no network, or when it goes before the answer: a query would wait for it, and a request can stay open (Chromium, lib/upload.ts). */
  const whileOnline = <R,>(run: (gone: AbortSignal) => Promise<R>) =>
    new Promise<R>((resolve, reject) => {
      const gone = new AbortController()
      const check = (): void => {
        if (onlineManager.isOnline()) return
        stop()
        reject(new Error(t('The network is unreachable.')))
        gone.abort()
      }
      const stop = onlineManager.subscribe(check)
      check()
      if (!gone.signal.aborted) void run(gone.signal).then(resolve, reject).finally(stop)
    })
  // Only the fields typed are sent, as they were when Save was pressed, so a colleague's change to
  // the other one stands. Words typed after that stay unsaved, on this asset, whichever is shown by then.
  // Who is signed in is asked again first: the session can be someone else's by now (another tab)
  // before this page hears of it, and one editor's words never go out as the next one's.
  const save = async () => {
    const sent = typedOf(qc)[id]?.now
    if (!sent) return
    await qc.invalidateQueries({queryKey: meQuery.queryKey, refetchType: 'none'})
    const now = await whileOnline(() => qc.fetchQuery(meQuery)).catch((e: unknown) => {
      void qc.cancelQueries({queryKey: meQuery.queryKey}) // left open, it would hold up the next Save
      throw e
    })
    if ((now.email ?? null) !== email || !typedOf(qc)[id]) return
    await whileOnline((signal) => saveAssetMeta({data: {id, set: sent}, signal}))
    qc.setQueryData(assetQuery(id).queryKey, (was) => was && {...was, ...sent})
    const held = typedOf(qc)[id]
    if (held) setTyped(qc, id, unsavedOf({...held, was: {...held.was, ...sent}}, sent))
  }
  const refresh = () => Promise.all([qc.invalidateQueries({queryKey: ['media', 'asset', id]}), qc.invalidateQueries({queryKey: ['media', 'assets']})])
  /** Run a write, refresh, and say whether it worked (a refusal is shown, never a success). */
  const act = (title: string, run: () => Promise<unknown>) => async () => {
    // A form can submit without a button click. Claim the asset before the first await.
    if (writing(qc, id)) return false
    qc.setQueryDefaults(['media-writing'], {gcTime: Infinity})
    const marker = qc.setQueryData(writeKey(id), {})
    try {
      await run()
      // Written by now: a network gone while it is read again is no failure, and holds no button.
      const read = refresh()
      await whileOnline(() => read).catch(() => {})
      return true
    } catch (e) {
      fail(title)(e)
      return false
    } finally {
      // A session reset may have cleared the cache and another write taken its place.
      if (qc.getQueryData(writeKey(id)) === marker) qc.removeQueries({queryKey: writeKey(id), exact: true})
    }
  }
  if (isError)
    return (
      <aside className="inspector media-inspector" aria-label={t('Asset')} role="alert">
        {t('Could not load this asset.')} <button type="button" className="btn-text" onClick={() => void refetch()}>{t('Retry')}</button>
        {typed && (
          <p className="paper-fb" data-tone="warn">
            {t('Not saved')}: {FIELDS.map((f) => typed.now[f]).filter(Boolean).join(' · ')} <button type="button" className="btn-text" onClick={discard}>{t('Discard')}</button>
          </p>
        )}
      </aside>
    )
  if (!a) return <aside className="inspector media-inspector" aria-label={t('Asset')} aria-busy="true" />
  // The lock (LiveView's checkout): held by someone else, the metadata waits for them.
  const heldByOther = !!a.checkoutLabel && a.checkoutLabel !== 'you'
  const editReason = !a.canEdit ? t('You may not edit this asset') : heldByOther ? checkedOutBy(t, a.checkoutLabel!) : undefined
  // Someone saved other words in a field typed in here: both are shown, and Save keeps the ones typed.
  const clash = (field: keyof Meta) =>
    !busy && typed?.now[field] !== undefined && typed.was[field] !== saved[field] && <p className="paper-fb" data-tone="warn">{t('Changed elsewhere since you began writing. It now reads “{value}”.', {value: saved[field]})}</p>
  return (
    <aside className="inspector media-inspector" aria-label={t('Asset')} onKeyDown={onEscape}>
      <header>
        <h2 ref={heading} tabIndex={-1}>{a.name}</h2>
        <button type="button" className="icon-btn" aria-label={t('Close asset')} onClick={onClose}>
          <Close />
        </button>
      </header>
      {a.mimeType.startsWith('image/') && <img className="media-preview" src={imageSrc(a.id, 1200)} alt={a.altText ?? ''} decoding="async" />}
      {/* LiveView's chips: processing state, then visibility. */}
      <p className="media-chips">
        {a.processing && <span className="badge" data-tone={a.processing === 'ready' ? 'positive' : a.processing === 'failed' ? 'critical' : undefined}>{t(a.processing)}</span>}
        {a.visibility && <span className="badge">{t(a.visibility === 'private' ? 'Private' : 'Public')}</span>}
      </p>
      <dl className="paper-facts">
        <dt>{t('Kind')}</dt>
        <dd>{a.kind ? t(KIND_NAMES[a.kind as Kind] ?? a.kind) : t('unknown')}</dd>
        <dt>{t('MIME')}</dt>
        <dd className="mono">{a.mimeType || t('unknown')}</dd>
        <dt>{t('Size')}</dt>
        <dd>{mediaBytes(a.size, locale)}</dd>
        {a.updatedAt && (
          <>
            <dt>{t('Updated')}</dt>
            <dd>{new Date(a.updatedAt).toLocaleString(intlTag(locale), {month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit'})}</dd>
          </>
        )}
        <dt>{t('Visibility')}</dt>
        {/* Barkpark sends its visibility copy in English; the Studio says it in the editor's language. */}
        <dd>{a.visibilityNotice ? t(a.visibilityNotice.label) : a.visibility ? t(a.visibility === 'private' ? 'Private' : 'Public') : t('unknown')}</dd>
      </dl>
      <p className="media-file-actions">
        {a.link && (
          <button type="button" className="btn" onClick={() => navigator.clipboard.writeText(a.link!).then(() => toast({title: t('The URL is copied to the clipboard')}))}>
            {t('Copy link')}
          </button>
        )}
        <a className="btn" href={`/api/media/${encodeURIComponent(a.id)}`} target="_blank" rel="noreferrer">
          {t('Open file')}
        </a>
      </p>
      {a.visibilityNotice && <p className="muted media-note">{t(a.visibilityNotice.copy)}</p>}
      <section className="media-section" aria-label={t('Checkout')}>
        <h3>{t('Checkout')}</h3>
        <p role="status">{a.checkoutLabel ? checkedOutBy(t, a.checkoutLabel) : t('Not checked out. Check it out to keep others from editing it while you do.')}</p>
        {a.checkoutLabel === 'you' ? (
          <button type="button" className="btn" disabled={busy} onClick={act(t('Could not release the asset'), () => setCheckout({data: {id, out: false}}))}>{t('Release')}</button>
        ) : (
          <button type="button" className="btn" disabled={busy || heldByOther || !a.canEdit} title={editReason} onClick={act(t('Could not check out the asset'), () => setCheckout({data: {id, out: true}}))}>{t('Check out')}</button>
        )}
      </section>
      {/* Keyed: another asset, or another editor, gets fields of its own, so the browser's Undo never brings these words there. */}
      <form
        key={`${id} ${email}`}
        className="media-section"
        aria-label={t('Details')}
        onSubmit={(e) => {
          e.preventDefault()
          void act(t('Could not save the details'), save)()
        }}
      >
        <h3>{t('Details')}</h3>
        <label className="paper-label" htmlFor="media-title">{t('Title')}</label>
        <input id="media-title" className="input" value={meta.title} readOnly={!!editReason} title={editReason} aria-describedby={typed?.now.title !== undefined ? 'media-unsaved' : undefined} onChange={(e) => type('title', e.target.value)} />
        {clash('title')}
        <label className="paper-label" htmlFor="media-alt">{t('Alt text')}</label>
        <input id="media-alt" className="input" value={meta.altText} readOnly={!!editReason} title={editReason} aria-describedby={typed?.now.altText !== undefined ? 'media-unsaved' : undefined} onChange={(e) => type('altText', e.target.value)} />
        {clash('altText')}
        {typed && <p id="media-unsaved" className="paper-fb" data-tone="warn">{t('Not saved')}</p>}
        {editReason && <p className="paper-fb" data-tone="warn">{editReason}</p>}
        <button type="submit" className="btn" disabled={busy || !!editReason || !typed}>{t('Save')}</button>
        {typed && <button type="button" className="btn-text" disabled={busy} onClick={discard}>{t('Discard')}</button>}
      </form>
      <section className="media-section" aria-label={t('Collections')}>
        <h3>{t('Collections')}</h3>
        {folder ? (
          <button type="button" className="btn" disabled={busy} onClick={act(t('Could not remove it from the collection'), () => setMember({data: {collection: folder, asset: id, member: false}}))}>
            {t('Remove from collection')}
          </button>
        ) : folders.length ? (
          <select
            className="input"
            aria-label={t('Add to collection')}
            value=""
            disabled={busy}
            onChange={(e) => e.target.value && void act(t('Could not add to collection'), () => setMember({data: {collection: e.target.value, asset: id, member: true}}))().then((ok) => ok && toast({title: t('Added to collection')}))}
          >
            <option value="">{t('Add to collection…')}</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>{f.title}</option>
            ))}
          </select>
        ) : (
          <p className="muted">{t('Folder collections hold curated sets of assets.')}</p>
        )}
      </section>
      {/* Where it is used; each opens in Structure. One in use can't be deleted (J36's dialog says so). */}
      <section className="media-section" aria-label={t('Documents using file')}>
        <h3>{t('Documents using file')}</h3>
        {usesFailed ? (
          <p role="alert">{t('Could not load the documents')}</p>
        ) : uses === undefined ? (
          <p className="muted">{t('Looking…')}</p>
        ) : uses.length ? (
          <ul className="usage-list">
            {uses.map((u) => (
              <li key={u._id}>
                <RefPreview type={u._type} id={u._id} href={`/structure/${u._type};${u._id}`} selected={false} primed={primedUse(u._id)} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">
            {t('No documents are using file')} <code>{a.name}</code>
          </p>
        )}
      </section>
      <p className="media-file-actions">
        <button type="button" className="btn danger" disabled={busy || !!editReason} title={editReason} onClick={() => setDeleting(true)}>
          {t('Delete')}
        </button>
      </p>
      {deleting && (
        <div className="media-delete-layer">
          <AssetDeleteDialog
            kind={a.mimeType.startsWith('image/') ? 'image' : 'file'}
            asset={{id: a.id, name: a.name}}
            path="media"
            openRef={(type, doc) => ({href: `/structure/${type};${doc}`, selected: false, active: false})}
            onClose={() => setDeleting(false)}
            onOpen={() => setDeleting(false)}
            onDeleted={onDeleted}
          />
        </div>
      )}
    </aside>
  )
}

/** "Checked out by Ada"; Barkpark names the reader's own checkout "you". */
const checkedOutBy = (t: T, who: string) => t('Checked out by {who}', {who: who === 'you' ? t('you') : who})
