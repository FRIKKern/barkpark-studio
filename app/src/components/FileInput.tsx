import {useCallback, useContext, useRef, Fragment, useEffect, useState, type ClipboardEvent, type DragEvent, type MouseEvent} from 'react'
import {useInfiniteQuery, useQuery} from '@tanstack/react-query'
import {DialogBox, MenuPopover, PaneOverlay} from './FocusScopes'
import {FormDisabledContext, type OpenRef} from './Fields'
import {toast} from './Toasts'
import {PaneLink} from './PaneLink'
import {BinaryDocumentIcon, Close as CloseIcon, Copy, DocumentIcon, Download, InfoOutline, Ellipsis, ErrorOutline, LaunchIcon, LinkIcon, Reset, Search as SearchIcon, Trash, Undo, Upload} from './icons'
import {AssetDeleteDialog, fetchUsage} from './AssetDelete'
import type {Field} from '../lib/data'
import {assetUrl} from '../lib/image'
import {useLocale, useT} from '../lib/i18n'
import {accepts, ago, fileMenu, formatBytes, humanBytes, mayAccept, mimeTitle, type FileAsset} from '../lib/files'
import {uploadFile, uploadReason, UploadError} from '../lib/upload'
import type {ImageMeta} from '../lib/image-meta'
import {UploadProgress} from './UploadProgress'
import {FileBox, carriesFiles} from './FileBox'
import {useLateChange} from './late-change'
import {useFileInfo} from '../lib/file-info'
import {actControl, boxOf, markLive, takeHeld, type Act} from '../lib/held-act'

// J54, after Sanity's file input: an empty box ("Drag or paste file here",
// Upload, Select); a file shows its name and size with an options menu (Upload,
// Select, Open in new tab, Download, Copy URL, Clear field; lib/files.ts fileMenu). `options.accept` limits what the
// file chooser, a drop, a paste and Select offer. A failed upload says so and
// offers Retry (as the image input). The value is Sanity's and Barkpark's canonical one
// (barkpark#22289): {_type: 'file', asset: {_type: 'reference', _ref: 'asset-<id>'}}.

type Props = {id: string; field: Field; value: unknown; onChange: (v: unknown) => void; readOnly?: boolean; openRef: OpenRef}
type FileValue = {_type?: string; asset?: {_type?: string; _ref?: string}}

const filesOf = (list: FileList | DataTransferItemList | undefined | null): File[] =>
  Array.from((list ?? []) as ArrayLike<File | DataTransferItem>).flatMap((item) => {
    const f = item instanceof File ? item : item.kind === 'file' ? item.getAsFile() : null
    return f ? [f] : []
  })

export {useFileInfo} from '../lib/file-info'

const MENU_ICON = {upload: <Upload />, select: <SearchIcon />, open: <LaunchIcon />, download: <Download />, copy: <Copy />, clear: <Reset />}

