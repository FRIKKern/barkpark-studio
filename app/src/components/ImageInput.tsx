import {useCallback, useContext, useEffect, useId, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent} from 'react'
import {useInfiniteQuery, useQuery, useQueryClient} from '@tanstack/react-query'
import {DialogBox, MenuPopover, PaneOverlay} from './FocusScopes'
import {DocIdContext, EditPathContext, FieldView, FormDisabledContext, type OpenRef} from './Fields'
import {ImageBox} from './ImageBox'
import {usePickerRetry} from './picker-retry'
import {HeldValueContext, useLateChange} from './late-change'
import {carriesFiles} from './FileBox'
import {actControl, boxOf, markLive, takeHeld, type Act} from '../lib/held-act'
import {toast} from './Toasts'
import {RefPreview} from './Preview'
import {Close as CloseIcon, Copy as CopyIcon, Crop as CropIcon, Download, Ellipsis, ErrorOutline, ImageIcon, LinkIcon, Reset, Search as SearchIcon, Trash, Undo, Upload} from './icons'
import {AssetDeleteDialog, fetchUsage} from './AssetDelete'
import type {Doc, Field} from '../lib/data'
import {getPath} from '../lib/paths'
import {dropMediaTyped} from '../lib/held-for'
import {useT} from '../lib/i18n'
import {UnsupportedAssetCard} from './BrokenValues'
import {assetUrl, cropView, sanityImageId, dragCrop, fitHotspot, imageSrc, TILE_PX, hotspotPreview, imageRef, moveCrop, pickedImage, moveHotspot, NO_CROP, NO_HOTSPOT, resizeHotspot, type Crop, type CropSide, type Hotspot, type ImageValue, imageAccept, mayTakeImage, takesImage} from '../lib/image'
import {uploadFile, uploadReason, UploadError} from '../lib/upload'
import {uploadMeta} from '../lib/image-meta'
import {readFileInfo, useFileInfo} from '../lib/file-info'
import {equal} from '../lib/pt-value'
import {UploadProgress} from './UploadProgress'
import {usePrimed} from '../lib/prime'

// J12, after Sanity's image input: upload; the image with an "Edit hotspot and
// crop" button (when the schema asks for options.hotspot) and an options menu;
// the image's own fields (alt) below it. Hotspot and crop are edited in a dialog
// with the mouse or the keyboard: the circle (hotspot) and the rectangle (crop)
// are focusable, arrows move them by 0.5% of the image, Shift+arrows by 2.5%.
// J36: drop a file on it ("Drop to upload"), paste one into it, a failed upload
// says so and offers Retry (Sanity only toasts), replace (Upload / Select in the
// menu) and Clear, and Select picks an image already in the library, whose "…"
// shows which documents use it.

type Props = {id: string; field: Field; value: unknown; onChange: (v: unknown) => void; readOnly?: boolean; openRef: OpenRef}

const sameSource = (a: ImageValue, b: ImageValue) => imageRef(a) === imageRef(b) && a.assetId === b.assetId && a.url === b.url

// A list item can close and reopen while its previous input still has a write pending.
const choices = new WeakMap<object, Map<string, symbol>>()

const filesOf = (list: FileList | DataTransferItemList | undefined | null): File[] =>
  Array.from((list ?? []) as ArrayLike<File | DataTransferItem>).flatMap((item) => {
    const f = item instanceof File ? item : item.kind === 'file' ? item.getAsFile() : null
    return f ? [f] : []
  })

