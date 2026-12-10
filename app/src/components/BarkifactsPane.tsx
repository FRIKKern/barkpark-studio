import {useInfiniteQuery, useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode} from 'react'
import {barkifacts, useBarkifactsEnabled} from '../lib/barkifacts-api'
import {BarkifactConflictError, BarkifactError, type Barkifact, type BarkifactSnapshot, type BarkifactVersion} from '../lib/barkifacts'
import {barkifactHtmlTitle, barkifactSrcDoc} from '../lib/barkifact-preview'
import {codeDiffRows} from '../lib/code-diff'
import {dateTitle, useLocale, useT, useWorkspaceZone} from '../lib/i18n'
import {BARKIFACT_THEMES, setBarkifactTheme, useBarkifactTheme, type BarkifactTheme} from '../lib/theme'

const LIST = ['barkifacts', 'list']
const detailKey = (id: string) => ['barkifacts', id, 'detail']
const versionsKey = (id: string) => ['barkifacts', id, 'versions']

function Preview({entry, title}: {entry: string; title?: string}) {
  const t = useT()
  const srcDoc = useMemo(() => barkifactSrcDoc(entry), [entry])
  return (
    <div className="barkifacts-knit barkifacts-preview">
      <iframe sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={srcDoc}
        title={title ? t('Preview of {title}', {title}) : t('HTML preview')} />
    </div>
  )
}

export function BarkifactsGate({children}: {children: ReactNode}) {
  return useBarkifactsEnabled() ? children : null
}

function ThemePicker() {
  const t = useT()
  const theme = useBarkifactTheme()
  const labels: Record<BarkifactTheme, string> = {
    neutral: t('Neutral'), moss: t('Moss'), ember: t('Ember'), tide: t('Tide'), charple: t('Charple'),
  }
  return (
    <label className="barkifacts-theme">
      {t('Barkifact theme')}
      <span className="barkifacts-knit">
        <select value={theme} onChange={(event) => setBarkifactTheme(event.currentTarget.value as BarkifactTheme)}>
          {BARKIFACT_THEMES.map((name) => <option key={name} value={name}>{labels[name]}</option>)}
        </select>
      </span>
    </label>
  )
}