export function FileInput({id, field, value, onChange, readOnly, openRef}: Props) {
  const locale = useLocale()
  const file = (value && typeof value === 'object' ? value : {}) as FileValue
  const ref = file.asset?._ref
  const accept = (field.options as {accept?: string} | undefined)?.accept
  const info = useFileInfo(ref)
  const t = useT()
  const formDisabled = useContext(FormDisabledContext)
  const [uploading, setUploading] = useState<{name: string; progress: number; stop: AbortController} | null>(null)
  const [failed, setFailed] = useState<File | null>(null)
  const [over, setOver] = useState<'ok' | 'rejected' | null>(null)
  const [menu, setMenu] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  const [chooser, setChooser] = useState<HTMLInputElement | null>(null)
  const own = useRef<HTMLInputElement | null>(null)
  const chooserRef = useCallback((el: HTMLInputElement | null) => ((own.current = el), setChooser(el)), [])
  const title = field.title ?? field.name
  const write = useLateChange(id, value, onChange)
  // The file's own fields (description) stay as they are when the new one is up.
  const use = (next: string) => write((now) => ({...(now && typeof now === 'object' ? now : {}), _type: 'file', asset: {_type: 'reference', _ref: next}}))

  // Progress as it goes; Cancel aborts it and the field keeps its value.
  const upload = async (f: File) => {
    const stop = new AbortController()
    setUploading({name: f.name, progress: 0, stop})
    setFailed(null)
    try {
      use(await uploadFile(f, (progress) => setUploading((u) => u && u.stop === stop ? {...u, progress} : u), stop.signal))
    } catch (err) {
      if ((err as Error).name === 'AbortError') return
      if (!(err instanceof UploadError && err.tooLarge)) setFailed(f)
      toast({tone: 'critical', title: t('Upload failed'), description: uploadReason(err, t)})
    } finally {
      setUploading((u) => (u?.stop === stop ? null : u))
    }
  }
  const take = (list: File[]) => {
    const ok = list.find((f) => accepts(accept, f))
    if (ok) void upload(ok)
    else if (list.length) toast({tone: 'critical', title: t("Can't upload this file here")})
    return !!ok
  }
  // Not in a form shown to read (the published side): its disabled fieldset stops the buttons, not a drop or a paste.
  const target = readOnly || formDisabled
    ? {}
    : {
        onDragEnter: (e: DragEvent<HTMLElement>) =>
          carriesFiles(e) && (e.preventDefault(), setOver([...e.dataTransfer.items].some((i) => i.kind === 'file' && mayAccept(accept, i.type)) ? 'ok' : 'rejected')),
        onDragOver: (e: DragEvent<HTMLElement>) => carriesFiles(e) && e.preventDefault(),
        onDragLeave: (e: DragEvent<HTMLElement>) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(null),
        onDrop: (e: DragEvent<HTMLElement>) => (e.preventDefault(), setOver(null), take(filesOf(e.dataTransfer.files))),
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
          <Upload /> {t('Drop to upload file')}
        </>
      )}
    </div>
  )
  const pick = () => chooser?.click()
  const url = ref ? assetUrl(ref) : undefined
  const name = info.data?.name
  const copyUrl = () => void navigator.clipboard.writeText(new URL(url!, location.href).href).then(() => toast({title: t('The URL is copied to the clipboard')}))

  const act = (a: Act) => (a === 'upload' ? pick() : a === 'select' ? setBrowsing(true) : a === 'menu' ? setMenu((m) => !m) : undefined)
  // task-05dc: as this replaces the box drawn before the chunk, the focus goes to the same button,
  // and a press held on it is done if the person was still on it (lib/held-act.ts).
  useEffect(() => {
    const container = boxOf(own.current)
    markLive(own.current?.closest('.file-input'))
    const {act, focus} = container ? takeHeld(container) : {}
    if (focus && container) actControl(container, focus)?.focus()
    if (act === 'upload') own.current?.click()
    else if (act === 'select') setBrowsing(true)
    else if (act === 'menu') setMenu(true)
  }, [id])

  return (
    <FileBox
      id={id}
      field={field}
      value={value}
      readOnly={readOnly}
      live={{
        target,
        overlay,
        chooser: <input ref={chooserRef} type="file" accept={accept} hidden onChange={(e) => (take(filesOf(e.target.files)), (e.target.value = ''))} />,
        uploading: uploading && <UploadProgress name={uploading.name} progress={uploading.progress} onCancel={() => uploading.stop.abort()} />,
        failed: !!failed,
        onRetry: () => failed && void upload(failed),
        act,
        menu,
        onMenuBlur: () => setMenu(false),
        menuItems: (
          <MenuPopover className="popover menu image-menu file-menu" onClose={() => setMenu(false)} aria-labelledby={`${id}-menuButton`}>
            {fileMenu(!!readOnly, !!url).map((item, i) => {
              if (item.act === 'rule') return <hr key={i} />
              const label = (
                <>
                  {MENU_ICON[item.act]} {t(item.label)}
                </>
              )
              // Open shows the file in a tab of its own (the media proxy is safe to open as a page); Download saves it.
              if (item.act === 'open')
                return (
                  <a key={item.act} role="menuitem" className="menu-item" href={url} target="_blank" rel="noopener noreferrer" onClick={() => setMenu(false)}>
                    {label}
                  </a>
                )
              if (item.act === 'download')
                return (
                  <a key={item.act} role="menuitem" className="menu-item" href={url} download={name ?? true} onClick={() => setMenu(false)}>
                    {label}
                  </a>
                )
              const run = {upload: pick, select: () => setBrowsing(true), copy: copyUrl, clear: () => onChange(undefined)}[item.act]
              return (
                <button key={item.act} type="button" role="menuitem" className={item.danger ? 'menu-item danger' : 'menu-item'} disabled={item.disabled} onClick={() => (setMenu(false), run())}>
                  {label}
                </button>
              )
            })}
          </MenuPopover>
        ),
      }}
    >
      {browsing && <FilePicker title={title} path={id} accept={accept} current={ref} openRef={openRef} onPick={(next) => (setBrowsing(false), use(next))} onClose={() => setBrowsing(false)} />}
    </FileBox>
  )
}