// task-05dc: this is the live part only, inside ImageFrame (ImageBox.tsx), which draws the
// field's box and the image's own fields (alt) outside the chunk, so they never swap with it.
export function ImageInput({id, field, value, onChange, readOnly, openRef}: Props) {
  const image = (value && typeof value === 'object' ? value : {}) as ImageValue
  const ref = imageRef(image)
  const editPath = useContext(EditPathContext)
  const formDisabled = useContext(FormDisabledContext)
  const t = useT()
  const file = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState<{name: string; progress: number; stop: AbortController} | null>(null)
  const [failed, setFailed] = useState<File | null>(null)
  const [over, setOver] = useState<'ok' | 'rejected' | null>(null)
  // options.accept (default 'image/*'), as Sanity reads it for the chooser and for refusing files.
  const accept = imageAccept(field.options)
  const [menu, setMenu] = useState(false)
  const [editing, setEditing] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  const title = field.title ?? field.name
  const write = useLateChange(id, value, onChange)
  // One path per part, so an editor on the alt text and one on the crop both keep theirs. A dialog that
  // holds its value itself has no paths: both parts in one change, on the image as it is then.
  // A moved hotspot leaves the crop as the image has it then: a replacement may not be drawn yet.
  const place = (hotspot: Hotspot, crop: Crop, moved: 'crop' | 'hotspot') => {
    const framing = (now: unknown) => {
      const frame = moved === 'crop' ? crop : ((now as ImageValue | undefined)?.crop ?? NO_CROP)
      return {hotspot: equal(frame, crop) ? hotspot : fitHotspot(hotspot, frame), crop: frame}
    }
    if (editPath) {
      editPath(`${id}.hotspot`, framing(getPath(qc.getQueryData<Doc>(['doc', docId]), id)).hotspot)
      if (moved === 'crop') editPath(`${id}.crop`, crop)
      else write((now) => now ?? NO_CROP, '.crop')
    } else write((now) => (imageRef(now) ? {...(now as ImageValue), ...framing(now)} : now))
  }
  const qc = useQueryClient()
  const owner = useContext(HeldValueContext) ?? (editPath ? qc : file)
  const docId = useContext(DocIdContext)
  const key = JSON.stringify([docId, id])
  const [retry, setRetry] = useState<{next: string; previous: ImageValue} | null>(null)
  const beginChoice = () => {
    setRetry(null)
    const pending = choices.get(owner) ?? new Map<string, symbol>()
    const turn = Symbol()
    choices.set(owner, pending.set(key, turn))
    return {current: () => pending.get(key) === turn, finish: () => pending.get(key) === turn && pending.delete(key)}
  }
  // Sites reading the old shape need the URL in the very same change as the new ref.
  const choose = async (next: string, turn = beginChoice()) => {
    if (!turn.current()) return
    if (typeof image.assetId !== 'string' && typeof image.url !== 'string') {
      turn.finish()
      return write((now) => pickedImage(now && typeof now === 'object' ? (now as ImageValue) : {}, next))
    }
    const info = await readFileInfo(next).catch(() => null)
    if (!turn.finish()) return
    const url = typeof info?.url === 'string' ? info.url.trim() : ''
    if (!url) return setRetry({next, previous: image})
    write((now) => {
      const current = now as ImageValue | undefined
      if (!current || !sameSource(image, current)) return now
      const picked = pickedImage(current, next, url)
      // Drop the old framing, but keep adjustments made while waiting.
      for (const part of ['crop', 'hotspot'] as const) if (!equal(image[part], current[part])) picked[part] = current[part]
      return picked
    })
  }

  // Progress as it goes; Cancel aborts it and the field keeps its value.
  const upload = async (f: File) => {
    const turn = beginChoice()
    const stop = new AbortController()
    setUploading({name: f.name, progress: 0, stop})
    setFailed(null)
    try {
      const next = await uploadFile(f, (progress) => setUploading((u) => (u && u.stop === stop ? {...u, progress} : u)), stop.signal, uploadMeta(field.options))
      void choose(next, turn)
    } catch (err) {
      turn.finish()
      if ((err as Error).name === 'AbortError') return
      // Too large goes no better a second time: no Retry for it. The reason in the editor's words.
      if (!(err instanceof UploadError && err.tooLarge)) setFailed(f)
      toast({tone: 'critical', title: t('Upload failed'), description: uploadReason(err, t)})
    } finally {
      setUploading((u) => (u?.stop === stop ? null : u))
    }
  }
  // Only an image the field accepts goes up: a file the chooser let through ("All files"), or a dropped
  // or pasted one that is not an image or not of options.accept, is refused and said, as Sanity's refuses it.
  const take = (list: File[]) => {
    const f = list.find((file) => takesImage(accept, file))
    if (f) void upload(f)
    else if (list.length) toast({tone: 'critical', title: t("Can't upload this file here")})
  }
  const pick = () => file.current?.click()
  const url = ref ? assetUrl(ref) : undefined
  // Drop and paste land on the image box (empty or filled), as in Sanity. Not in a form shown to
  // read (the published side): its disabled fieldset stops the buttons, not these.
  const target = readOnly || formDisabled
    ? {}
    : {
        onDragEnter: (e: DragEvent<HTMLElement>) =>
          carriesFiles(e) && (e.preventDefault(), setOver([...e.dataTransfer.items].some((i) => i.kind === 'file' && mayTakeImage(accept, i.type)) ? 'ok' : 'rejected')),
        onDragOver: (e: DragEvent<HTMLElement>) => carriesFiles(e) && e.preventDefault(),
        onDragLeave: (e: DragEvent<HTMLElement>) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(null),
        onDrop: (e: DragEvent<HTMLElement>) => {
          e.preventDefault()
          setOver(null)
          take(filesOf(e.dataTransfer.files))
        },
        onPaste: (e: ClipboardEvent<HTMLElement>) => {
          const list = filesOf(e.clipboardData.files).length ? filesOf(e.clipboardData.files) : filesOf(e.clipboardData.items)
          if (list.length) (e.preventDefault(), take(list))
        },
      }
  const overlay = over && (
    <div className="drop-overlay" aria-live="polite" data-rejected={over === 'rejected' || undefined}>
      {over === 'rejected' ? (
        <>
          <ErrorOutline /> {t("Can't upload this file here")}
        </>
      ) : (
        <>
          <Upload /> {t('Drop to upload')}
        </>
      )}
    </div>
  )
  const act = (a: Act) => (a === 'upload' ? pick() : a === 'select' ? setBrowsing(true) : a === 'menu' ? setMenu((m) => !m) : setEditing(true))
  // task-05dc: as this replaces the box drawn before the chunk, the focus goes to the same button,
  // and a press held on it is done if the person was still on it (lib/held-act.ts).
  useEffect(() => {
    const container = boxOf(file.current)
    markLive(container)
    const {act, focus} = container ? takeHeld(container) : {}
    if (focus && container) actControl(container, focus)?.focus()
    if (act === 'upload') file.current?.click()
    else if (act === 'select') setBrowsing(true)
    else if (act === 'menu') setMenu(true)
    else if (act === 'edit') setEditing(true)
  }, [id])

  return (
    <>
      <ImageBox
        id={id}
        field={field}
        value={value}
        readOnly={readOnly}
        live={{
          target,
          over: !!over,
          overlay,
          chooser: <input ref={file} type="file" accept={accept} hidden onChange={(e) => (take(filesOf(e.target.files)), (e.target.value = ''))} />,
          uploading: uploading && <UploadProgress name={uploading.name} progress={uploading.progress} onCancel={() => uploading.stop.abort()} />,
          failed: !!failed,
          onRetry: () => failed && void upload(failed),
          act,
          onWarm: () => warmMediaList(accept),
          menu,
          onMenuBlur: () => setMenu(false),
          menuItems: (
            // Sanity's: centred under the button, as wide as its items, a rule between its groups.
            <MenuPopover className="popover menu image-menu field-image-menu" centered onClose={() => setMenu(false)} aria-labelledby={`${id}-menuButton`}>
              <button type="button" role="menuitem" className="menu-item" disabled={readOnly} onClick={() => (setMenu(false), pick())}>
                <Upload /> {t('Upload')}
              </button>
              <hr />
              <button type="button" role="menuitem" className="menu-item" disabled={readOnly} onPointerEnter={() => warmMediaList(accept)} onFocus={() => warmMediaList(accept)} onClick={() => (setMenu(false), setBrowsing(true))}>
                <SearchIcon /> {t('Select')}
              </button>
              <hr />
              <a role="menuitem" className="menu-item" href={url} download onClick={() => setMenu(false)}>
                <Download /> {t('Download')}
              </a>
              <button
                type="button"
                role="menuitem"
                className="menu-item"
                onClick={() => (setMenu(false), navigator.clipboard.writeText(new URL(url!, location.href).href).then(() => toast({title: t('The URL is copied to the clipboard')})))}
              >
                <CopyIcon /> {t('Copy URL')}
              </button>
              <hr />
              <button type="button" role="menuitem" className="menu-item danger" disabled={readOnly} onClick={() => (setMenu(false), beginChoice().finish(), onChange(undefined))}>
                <Reset /> {t('Clear field')}
              </button>
            </MenuPopover>
          ),
        }}
      />
      {retry && sameSource(retry.previous, image) && (
        <div className="list-search-error" role="alert">
          <p>{t('Could not get the new image URL. The image has not changed.')}</p>
          <button type="button" className="btn" disabled={readOnly} onClick={() => void choose(retry.next)}>{t('Retry')}</button>
        </div>
      )}
      {editing && url && (
        <HotspotDialog
          title={title}
          url={imageSrc(ref!, 1600)}
          hotspot={image.hotspot ?? NO_HOTSPOT}
          crop={image.crop ?? NO_CROP}
          onChange={place}
          onClose={() => setEditing(false)}
        />
      )}
      {browsing && <AssetPicker title={title} path={id} accept={accept} openRef={openRef} onPick={(next) => (setBrowsing(false), void choose(next))} onClose={() => setBrowsing(false)} />}
    </>
  )
}