export function BarkifactsPane() {
  const t = useT()
  const qc = useQueryClient()
  const [id, setId] = useState<string>()
  const [creating, setCreating] = useState(false)
  const list = useInfiniteQuery({
    queryKey: LIST,
    queryFn: ({pageParam}) => barkifacts.list({limit: 25, cursor: pageParam}),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  })
  // The API supplies the order. Deduplicate an item if it moved while paging.
  const rows = useMemo(() => {
    const seen = new Set<string>()
    return list.data?.pages.flatMap((page) => page.barkifacts).filter((row) => !seen.has(row.id) && seen.add(row.id)) ?? []
  }, [list.data])
  const open = (next: string) => {
    setCreating(false)
    setId(next)
  }
  return (
    <main className="barkifacts">
      <header className="barkifacts-header">
        <h1>{t('Barkifacts')}</h1>
        <div className="barkifacts-actions">
          <ThemePicker />
          {!creating && <button type="button" onClick={() => setCreating(true)}>{t('New Barkifact')}</button>}
        </div>
      </header>
      <div className="barkifacts-layout">
        <section className="barkifacts-list" aria-label={t('Published Barkifacts')} aria-busy={list.isPending || list.isFetchingNextPage}>
          {list.isPending && <p role="status">{t('Loading Barkifacts…')}</p>}
          {list.isLoadingError && <Retry retry={list.refetch}>{t('Could not load Barkifacts.')}</Retry>}
          {list.isSuccess && rows.length === 0 && <p>{t('No Barkifacts yet.')}</p>}
          {rows.length > 0 && (
            <ul>
              {rows.map((row) => (
                <li key={row.id}>
                  <button type="button" aria-current={!creating && id === row.id ? 'true' : undefined} onClick={() => open(row.id)}>
                    <strong>{row.title}</strong>
                    {row.description && <span>{row.description}</span>}
                    <span className="barkifacts-meta">
                      <span>{t('Revision {rev}', {rev: row.rev})}</span>
                      <Stamp iso={row.updatedAt} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {list.isFetchNextPageError && <p role="alert">{t('Could not load more Barkifacts.')}</p>}
          {list.hasNextPage && (
            <button type="button" disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
              {list.isFetchingNextPage ? t('Loading more…') : t('Load more')}
            </button>
          )}
        </section>
        <div className="barkifacts-workspace">
          {creating ? (
            <PasteHtml
              onCancel={() => setCreating(false)}
              onPublished={(next) => {
                open(next)
                void qc.invalidateQueries({queryKey: LIST})
              }}
            />
          ) : id ? <BarkifactDetail key={id} id={id} /> : <p>{t('Choose a Barkifact to preview.')}</p>}
        </div>
      </div>
    </main>
  )
}

function Stamp({iso}: {iso: string}) {
  const locale = useLocale()
  const zone = useWorkspaceZone() ?? 'UTC'
  return <time dateTime={iso}>{dateTitle(iso, locale, zone)}</time>
}

function Retry({children, retry}: {children: ReactNode; retry: () => unknown}) {
  const t = useT()
  return (
    <div className="barkifacts-message">
      <p role="alert">{children}</p>
      <button type="button" onClick={() => void retry()}>{t('Retry')}</button>
    </div>
  )
}

function PasteHtml({onCancel, onPublished}: {onCancel: () => void; onPublished: (id: string) => void}) {
  const t = useT()
  const titleInput = useRef<HTMLInputElement>(null)
  useEffect(() => titleInput.current?.focus(), [])
  const publish = useMutation({mutationFn: (input: Parameters<typeof barkifacts.publish>[0]) => barkifacts.publish(input), onSuccess: (receipt) => onPublished(receipt.id)})
  const [empty, setEmpty] = useState(false)
  const [draft, setDraft] = useState('')
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (publish.isPending) return
    const fields = new FormData(event.currentTarget)
    const description = String(fields.get('description') ?? '').trim()
    const entry = String(fields.get('entry') ?? '')
    const title = String(fields.get('title') ?? '').trim() || barkifactHtmlTitle(entry)
    if (!entry.trim() || !title) {
      setEmpty(true)
      return
    }
    setEmpty(false)
    publish.mutate({entry, title, ...(description && {description})})
  }
  return (
    <form className="barkifacts-form" onSubmit={submit} aria-busy={publish.isPending}>
      <h2>{t('Paste HTML')}</h2>
      <label>{t('Title (if missing from HTML)')}<span className="barkifacts-knit"><input ref={titleInput} name="title" /></span></label>
      <label>{t('Description (optional)')}<span className="barkifacts-knit"><input name="description" /></span></label>
      <label>{t('HTML')}<span className="barkifacts-knit"><textarea name="entry" rows={14} spellCheck={false} required
        onInput={(event) => setDraft(event.currentTarget.value)} /></span></label>
      {empty && <p role="alert">{t('Paste HTML and add a title above or in <title>.')}</p>}
      {publish.isError && <p role="alert">{publish.error instanceof BarkifactError && publish.error.status === 422
        ? t("Could not publish. Make sure the HTML isn't empty, has a title (above or in <title>), and stays within the size limit.")
        : t('Could not publish this Barkifact.')}</p>}
      <div className="barkifacts-actions">
        <button type="submit" disabled={publish.isPending}>{publish.isPending ? t('Publishing…') : t('Publish')}</button>
        <button type="button" disabled={publish.isPending} onClick={onCancel}>{t('Cancel')}</button>
      </div>
      {draft.trim() && <Preview entry={draft} title={barkifactHtmlTitle(draft)} />}
    </form>
  )
}

function BarkifactDetail({id}: {id: string}) {
  const t = useT()
  const [history, setHistory] = useState(false)
  const historyButton = useRef<HTMLButtonElement>(null)
  const detail = useQuery({queryKey: detailKey(id), queryFn: () => barkifacts.get(id)})
  if (detail.isPending) return <p role="status">{t('Loading Barkifact…')}</p>
  if (!detail.data) return <Retry retry={detail.refetch}>{t('Could not load this Barkifact.')}</Retry>
  const artifact = detail.data
  return (
    <section className="barkifacts-detail" aria-label={artifact.title}>
      <header>
        <div>
          <h2>{artifact.title}</h2>
          {artifact.description && <p>{artifact.description}</p>}
          <p className="barkifacts-meta">{t('Revision {rev}', {rev: artifact.rev})}</p>
        </div>
        <button ref={historyButton} type="button" aria-expanded={history} onClick={() => setHistory((open) => !open)}>{t('Version history')}</button>
      </header>
      {history ? (
        <VersionHistory artifact={artifact} reload={async () => {
          const next = await detail.refetch()
          return next.isSuccess ? next.data : undefined
        }} onRestored={() => {
          setHistory(false)
          historyButton.current?.focus()
        }} />
      ) : <Preview entry={artifact.entry} title={artifact.title} />}
    </section>
  )
}

function VersionHistory({artifact, reload, onRestored}: {artifact: Barkifact; reload: () => Promise<Barkifact | undefined>; onRestored: () => void}) {
  const t = useT()
  const qc = useQueryClient()
  const [selectedRev, setSelectedRev] = useState<string>()
  const [reloading, setReloading] = useState(false)
  const history = useQuery({queryKey: versionsKey(artifact.id), queryFn: () => barkifacts.versions(artifact.id)})
  const older = selectedRev !== artifact.rev ? selectedRev : undefined
  const snapshot = useQuery({
    queryKey: ['barkifacts', artifact.id, 'snapshot', older],
    queryFn: () => barkifacts.snapshot(artifact.id, older!),
    enabled: !!older,
    staleTime: Infinity,
  })
  const saved = snapshot.data
  const restore = useMutation({
    mutationFn: (saved: BarkifactSnapshot) => barkifacts.rollback(artifact, saved),
    onSuccess: (receipt, saved) => {
      qc.setQueryData<Barkifact>(detailKey(artifact.id), {...artifact, ...receipt, entry: saved.entry, files: saved.files})
      void qc.invalidateQueries({queryKey: LIST})
      void qc.invalidateQueries({queryKey: versionsKey(artifact.id)})
      onRestored()
    },
  })
  const conflict = restore.error instanceof BarkifactConflictError ? restore.error.live : undefined
  async function reloadCurrent() {
    if (!conflict) return
    setReloading(true)
    try {
      const [fresh] = await Promise.all([reload(), history.refetch()])
      const cached = qc.getQueryData<Barkifact>(detailKey(artifact.id))
      if (fresh || cached?.rev === conflict.rev) {
        restore.reset()
        void qc.invalidateQueries({queryKey: LIST})
      }
    } finally {
      setReloading(false)
    }
  }
  return (
    <section className="barkifacts-history" aria-label={t('Version history')}>
      {history.isPending && <p role="status">{t('Loading versions…')}</p>}
      {history.isError && <Retry retry={history.refetch}>{t('Could not load versions.')}</Retry>}
      {history.data?.versions.length === 0 && <p>{t('No published versions yet.')}</p>}
      {history.data?.versions.length ? (
        <ul>
          {history.data.versions.map((version) => (
            <VersionRow key={version.rev} version={version} live={version.rev === artifact.rev} selected={version.rev === older}
              disabled={restore.isPending} select={() => setSelectedRev(version.rev)} />
          ))}
        </ul>
      ) : null}
      {older && snapshot.isPending && <p role="status">{t('Loading saved HTML…')}</p>}
      {snapshot.isError && <Retry retry={snapshot.refetch}>{t('Could not load saved HTML.')}</Retry>}
      {saved === null && <p>{t('Saved HTML is not available for this version.')}</p>}
      {saved && (
        <>
          <EntryDiff past={saved.entry} current={artifact.entry} />
          {saved.files.some((file) => typeof file.text !== 'string') ? (
            <p>{t("This version has stored files that Studio can't restore yet.")}</p>
          ) : (
            <button type="button" disabled={restore.isPending || !!conflict || reloading} onClick={() => restore.mutate(saved)}>
              {restore.isPending ? t('Restoring…') : t('Restore this version')}
            </button>
          )}
        </>
      )}
      {conflict ? (
        <div className="barkifacts-message">
          <p role="alert">{t('A newer version was published. Reload before restoring.')}</p>
          <button type="button" disabled={reloading} onClick={() => void reloadCurrent()}>
            {reloading ? t('Reloading…') : t('Reload')}
          </button>
        </div>
      ) : restore.isError && <p role="alert">{t('Could not restore this version.')}</p>}
    </section>
  )
}

function VersionRow({version, live, selected, disabled, select}: {version: BarkifactVersion; live: boolean; selected: boolean; disabled: boolean; select: () => void}) {
  const t = useT()
  return (
    <li>
      <button type="button" onClick={select} disabled={live || disabled} aria-pressed={selected}>
        <strong>{version.title}</strong>
        <span className="barkifacts-meta">
          <span>{t('Revision {rev}', {rev: version.rev})}</span>
          <Stamp iso={version.inserted_at} />
          {live && <span>{t('Current version')}</span>}
        </span>
      </button>
    </li>
  )
}

function EntryDiff({past, current}: {past: string; current: string}) {
  const t = useT()
  const rows = useMemo(() => codeDiffRows(past, current), [past, current])
  return (
    <section className="barkifacts-diff" aria-label={t('HTML changes')}>
      <h3>{t('HTML changes')}</h3>
      {past === current ? <p>{t('The HTML is the same in both versions.')}</p> : (
        <pre tabIndex={0} aria-label={t('Changes from the selected version to the current version')}>
          {rows.map((row, i) => {
            if (row.kind === 'skip') return (
              <span key={i} className="barkifacts-diff-line">
                {row.count === 1 ? t('1 unchanged line') : t('{count} unchanged lines', {count: row.count})}
              </span>
            )
            if (row.kind === 'removed') return <del key={i} className="barkifacts-diff-line"><span className="sr-only">{t('Removed line')}</span>{'− '}{row.text}</del>
            if (row.kind === 'added') return <ins key={i} className="barkifacts-diff-line"><span className="sr-only">{t('Added line')}</span>{'+ '}{row.text}</ins>
            return <span key={i} className="barkifacts-diff-line">{'  '}{row.text}</span>
          })}
        </pre>
      )}
    </section>
  )
}