/** Sanity's "Select file for <field>": the accepted files as a table; each row's "…" shows where it is used. */
function FilePicker({title, path, accept, current, openRef, onPick, onClose}: {title: string; path: string; accept?: string; current?: string; openRef: OpenRef; onPick: (ref: string) => void; onClose: () => void}) {
  // A page at a time with "Load more", fresh on each open: as the image picker (#389).
  const {data, isPending, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage} = useInfiniteQuery({
    queryKey: ['media-files', accept ?? ''],
    gcTime: 0,
    initialPageParam: 0,
    queryFn: ({pageParam}) =>
      fetch(`/api/media/files?offset=${pageParam}${accept ? `&accept=${encodeURIComponent(accept)}` : ''}`).then((r) =>
        r.ok ? (r.json() as Promise<{files: FileAsset[]; nextOffset: number | null}>) : Promise.reject(new Error(`files → ${r.status}`)),
      ),
    getNextPageParam: (last) => last.nextOffset ?? undefined,
  })
  const files = data?.pages.flatMap((p) => p.files)
  const t = useT()
  const locale = useLocale()
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [usageOf, setUsageOf] = useState<FileAsset | null>(null)
  const [deleting, setDeleting] = useState<FileAsset | null>(null)
  // A file can take Retry's place between the two presses of a double-click.
  const retryPress = useRef<{x: number; y: number; at: number} | null>(null)
  const retry = (e: MouseEvent) => {
    if (e.detail > 0) retryPress.current = {x: e.clientX, y: e.clientY, at: e.timeStamp}
    void refetch()
  }
  const guardDoubleClick = (e: MouseEvent) => {
    const press = retryPress.current
    retryPress.current = null
    if (!press || !(e.target as Element).closest('.file-pick')) return
    // Allow a little pointer movement. Touch can count both taps as 1, keyboard clicks are 0.
    const second = e.detail === 2 || (e.detail === 1 && e.timeStamp - press.at < 500)
    if (second && Math.hypot(e.clientX - press.x, e.clientY - press.y) <= 6) e.stopPropagation()
  }
  return (
    <PaneOverlay>
      <div className="dialog-backdrop" onClickCapture={guardDoubleClick} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <DialogBox className="dialog asset-dialog file-dialog" aria-modal="true" aria-labelledby={`${path}-files-title`} onClose={onClose}>
          <header>
            <h2 id={`${path}-files-title`}>{t('Select file for "{title}"', {title})}</h2>
            <button type="button" className="icon-btn" aria-label={t('Close dialog')} onClick={onClose}>
              <CloseIcon />
            </button>
          </header>
          <div className="dialog-body">
            {accept && (
              <p className="accept-note">
                <InfoOutline />
                <span>
                  {t('Only showing assets of accepted types:')} <strong>{accept}</strong>
                </span>
              </p>
            )}
            {isPending && <p className="muted">{t('Loading files…')}</p>}
            {error && (
              <div className="list-search-error" role="alert">
                <p>{t('Could not load the files: {message}', {message: (error as Error).message})}</p>
                <button type="button" className="btn" onClick={retry}>{t('Retry')}</button>
              </div>
            )}
            {files && (
              <table className="file-table">
                <thead>
                  <tr>
                    <th>{t('Filename')}</th>
                    <th>{t('Size')}</th>
                    <th>{t('Type')}</th>
                    <th>{t('Date added')}</th>
                    <th aria-label={t('Actions')} />
                  </tr>
                </thead>
                <tbody>
                  {files.map((f) => (
                    <Fragment key={f.id}>
                      <tr>
                        <td>
                          {/* A long name ellipsizes in its column; the whole name is the tooltip (Sanity's). */}
                          <button type="button" className="file-pick" title={f.name} onClick={() => onPick(`asset-${f.id}`)}>
                            <DocumentIcon /> <span className="file-pick-name">{f.name}</span>
                          </button>
                        </td>
                        <td>{humanBytes(f.size, locale)}</td>
                        <td>{t(mimeTitle(f.mimeType))}</td>
                        <td>{f.createdAt && ago(f.createdAt, Date.now(), locale)}</td>
                        <td>
                          <div className="menu-wrap" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setMenuFor(null)}>
                            <button id={`file-${f.id}-menuButton`} type="button" className="icon-btn" aria-label={t('{name}: more', {name: f.name})} aria-haspopup="menu" aria-expanded={menuFor === f.id} onClick={() => setMenuFor(menuFor === f.id ? null : f.id)}>
                              <Ellipsis />
                            </button>
                            {menuFor === f.id && (
                              <MenuPopover className="popover menu image-menu" onClose={() => setMenuFor(null)} aria-labelledby={`file-${f.id}-menuButton`}>
                                <button type="button" role="menuitem" className="menu-item" onClick={() => (setMenuFor(null), setUsageOf(f))}>
                                  <LinkIcon /> {t('Show usage')}
                                </button>
                                {/* Sanity's: the file the field holds can't be deleted from here. */}
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="menu-item danger"
                                  aria-disabled={current === `asset-${f.id}` || undefined}
                                  title={current === `asset-${f.id}` ? t('Cannot delete currently selected file') : t('Delete file')}
                                  onClick={() => current !== `asset-${f.id}` && (setMenuFor(null), setDeleting(f))}
                                >
                                  <Trash /> {t('Delete')}
                                </button>
                              </MenuPopover>
                            )}
                          </div>
                        </td>
                      </tr>
                    </Fragment>
                  ))}
                </tbody>
              </table>
            )}
            {hasNextPage && (
              <button type="button" className="btn load-more" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>
                {isFetchingNextPage ? t('Loading files…') : t('Load more')}
              </button>
            )}
          </div>
        </DialogBox>
        {usageOf && <FileUsage file={usageOf} path={path} openRef={openRef} onClose={() => setUsageOf(null)} onOpen={onClose} />}
        {deleting && <AssetDeleteDialog kind="file" asset={deleting} path={path} openRef={openRef} onClose={() => setDeleting(null)} onOpen={onClose} />}
      </div>
    </PaneOverlay>
  )
}

function FileUsage({file, path, openRef, onClose, onOpen}: {file: FileAsset; path: string; openRef: OpenRef; onClose: () => void; onOpen: () => void}) {
  const t = useT()
  const {data: uses, isPending, isError} = useQuery({queryKey: ['media-usage', file.id], queryFn: () => fetchUsage(file.id)})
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
              {t('No documents are using file')} <code>{file.name}</code>
            </h3>
          )}
          {!!uses?.length && (
            <ul className="usage-list">
              {uses.map((u) => (
                <li key={u._id} onClick={onOpen}>
                  <PaneLink href={openRef(u._type, u._id, path).href}>
                    <DocumentIcon /> {u.title || t('Untitled')} <span className="muted">{u._type}</span>
                  </PaneLink>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogBox>
    </div>
  )
}