type Asset = {id: string; name: string}
type MediaPage = {images: Asset[]; nextOffset: number | null}

// accept: the field's options.accept; the list holds only the images it takes ('image/*' or none: every image).
const mediaPage = (offset: number, accept = '') => fetch(`/api/media/?offset=${offset}${accept && accept !== 'image/*' ? `&accept=${encodeURIComponent(accept)}` : ''}`).then((r) => (r.ok ? (r.json() as Promise<MediaPage>) : Promise.reject(new Error(`media list → ${r.status}`))))

// The first page takes 0.1-0.45 s, nearly all of it Barkpark's; Select asks for it when
// the pointer or focus reaches it, so the wait runs under the hover-to-click. A request
// older than 5 s is dropped and the dialog asks again, so a fresh upload still shows.
let early: {at: number; accept: string; page: Promise<MediaPage>} | null = null
const warmMediaList = (accept = '') => {
  if (early && early.accept === accept && Date.now() - early.at < 5000) return
  const page = mediaPage(0, accept)
  page.catch(() => {})
  early = {at: Date.now(), accept, page}
}
const firstPage = (accept = '') => {
  const warm = early && early.accept === accept && Date.now() - early.at < 5000 ? early.page : null
  early = null
  return warm ?? mediaPage(0, accept)
}

