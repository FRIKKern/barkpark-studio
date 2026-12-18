import {useEffect, useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {docQuery, ensureDocs, previewTitle, schemaOf, schemasQuery, type Doc, type Schema} from '../lib/data'
import {panesPath} from '../lib/panes'
import {fetchMoreSchedules, pauseSchedule, schedulesQuery, type Schedule} from '../lib/schedules'
import {FAILED_FALLBACK, mergeSchedules, rowActions, scheduleState, type ReleasesTab as Tab} from '../lib/schedule-read'
import {deleteOrphanSchedule, deleteSchedule, editSchedule, publishScheduledNow} from '../lib/schedule-actions'
import {intlTag, t as tt, useLocale, useT} from '../lib/i18n'
import {DocPreview} from './Preview'
import {ReleasesCalendar, ZonePicker} from './ReleasesCalendar'
import {dayKey, localZone, storedZone, zoneShort} from '../lib/timezone'
import {useZone} from '../lib/now'
import {reasonOf} from '../lib/edits'
import {ConfirmDialog} from './ConfirmDialog'
import {PublishReviewDialog} from './PublishReviewDialog'
import {useCanWrite} from '../lib/session'
import {useCurrentUser} from '../lib/person-source'
import {checkedReview} from '../lib/bulk-publish'
import {documentJudge} from '../lib/publish-judge'
import {ScheduleDialog} from './ScheduleDialog'
import '../releases-failed.css'
import {DialogBox, MenuPopover} from './FocusScopes'
import {toast} from './Toasts'
import {ArrowLeft, Calendar, Close, Ellipsis, FilterLines, LockIcon, PublishIcon, ReleaseIllustration, Trash, EditIcon, Sync} from './icons'

// Sanity's Releases tool, its Scheduled drafts view (task-ad9c942d7d48c887): every draft
// scheduled to publish (J40), Active, Paused or Archived, from Barkpark's schedules. Content
// releases themselves are plan-gated on the reference and Barkpark has none (task-501a3f96aaec72ec).

// Ids per preview read: twice as many in the query (each id and its draft), within its limit of 400.
const PRIME_BATCH = 100

const IN: Record<Tab, (status: string) => boolean> = {
  active: (s) => s === 'scheduled',
  paused: (s) => s === 'paused',
  archived: (s) => s !== 'scheduled' && s !== 'paused',
}
// Sanity's words for an empty tab (its releases tool strings).
const NONE: Record<Tab, string> = {active: 'No Scheduled Drafts', paused: 'No paused scheduled drafts', archived: 'No archived releases'}
const TABS: [Tab, string][] = [
  ['active', 'Active'],
  ['paused', 'Paused'],
  ['archived', 'Archived'],
]

export function Releases() {
  const t = useT()
  const {data, error, isPending, refetch} = useQuery(schedulesQuery)
  const [tab, setTab] = useState<Tab>('active')
  // Sanity's "Scheduled for" sorts soonest first; a click turns it. Archived starts latest
  // first, as Barkpark reads it, so Load more's older rows come below, by the button.
  const [soonestBy, setSoonestBy] = useState<Record<Tab, boolean>>({active: true, paused: true, archived: false})
  // The zone times are shown in (stored in UTC, as Barkpark keeps them); this browser's
  // own until it has read the one picked here (task-f8d14f136de4ed6d). UTC while the page
  // hydrates, as the server drew it (lib/now.ts useZone): the calendar opens on the server's
  // month, not the browser's next one (UTC+14 on the 30th, task-a1ff2eb95c5ae160).
  const hydrating = useZone()
  const [zone, setZone] = useState(hydrating)
  useEffect(() => setZone(storedZone()), [])
  // A day picked in the calendar: what is set to publish that day (Active and Paused).
  const [day, setDay] = useState<string | null>(null)
  // Under 900 px Sanity folds the calendar column behind a button: a card over the list's top
  // left, under 600 px a "View calendar" dialog. Closed again once the column is back.
  const [calOpen, setCalOpen] = useState(false)
  useEffect(() => {
    const wide = matchMedia('(min-width: 900px)')
    const close = () => wide.matches && setCalOpen(false)
    wide.addEventListener('change', close)
    return () => wide.removeEventListener('change', close)
  }, [])
  // Archived past the first page (barkpark#23803): Load more reads the next page of the
  // latest-first list; an older Barkpark says no next page, and none is offered.
  const [older, setOlder] = useState<{schedules: Schedule[]; next: number | null; loaded: boolean}>({schedules: [], next: null, loaded: false})
  const [loadingMore, setLoadingMore] = useState(false)
  const more = older.loaded ? older.next : (data?.more ?? null)
  const loadMore = async () => {
    if (more == null) return
    setLoadingMore(true)
    try {
      const page = await fetchMoreSchedules({data: {offset: more}})
      setOlder((o) => ({schedules: mergeSchedules(o.schedules, page.schedules), next: page.next, loaded: true}))
    } catch (e) {
      // The thrown message repeats the title ("Could not read the schedules (500)"): only
      // Barkpark's own reason, when it gave one, goes under it.
      toast({tone: 'critical', title: t('Could not read the schedules'), description: reasonOf(String((e as Error)?.message ?? e)) || undefined})
    } finally {
      setLoadingMore(false)
    }
  }
  const all = older.schedules.length ? mergeSchedules(data?.schedules ?? [], older.schedules) : (data?.schedules ?? [])
  const marked = new Set(all.filter((s) => s.status === 'scheduled' || s.status === 'paused').map((s) => dayKey(new Date(s.publishAt), zone)))
  const soonest = soonestBy[day ? 'active' : tab]
  const setSoonest = (f: (s: boolean) => boolean) => setSoonestBy((m) => ({...m, [day ? 'active' : tab]: f(m[day ? 'active' : tab])}))
  const rows = all.filter((s) => (day ? !IN.archived(s.status) && dayKey(new Date(s.publishAt), zone) === day : IN[tab](s.status))).sort((a, b) => (soonest ? 1 : -1) * a.publishAt.localeCompare(b.publishAt))
  const locale = useLocale()
  // Each row previews its document. Read one by one, 500 Archived rows were 500 reads at
  // once on the studio's token, past Barkpark's budget (300 a minute, 5 a second): 65 s of
  // 429s that every other call, Load more included, waited behind. They are read in
  // batches of PRIME_BATCH per type (ensureDocs), and a row reads alone only after that.
  const qc = useQueryClient()
  const [primed, setPrimed] = useState<ReadonlySet<string>>(() => new Set())
  const rowKey = rows.map((s) => s.documentId).join(',')
  useEffect(() => {
    const byType = new Map<string, string[]>()
    for (const s of rows) if (!primed.has(s.documentId)) byType.set(s.type, [...(byType.get(s.type) ?? []), s.documentId])
    if (!byType.size) return
    let live = true
    const batches = [...byType].flatMap(([type, ids]) => Array.from({length: Math.ceil(ids.length / PRIME_BATCH)}, (_, i) => [type, ids.slice(i * PRIME_BATCH, (i + 1) * PRIME_BATCH)] as const))
    void (async () => {
      for (const [type, ids] of batches) {
        await ensureDocs(qc, [type], ids).catch(() => {})
        if (!live) return
        setPrimed((p) => new Set([...p, ...ids]))
      }
    })()
    return () => void (live = false)
  }, [rowKey]) // the rows, by identity
  return (
    <div className="releases">
    {/* The tool's one h1, for a screen reader (scout-6): Sanity's shows none in sight either. */}
    <h1 className="sr-only">{t('Releases')}</h1>
    {/* Nothing scheduled at all: Sanity's calendar has nothing to pick, so it is greyed out. */}
    <ReleasesCalendar zone={zone} marked={marked} picked={day} onPick={setDay} disabled={!!data && !all.length} />
    {calOpen && (
      <div className="releases-cal-layer" onMouseDown={(e) => e.target === e.currentTarget && setCalOpen(false)}>
        <DialogBox className="dialog cal-dialog" aria-modal="true" aria-labelledby="cal-title" onClose={() => setCalOpen(false)}>
          <header>
            <h2 id="cal-title">{t('View calendar')}</h2>
            <button type="button" className="icon-btn" aria-label={t('Close dialog')} onClick={() => setCalOpen(false)}>
              <Close />
            </button>
          </header>
          <ReleasesCalendar zone={zone} marked={marked} picked={day} onPick={(d) => (setDay(d), setCalOpen(false))} disabled={!!data && !all.length} />
        </DialogBox>
      </div>
    )}
    <main className="releases-main" aria-label={t('Releases')}>
      <header className="releases-bar">
        <button type="button" className="icon-btn releases-cal-toggle" aria-label={t('View calendar')} aria-haspopup="dialog" aria-expanded={calOpen} onClick={() => setCalOpen(true)}>
          <FilterLines />
        </button>
        <span className="releases-view">
          <Calendar /> {t('Scheduled drafts')}
        </span>
        {day ? (
          <span className="releases-day">
            {dayTitle(day, intlTag(locale))}
            <button type="button" className="icon-btn" aria-label={t('Clear')} onClick={() => setDay(null)}>
              <Close />
            </button>
          </span>
        ) : all.length > 0 && (
          <div className="releases-tabs" role="group" aria-label={t('Scheduled drafts')}>
            {TABS.map(([key, label]) => (
              <button key={key} type="button" className="releases-tab" aria-pressed={tab === key} onClick={() => setTab(key)}>
                {t(label)}
              </button>
            ))}
          </div>
        )}
        <ZonePicker zone={zone} onChange={setZone} />
      </header>
      {error ? (
        // A plain sentence and Retry; the library's raw English text only in dev, as the pane error cards do.
        <div className="pane-error" role="alert">
          <h3>{t('Could not read the schedules')}</h3>
          {import.meta.env.DEV && (
            <p>
              {t('Error:')} <code>{(error as Error).message}</code>
            </p>
          )}
          <div className="error-actions">
            <button type="button" className="btn btn-primary" onClick={() => void refetch()}>
              <Sync /> {t('Retry')}
            </button>
          </div>
        </div>
      ) : isPending ? null : !data.supported ? (
        <Empty text={t('This Barkpark does not schedule publishes yet.')} />
      ) : !all.length ? (
        <Empty text={t('Schedule and lock draft documents for publishing at a future date and time.')} />
      ) : (
        <table className="releases-table">
          <thead>
            <tr>
              <th scope="col">{t('Document')}</th>
              <th scope="col" aria-sort={soonest ? 'ascending' : 'descending'}>
                <button type="button" className="releases-sort" onClick={() => setSoonest((s) => !s)}>
                  {t('Scheduled for')} <span className={soonest ? 'up' : 'down'}><ArrowLeft /></span>
                </button>
              </th>
              <th scope="col">
                <span className="sr-only">{t('Actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <Row key={s._id} schedule={s} tab={IN.active(s.status) ? 'active' : IN.paused(s.status) ? 'paused' : 'archived'} zone={zone} primed={primed.has(s.documentId)} />
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={3} className="releases-none">
                  {t(day ? NONE.active : NONE[tab])}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      {tab === 'archived' && !day && more != null && data?.supported && (
        <button type="button" className="btn load-more releases-more" disabled={loadingMore} onClick={() => void loadMore()}>
          {loadingMore ? t('Loading…') : t('Load more')}
        </button>
      )}
    </main>
    </div>
  )
}

/** Sanity's chip for a picked day: "October 19th, 2026" (its own date format elsewhere). */
function dayTitle(day: string, tag: string) {
  const at = new Date(`${day}T12:00:00Z`)
  if (!tag.startsWith('en')) return at.toLocaleDateString(tag, {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'})
  const n = at.getUTCDate()
  const th = n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'
  return `${at.toLocaleDateString('en-US', {month: 'long', timeZone: 'UTC'})} ${n}${th}, ${at.getUTCFullYear()}`
}

function Empty({text}: {text: string}) {
  const t = useT()
  return (
    <div className="releases-empty">
      <ReleaseIllustration />
      <strong>{t('Scheduled Drafts')}</strong>
      <p>{text}</p>
    </div>
  )
}

function Row({schedule, tab, zone, primed}: {schedule: Schedule; tab: Tab; zone: string; primed: boolean}) {
  const t = useT()
  const locale = useLocale()
  const qc = useQueryClient()
  const {data: doc} = useQuery({...docQuery(schedule.type, schedule.documentId), enabled: primed})
  const [menu, setMenu] = useState(false)
  const [asking, setAsking] = useState<'publish' | 'edit' | 'delete' | null>(null)
  // I6014: Publish now publishes, as the document's own does: a seat that may publish, its full review confirmed.
  const {canPublish, publishReason} = useCanWrite()
  const user = useCurrentUser()
  // The review, offered once the revision Barkpark reviewed passes Publish's checks (bulk-publish.ts checkedReview).
  const checked = (draft: Doc) => checkedReview(qc, draft, user, documentJudge(qc, tt), tt)
  // In the picked zone; named when it is not this computer's, as Sanity's "(EDT)".
  const at = new Date(schedule.publishAt)
  const when = at.toLocaleString(intlTag(locale), {month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: zone}) + (zone === localZone() ? '' : ` (${zoneShort(zone, at)})`)
  const state = scheduleState(schedule, reasonOf)
  const reason = state.reason === FAILED_FALLBACK ? t(FAILED_FALLBACK) : state.reason
  // A document read that came back empty: its schedule will fail, and can only be deleted.
  const actions = rowActions(tab, doc === null ? 'missing' : doc ? 'found' : 'loading')
  const href = panesPath([{kind: 'types'}, {kind: 'list', type: schedule.type}, {kind: 'doc', id: schedule.documentId, type: schedule.type}])
  const pause = () =>
    pauseSchedule({data: {scheduleId: schedule._id}})
      .then(() => Promise.all([qc.invalidateQueries({queryKey: ['schedules']}), qc.invalidateQueries({queryKey: ['schedule', schedule.documentId]})]))
      .catch((e: Error) => toast({tone: 'critical', title: t('Could not pause the schedule'), description: e.message}))
  return (
    <tr>
      <td>
        {doc === null ? (
          <span className="releases-gone">
            <strong>{t('Document not found')}</strong>
            {schedule.documentId}
          </span>
        ) : (
          <DocPreview doc={doc} href={href} selected={false} iconless={false} />
        )}
      </td>
      <td>
        <span className="releases-when">
          <span className="releases-state" data-tone={state.tone}>
            {tab === 'active' && <LockIcon />} {t(state.label)} ·
          </span>
          <span>{when}</span>
          {reason && (
            <span className="releases-reason" data-tone={state.tone} title={reason}>
              {reason}
            </span>
          )}
        </span>
      </td>
      <td className="releases-actions">
        {actions.length > 0 && (
          <div className="menu-wrap">
            <button type="button" className="icon-btn" aria-label={t('Scheduled draft actions')} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
              <Ellipsis />
            </button>
            {menu && (
              <MenuPopover className="popover menu releases-menu" onClose={() => setMenu(false)}>
                {actions.includes('publish') && (
                  <button type="button" role="menuitem" className="menu-item" disabled={!canPublish} title={publishReason} onClick={() => (setMenu(false), canPublish && setAsking('publish'))}>
                    <span className="menu-icon-text">
                      <PublishIcon /> {t('Publish now')}
                    </span>
                  </button>
                )}
                {/* Sanity's Edit schedule: the same schedule at a new time, from its own time. */}
                {actions.includes('edit') && (
                  <button type="button" role="menuitem" className="menu-item" onClick={() => (setMenu(false), setAsking('edit'))}>
                    <span className="menu-icon-text">
                      <Calendar /> {t('Edit schedule')}
                    </span>
                  </button>
                )}
                {actions.includes('pause') && (
                  <button type="button" role="menuitem" className="menu-item" onClick={() => (setMenu(false), void pause())}>
                    <span className="menu-icon-text">
                      <EditIcon /> {t('Pause to edit')}
                    </span>
                  </button>
                )}
                {actions.includes('delete') && (
                  <button type="button" role="menuitem" className="menu-item danger" onClick={() => (setMenu(false), setAsking('delete'))}>
                    <span className="menu-icon-text">
                      <Trash /> {t('Delete schedule')}
                    </span>
                  </button>
                )}
              </MenuPopover>
            )}
          </div>
        )}
        {asking === 'publish' && doc && canPublish && (
          <PublishReviewDialog
            title={previewTitle(doc as Doc, schemaOf(qc.getQueryData<Schema[]>(schemasQuery.queryKey) ?? [], schedule.type), t)}
            heading={t('Publish draft now')}
            canPublish={canPublish}
            prepare={() => checked(doc as Doc)}
            refresh={() => checked(doc as Doc)}
            confirm={(review) => publishScheduledNow(qc, doc as Doc, schedule, review)}
            onClose={() => setAsking(null)}
          />
        )}
        {asking === 'edit' && doc && <ScheduleDialog initial={at} run={(publishAt) => editSchedule(qc, doc as Doc, schedule, publishAt)} onClose={() => setAsking(null)} />}
        {asking === 'delete' && doc && (
          <ConfirmDialog
            title={t('Delete scheduled draft')}
            body={t('Delete this scheduled draft? Your draft is already up to date.')}
            action={t('Yes, delete schedule')}
            run={() => deleteSchedule(qc, doc as Doc, schedule)}
            onClose={() => setAsking(null)}
          />
        )}
        {asking === 'delete' && doc === null && (
          <ConfirmDialog
            title={t('Delete schedule')}
            body={t('This document no longer exists, so its schedule cannot publish. Delete the schedule?')}
            action={t('Yes, delete schedule')}
            run={() => deleteOrphanSchedule(qc, schedule)}
            onClose={() => setAsking(null)}
          />
        )}
      </td>
    </tr>
  )
}