// Media at scale (task-5374a17d7bec08ab): "Load more" waited for its page's list call
// (~0.4 s) after the click, 850 ms to drawn against Sanity's 550. The next page is asked
// for as soon as one is drawn, and the click takes it from here.
const ahead = new Map<string, {at: number; page: Promise<MediaPage>}>()
const readAhead = (offset: number, accept = '') => {
  const key = `${offset} ${accept}`
  if ((ahead.get(key)?.at ?? 0) > Date.now() - 30_000) return
  const page = mediaPage(offset, accept)
  page.catch(() => ahead.delete(key))
  ahead.set(key, {at: Date.now(), page})
}
const nextPage = (offset: number, accept = '') => {
  const key = `${offset} ${accept}`
  const warm = ahead.get(key)
  ahead.delete(key)
  return warm && warm.at > Date.now() - 30_000 ? warm.page : mediaPage(offset, accept)
}

/** Sanity's "Select image for <field>": the library as tiles; each tile's "…" shows where it is used. */
export function AssetPicker({title, path, accept = '', openRef, onPick, onClose}: {title: string; path: string; accept?: string; openRef: OpenRef; onPick: (ref: string) => void; onClose: () => void}) {
  // A page at a time, newest first; "Load more" reads the next, as Sanity's picker does.
  // Each open starts again at the first page (gcTime 0): a cached list would show first
  // and then refetch every page it had loaded, one after another, with a fresh upload
  // missing and the tiles moving under the pointer for seconds.
  const {data, isPending, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage} = useInfiniteQuery({
    queryKey: ['media', 'picker', accept],
    gcTime: 0,
    initialPageParam: 0,
    queryFn: ({pageParam}) => (pageParam === 0 ? firstPage(accept) : nextPage(pageParam, accept)),
    getNextPageParam: (last) => last.nextOffset ?? undefined,
  })
  const assets = data?.pages.flatMap((p) => p.images)
  const nextOffset = data?.pages.at(-1)?.nextOffset
  useEffect(() => void (nextOffset != null && readAhead(nextOffset, accept)), [nextOffset, accept])
  // The first tiles load lazily (they come first); once a dozen are drawn the rest of the page
  // loads too, so a scroll finds its thumbnails drawn (390 ms to drawn against Sanity's 150,
  // which loads its whole page at once). Not sooner: a hundred requests at once held the first
  // dozen back (the grid took 0.7-1.6 s instead of 0.5).
  const [eager, setEager] = useState(false)
  const drawn = useRef(0)
  const tileLoaded = () => void (!eager && ++drawn.current >= 12 && setEager(true))
  const t = useT()
  const qc = useQueryClient()
  const [usageOf, setUsageOf] = useState<Asset | null>(null)
  const [deleting, setDeleting] = useState<Asset | null>(null)
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const {retry, guardRetry, loadMore} = usePickerRetry(refetch, fetchNextPage)
  return (
    <PaneOverlay>
      <div className="dialog-backdrop" onClickCapture={guardRetry} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <DialogBox className="dialog asset-dialog" aria-modal="true" aria-labelledby={`${path}-assets-title`} onClose={onClose}>
          <header>
            <h2 id={`${path}-assets-title`}>{t('Select image for "{title}"', {title})}</h2>
            <button type="button" className="icon-btn" aria-label={t('Close dialog')} onClick={onClose}>
              <CloseIcon />
            </button>
          </header>
          <div className="dialog-body">
            {isPending && <p className="muted">{t('Loading images…')}</p>}
            {error && (
              <div className="list-search-error" role="alert">
                <p>{t('Could not load the images: {message}', {message: (error as Error).message})}</p>
                <button type="button" className="btn" onClick={retry}>{t('Retry')}</button>
              </div>
            )}
            {assets?.length === 0 && !hasNextPage && <p className="muted">{t('No images yet. Upload one first.')}</p>}
            <div className="asset-grid">
              {assets?.map((a) => (
                <div key={a.id} className="asset-tile">
                  <button type="button" className="asset-pick" aria-label={a.name} title={a.name} onClick={() => onPick(`asset-${a.id}`)}>
                    <img src={imageSrc(a.id, TILE_PX)} alt={a.name} loading={eager ? 'eager' : 'lazy'} decoding="async" onLoad={tileLoaded} />
                  </button>
                  <div className="menu-wrap asset-more" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setMenuFor(null)}>
                    <button id={`asset-${a.id}-menuButton`} type="button" className="icon-btn" aria-label={t('{name}: more', {name: a.name})} aria-haspopup="menu" aria-expanded={menuFor === a.id} onClick={() => setMenuFor(menuFor === a.id ? null : a.id)}>
                      <Ellipsis />
                    </button>
                    {menuFor === a.id && (
                      <MenuPopover className="popover menu image-menu" onClose={() => setMenuFor(null)} aria-labelledby={`asset-${a.id}-menuButton`}>
                        <button type="button" role="menuitem" className="menu-item" onClick={() => (setMenuFor(null), setUsageOf(a))}>
                          <LinkIcon /> {t('Show usage')}
                        </button>
                        <button type="button" role="menuitem" className="menu-item danger" onClick={() => (setMenuFor(null), setDeleting(a))}>
                          <Trash /> {t('Delete')}
                        </button>
                      </MenuPopover>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {hasNextPage && (
              <button type="button" className="btn load-more" disabled={isFetchingNextPage} onClick={loadMore}>
                {isFetchingNextPage ? t('Loading images…') : t('Load more')}
              </button>
            )}
          </div>
        </DialogBox>
        {usageOf && <UsageDialog asset={usageOf} path={path} openRef={openRef} onClose={() => setUsageOf(null)} onOpen={onClose} />}
        {deleting && <AssetDeleteDialog kind="image" asset={deleting} path={path} openRef={openRef} onClose={() => setDeleting(null)} onOpen={onClose} onDeleted={() => dropMediaTyped(qc, deleting.id)} />}
      </div>
    </PaneOverlay>
  )
}

/** Sanity's "Documents using file": every document whose image field uses the asset. */
function UsageDialog({asset, path, openRef, onClose, onOpen}: {asset: Asset; path: string; openRef: OpenRef; onClose: () => void; onOpen: () => void}) {
  const t = useT()
  const {data: uses, isPending, isError} = useQuery({queryKey: ['media-usage', asset.id], queryFn: () => fetchUsage(asset.id)})
  // One read per using document was an N+1 (task-3cd385d88d90944e): read in batches.
  const primedUse = usePrimed((uses ?? []).map((u) => ({types: [u._type], id: u._id})))
  return (
    <div className="dialog-backdrop nested" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <DialogBox className="dialog usage-dialog" aria-modal="true" aria-label={t('Documents using file')} onClose={onClose}>
        <header>
          <h2>{t('Documents using file')}</h2>
          <button type="button" className="icon-btn" aria-label={t('Close dialog')} onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        <div className="dialog-body">
          {isPending && <p className="muted">{t('Looking…')}</p>}
          {isError && <p role="alert">{t('Could not load the documents')}</p>}
          {uses?.length === 0 && (
            <h3 className="usage-none">
              {t('No documents are using file')} <code>{asset.name}</code>
            </h3>
          )}
          {!!uses?.length && (
            <>
              <h3 className="usage-count">
                {uses.length === 1 ? t('One document is using file') : t('{n} documents are using file', {n: uses.length})} <code>{asset.name}</code>
              </h3>
              {/* Each one as its list row (thumbnail, title, subtitle), like Sanity's. */}
              <ul className="usage-list">
                {uses.map((u) => (
                  <li key={u._id} onClick={onOpen}>
                    <RefPreview type={u._type} id={u._id} href={openRef(u._type, u._id, path).href} selected={false} primed={primedUse(u._id)} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </DialogBox>
    </div>
  )
}

const PREVIEWS = [
  {name: '3:4', ratio: 3 / 4},
  {name: 'Square', ratio: 1},
  {name: '16:9', ratio: 16 / 9},
  {name: 'Panorama', ratio: 4},
]

function HotspotDialog({title, url, hotspot, crop, onChange, onClose}: {title: string; url: string; hotspot: Hotspot; crop: Crop; onChange: (h: Hotspot, c: Crop, moved: 'crop' | 'hotspot') => void; onClose: () => void}) {
  const t = useT()
  // Local while dragging; written on release (and on every key press).
  const [h, setH] = useState(hotspot)
  const [c, setC] = useState(crop)
  // The image's pixel size: for the tool's shape, the size label and the previews.
  const [natural, setNatural] = useState<{width: number; height: number} | null>(null)
  useEffect(() => {
    const img = new Image()
    img.onload = () => setNatural({width: img.naturalWidth, height: img.naturalHeight})
    img.src = url
  }, [url])
  const latest = useRef({h, c, url, hotspot})
  latest.current = {h, c, url, hotspot}
  const commit = (nh: Hotspot, nc: Crop, moved: 'crop' | 'hotspot') => (setH(nh), setC(nc), onChange(nh, nc, moved))

  const W = 560
  const maskId = useId()
  const H = natural ? (W * natural.height) / natural.width : 350
  const svg = useRef<SVGSVGElement>(null)
  const cropRef = useRef<SVGRectElement>(null)
  // What a pointer is dragging: the crop's size badge shows while it is the crop (Sanity's).
  const [dragging, setDragging] = useState<'crop' | 'hotspot' | null>(null)
  const [source, setSource] = useState(url)
  if (source !== url) {
    setSource(url)
    const frame = dragging === 'crop' ? c : crop
    setC(frame)
    setH(fitHotspot(dragging === 'hotspot' ? h : hotspot, frame))
  }
  // SVG units per screen pixel: the handles (24 px to grab, as Sanity's), their grab circles
  // (44 px, phone width only, in CSS) and the size badge keep their screen size however small
  // the tool is drawn (at 390 they were 11 px).
  // (A callback ref: the dialog mounts through a portal, after this component's effects.)
  const [unit, setUnit] = useState(1)
  const sized = useRef<ResizeObserver | null>(null)
  const svgRef = useCallback((el: SVGSVGElement | null) => {
    svg.current = el
    sized.current?.disconnect()
    sized.current = el && new ResizeObserver(() => el.getBoundingClientRect().width && setUnit(W / el.getBoundingClientRect().width))
    if (el) sized.current!.observe(el)
  }, [])
  const at = (e: PointerEvent) => {
    const r = svg.current!.getBoundingClientRect()
    return {x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height}
  }
  const drag = (apply: (p: {x: number; y: number}, start: {x: number; y: number}, from: {h: Hotspot; c: Crop}) => {h: Hotspot; c: Crop}, what: 'crop' | 'hotspot') => (e: ReactPointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    setDragging(what)
    const start = at(e.nativeEvent)
    const from = latest.current
    const move = (ev: PointerEvent) => {
      const next = apply(at(ev), start, from)
      // Keep the drag origin, but take the untouched part from the replacement.
      if (from.url !== latest.current.url && what === 'hotspot') next.c = latest.current.c
      if (from.url !== latest.current.url && what === 'crop') next.h = latest.current.hotspot
      next.h = fitHotspot(next.h, next.c)
      setH(next.h)
      setC(next.c)
    }
    const up = () => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      setDragging(null)
      onChange(latest.current.h, latest.current.c, what)
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
  }
  const keys = (target: 'hotspot' | 'crop') => (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.025 : 0.005
    const d = {ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step]}[e.key]
    if (!d) return
    e.preventDefault()
    if (target === 'hotspot') commit(fitHotspot(moveHotspot(h, d[0]!, d[1]!), c), c, target)
    else {
      const nc = moveCrop(c, d[0]!, d[1]!)
      commit(fitHotspot(h, nc), nc, target)
    }
  }

  const cx = h.x * W
  const cy = h.y * H
  const rx = (h.width * W) / 2
  const ry = (h.height * H) / 2
  const crect = {x: c.left * W, y: c.top * H, w: (1 - c.left - c.right) * W, h: (1 - c.top - c.bottom) * H}
  const handles: [CropSide, number, number][] = [
    ['top', crect.x + crect.w / 2, crect.y],
    ['bottom', crect.x + crect.w / 2, crect.y + crect.h],
    ['left', crect.x, crect.y + crect.h / 2],
    ['right', crect.x + crect.w, crect.y + crect.h / 2],
    ['topLeft', crect.x, crect.y],
    ['topRight', crect.x + crect.w, crect.y],
    ['bottomLeft', crect.x, crect.y + crect.h],
    ['bottomRight', crect.x + crect.w, crect.y + crect.h],
  ]

  return (
    <PaneOverlay>
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <DialogBox className="dialog hotspot-dialog" aria-modal="true" aria-labelledby="hotspot-title" onClose={onClose}>
        <header>
          <h2 id="hotspot-title">{t('Edit hotspot and crop')}</h2>
          <button type="button" className="icon-btn" aria-label={t('Close dialog')} onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        <div className="dialog-body">
          <p className="label">{t('Hotspot & Crop')}</p>
          <p className="muted">{t('Adjust the rectangle to crop image. Adjust the circle to specify the area that should always be visible.')}</p>
          <div className="hotspot-tool" data-dragging={dragging ?? undefined} aria-label={t('{title}: hotspot and crop', {title})}>
            <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{touchAction: 'none'}}>
              <image href={url} width={W} height={H} opacity={0.25} />
              <svg x={crect.x} y={crect.y} width={crect.w} height={crect.h} viewBox={`${crect.x} ${crect.y} ${crect.w} ${crect.h}`} overflow="hidden">
                <image href={url} width={W} height={H} />
              </svg>
              {/* The crop dims, except inside the hotspot (as Sanity's tool). */}
              <mask id={`${maskId}-m`}>
                <rect width={W} height={H} fill="#fff" />
                <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="#000" />
              </mask>
              <rect x={crect.x} y={crect.y} width={crect.w} height={crect.h} fill="rgba(0,0,0,.5)" mask={`url(#${maskId}-m)`} pointerEvents="none" />
              {/* Sanity's guidelines: through the hotspot's centre and along its edges, across the image. */}
              <g className="hotspot-guides">
                {[cx - rx, cx, cx + rx].map((x, i) => <line key={`v${i}`} x1={x} y1={0} x2={x} y2={H} />)}
                {[cy - ry, cy, cy + ry].map((y, i) => <line key={`h${i}`} x1={0} y1={y} x2={W} y2={y} />)}
              </g>
              {/* Dragging inside the crop moves it; the crop's focusable outline is drawn after the
                  hotspot, so Tab reaches the hotspot first (Sanity's order). */}
              <rect
                className="crop-area"
                x={crect.x}
                y={crect.y}
                width={crect.w}
                height={crect.h}
                onPointerDown={(e) => (cropRef.current?.focus(), drag((p, s, from) => ({h: from.h, c: moveCrop(from.c, p.x - s.x, p.y - s.y)}), 'crop')(e))}
              />
              <ellipse
                className="hotspot"
                data-handle="hotspot"
                tabIndex={0}
                role="slider"
                aria-label={t('Hotspot: arrow keys move it')}
                aria-valuetext={t('centre {x} across, {y} down; {width} wide, {height} high', {x: pct(h.x), y: pct(h.y), width: pct(h.width), height: pct(h.height)})}
                cx={cx}
                cy={cy}
                rx={rx}
                ry={ry}
                onKeyDown={keys('hotspot')}
                onPointerDown={drag((p, s, from) => ({h: moveHotspot(from.h, p.x - s.x, p.y - s.y), c: from.c}), 'hotspot')}
              />
              {(() => {
                const resize = drag((p, s, from) => ({h: resizeHotspot(from.h, p.x - s.x, p.y - s.y), c: from.c}), 'hotspot')
                const [hx, hy] = [cx + rx * Math.SQRT1_2, cy + ry * Math.SQRT1_2]
                return (
                  <>
                    <circle className="handle-grab" cx={hx} cy={hy} r={22 * unit} onPointerDown={resize} />
                    <circle className="hotspot-handle" cx={hx} cy={hy} r={8 * unit} pointerEvents="none" />
                    <circle className="handle-hit" data-handle="hotspotHandle" cx={hx} cy={hy} r={12 * unit} onPointerDown={resize} />
                  </>
                )
              })()}
              <rect
                ref={cropRef}
                className="crop-rect"
                data-handle="crop"
                tabIndex={0}
                role="slider"
                aria-label={t('Crop: arrow keys move it')}
                aria-valuetext={t('left {left}, top {top}, right {right}, bottom {bottom}', {left: pct(c.left), top: pct(c.top), right: pct(c.right), bottom: pct(c.bottom)})}
                x={crect.x}
                y={crect.y}
                width={crect.w}
                height={crect.h}
                onKeyDown={keys('crop')}
              />
              {/* Sanity's crop handles: an L at each corner, a bar at each edge; 24 px to grab. */}
              {handles.map(([side, x, y]) => {
                const pull = drag((p, _s, from) => ({h: from.h, c: dragCrop(from.c, side, p.x, p.y)}), 'crop')
                const corner = CORNER_TURN[side as keyof typeof CORNER_TURN]
                const bar = side === 'top' || side === 'bottom' ? {w: 16 * unit, h: 8 * unit} : {w: 8 * unit, h: 16 * unit}
                return (
                  <g key={side}>
                    <circle className="handle-grab" cx={x} cy={y} r={22 * unit} onPointerDown={pull} />
                    {corner !== undefined ? (
                      <path className="crop-handle" d={CORNER_PATH} transform={`translate(${x} ${y}) rotate(${corner}) scale(${unit})`} pointerEvents="none" />
                    ) : (
                      <rect className="crop-handle" x={x - bar.w / 2} y={y - bar.h / 2} width={bar.w} height={bar.h} pointerEvents="none" />
                    )}
                    <rect className="handle-hit" data-handle={`crop-${side}`} x={x - 12 * unit} y={y - 12 * unit} width={24 * unit} height={24 * unit} onPointerDown={pull} />
                  </g>
                )
              })}
              {/* Sanity's size badge: under the crop, while the crop is hovered, focused or dragged. */}
              {natural && (() => {
                const text = `${Math.round((1 - c.left - c.right) * natural.width)} × ${Math.round((1 - c.top - c.bottom) * natural.height)}`
                // Sanity's measure: 0.6 em a character at 13 px, 6 px either side; 19 px high.
                const bw = (text.length * 7.8 + 12) * unit
                return (
                  <g className="crop-size" pointerEvents="none">
                    <title>{t('Cropped image size: {size} pixels', {size: text})}</title>
                    <rect x={crect.x + crect.w / 2 - bw / 2} y={crect.y + crect.h + 8 * unit} width={bw} height={19 * unit} rx={3 * unit} />
                    <text x={crect.x + crect.w / 2} y={crect.y + crect.h + 17.5 * unit} style={{fontSize: 10 * unit}} textAnchor="middle" dominantBaseline="central">{text}</text>
                  </g>
                )
              })()}
            </svg>
          </div>
          {natural && (
            <div className="crop-previews">
              {PREVIEWS.map((p) => {
                // The whole hotspot stays in view: letterboxed on the checkerboard where the ratio cannot hold it.
                const {box, image} = hotspotPreview(c, h, natural, p.ratio)
                return (
                  <figure key={p.name}>
                    <figcaption>{t(p.name)}</figcaption>
                    <div className="crop-preview" style={{aspectRatio: String(p.ratio)}}>
                      <div className="crop-preview-box" style={boxStyle(box)}>
                        <img src={url} alt="" style={boxStyle(image)} />
                      </div>
                    </div>
                  </figure>
                )
              })}
            </div>
          )}
        </div>
      </DialogBox>
    </div>
    </PaneOverlay>
  )
}

const pct = (v: number) => `${Math.round(v * 100)}%`
const boxStyle = (b: {left: number; top: number; width: number; height: number}) => ({left: `${b.left * 100}%`, top: `${b.top * 100}%`, width: `${b.width * 100}%`, height: `${b.height * 100}%`})
// Sanity's crop corner handle (8 px thick, 16 long), turned for each corner.
const CORNER_PATH = 'M -4 12 L -4 -4 L 12 -4 L 12 4 L 4 4 L 4 12 Z'
const CORNER_TURN = {topLeft: 0, topRight: 90, bottomRight: 180, bottomLeft: 270} as const

