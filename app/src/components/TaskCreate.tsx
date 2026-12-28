import {useEffect, useId, useLayoutEffect, useRef, useState} from 'react'
import {useQuery, useQueryClient, type QueryClient} from '@tanstack/react-query'
import {createTask, deleteTask, saveTaskDraft, tasksQuery, type Task} from '../lib/tasks'
import {showTasks, type TaskStart, type TaskTarget} from '../lib/tasks-ui'
import {unsavedElsewhere} from '../lib/edits'
import {meQuery} from '../lib/session'
import {taskErrorText} from '../lib/task-activity'
import {useT} from '../lib/i18n'
import {toast} from './Toasts'
import {MenuPopover} from './FocusScopes'
import {DateTimeInput} from './DateTimeInput'
import {Check, ChevronDown, ChevronRight} from './icons'
import {AssigneeField, DATE_HINT, DescriptionBox, Header, TargetField} from './TaskFields'

/**
 * J66, Sanity's create form, and its drafts: a task being written is kept as a draft
 * (lib/tasks.ts saveTaskDraft, a second after the last key and when the form goes away),
 * so closing the sidebar does not lose it. Its author finds it again under the header's
 * Draft menu, until "Create Task" makes it the task or Discard removes it.
 *
 *   type ──1 s──▶ saveTaskDraft (create, then patches)      Create Task ──▶ createTask {draft}
 *   close / switch ──▶ saved at once                         Discard ─────▶ deleteTask
 */
const SAVE_MS = 1000
const valuesOf = (task: Task): Required<TaskStart> => ({title: task.title, description: task.description ?? '', target: task.target ? {id: task.target._ref, type: task.targetType ?? ''} : null, assignee: task.assignee ?? null, dueAt: task.dueAt ?? ''})

// Keep the fields and their save queue together across panel closes, including a
// close while the first write is in flight. Signing out clears the query cache.
type Writing = {
  id: string
  value: Required<TaskStart>
  exists: boolean
  dirty: boolean
  failed: boolean
  finishing?: boolean
  finish?: (result: {more: boolean} | {error: string}) => void
  report?: (failed: boolean) => void
  chain: Promise<void>
}
const draftsKey = (qc: QueryClient) => ['writing-tasks', qc.getQueryData(meQuery.queryKey)?.email]
let typedIn: QueryClient | undefined
const unsavedTasks = () => !!typedIn && !!typedIn.getQueryData<Set<Writing>>(draftsKey(typedIn))?.size

export function CreateTask({target: initial, draft, from}: {target: TaskTarget | null; draft?: string; from?: TaskStart}) {
  const t = useT()
  const qc = useQueryClient()
  const ids = useId()
  const {data: tasks = []} = useQuery(tasksQuery)
  const [pending] = useState(() => qc.getQueryData<Set<Writing>>(draftsKey(qc)) ?? new Set<Writing>())
  const [work] = useState<Writing>(() => {
    const previous = draft ? [...pending].find((x) => x.id === draft) : !from && [...pending].at(-1)
    if (previous) return previous
    const kept = draft ? tasks.find((x) => x._id === draft) : undefined
    const value = kept ? valuesOf(kept) : {title: from?.title ?? '', description: from?.description ?? '', target: from ? (from.target ?? null) : initial, assignee: from?.assignee ?? null, dueAt: from?.dueAt ?? ''}
    return {id: draft ?? `task-${crypto.randomUUID()}`, value, exists: !!draft, dirty: !!from, failed: false, chain: Promise.resolve()}
  })
  const {id} = work
  const [value, setValue] = useState(work.value)
  const [failed, setFailed] = useState(work.failed)
  const [touched, setTouched] = useState(work.exists || !!from || pending.has(work))
  const [more, setMore] = useState(false)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(!!work.finishing)
  const titleRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => titleRef.current?.focus(), [id])

  // The same draft can be closed and reopened while create is waiting.
  useLayoutEffect(() => {
    work.finish = (result) => {
      setBusy(false)
      if ('error' in result) return setError(result.error)
      if (!result.more) return showTasks({kind: 'task', id: work.id})
      work.exists = false
      work.id = `task-${crypto.randomUUID()}`
      work.value = {...work.value, title: '', description: ''}
      setValue(work.value)
      setMore(true)
      setFailed(false)
      setTouched(false)
      setError(undefined)
    }
    return () => { work.finish = undefined }
  }, [work])

  // The draft's saves, one after the other: the first creates it, the rest patch it.
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const save = () => {
    clearTimeout(timer.current)
    if (!work.dirty || work.finishing) return
    work.dirty = false
    const {id, value} = work
    work.chain = work.chain.then(async () => {
      try {
        await saveTaskDraft({data: {id, ...value, dueAt: value.dueAt || null, exists: work.exists}})
        work.exists = true
        void qc.invalidateQueries({queryKey: tasksQuery.queryKey})
        // An older response cannot clear a newer edit or queue it twice.
        if (work.value !== value) return
        if (!work.finishing) pending.delete(work)
        work.failed = false
      } catch {
        if (work.value === value) work.dirty = true
        work.failed = true
      }
      work.report?.(work.failed)
    })
  }
  useEffect(() => {
    const key = draftsKey(qc)
    qc.setQueryDefaults(key, {gcTime: Infinity})
    qc.setQueryData(key, pending)
    typedIn = qc
    unsavedElsewhere.add(unsavedTasks)
    work.report = setFailed
    setFailed(work.failed)
    if (work.dirty) {
      pending.add(work)
      timer.current = setTimeout(save, SAVE_MS)
    }
    addEventListener('beforeunload', save)
    return () => {
      work.report = undefined
      removeEventListener('beforeunload', save)
      save()
    }
  }, [])
  const change = (next: Partial<Required<TaskStart>>) => {
    if (work.finishing) return
    work.value = {...work.value, ...next}
    setValue(work.value)
    setTouched(true)
    pending.add(work)
    work.dirty = true
    clearTimeout(timer.current)
    timer.current = setTimeout(save, SAVE_MS)
  }

  const create = async () => {
    if (work.finishing) return
    if (!value.title.trim()) return setError(t('Title is required'))
    work.finishing = true
    pending.add(work)
    setBusy(true)
    clearTimeout(timer.current)
    work.dirty = false // the create carries every field
    try {
      await work.chain
      await createTask({data: {id, ...value, dueAt: value.dueAt || null, draft: work.exists}})
      void qc.invalidateQueries({queryKey: tasksQuery.queryKey})
      pending.delete(work)
      work.dirty = work.failed = false
      toast({tone: 'positive', title: t('Task created')})
      work.finish?.({more})
    } catch (e) {
      work.dirty = true
      work.finish?.({error: taskErrorText(e, t)})
    } finally {
      work.finishing = false
    }
  }
  const discard = async () => {
    if (work.finishing) return
    work.finishing = true
    setBusy(true)
    pending.delete(work)
    clearTimeout(timer.current)
    await work.chain
    try {
      if (work.exists) await deleteTask({data: {id}})
    } catch (e) {
      toast({tone: 'critical', title: t('Could not save the task'), description: taskErrorText(e, t)})
    }
    void qc.invalidateQueries({queryKey: tasksQuery.queryKey})
    showTasks({kind: 'list', tab: 'assigned'})
  }
  return (
    <>
      <Header>
        <nav className="tasks-crumbs" aria-label={t('Tasks')}>
          <button type="button" className="btn-text" onClick={() => showTasks({kind: 'list', tab: 'assigned'})}>
            {t('Tasks')}
          </button>
          <span className="tasks-crumb-sep" aria-hidden="true">
            <ChevronRight />
          </span>
          <h2>{t('Create')}</h2>
        </nav>
        <DraftsMenu drafts={tasks.filter((x) => x.state === 'draft' && x._id !== id)} current={id} />
      </Header>
      <form className="tasks-body task-form" inert={busy} onSubmit={(e) => (e.preventDefault(), void create())}>
        <textarea ref={titleRef} className="task-title-input" rows={1} placeholder={t('Task title')} aria-label={t('Task title')} value={value.title} onChange={(e) => (change({title: e.target.value}), setError(undefined))} />
        <DescriptionBox rows={9} value={value.description} onChange={(description) => change({description})} />
        <label className="task-label">{t('Target')}</label>
        <TargetField target={value.target} onChange={(target) => change({target})} />
        <label className="task-label" htmlFor={`${ids}-assignee`}>
          {t('Assign to')}
        </label>
        <AssigneeField id={`${ids}-assignee`} value={value.assignee} onChange={(assignee) => change({assignee})} />
        <label className="task-label" htmlFor={`${ids}-due`}>
          {t('Deadline')}
        </label>
        <DateTimeInput id={`${ids}-due`} dateOnly value={value.dueAt || undefined} onChange={(v) => change({dueAt: (v as string | undefined) ?? ''})} placeholder={DATE_HINT} calendarLabel={t('Open calendar')} />
        {failed && (
          <p className="field-error" role="alert">
            {t('Your task draft is not saved yet.')}{' '}
            <button type="button" className="btn-text" disabled={busy} onClick={save}>
              {t('Retry')}
            </button>
          </p>
        )}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="task-form-foot">
          <label className="task-more">
            <input type="checkbox" role="switch" checked={more} onChange={(e) => setMore(e.target.checked)} /> {t('Create more')}
          </label>
          {touched && (
            <button type="button" className="btn-text task-discard" disabled={busy} onClick={() => void discard()}>
              {t('Discard')}
            </button>
          )}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {t('Create Task')}
          </button>
        </div>
      </form>
    </>
  )
}

/** Sanity's Draft menu in the create form's header: the tasks you started and have not created. */
function DraftsMenu({drafts, current}: {drafts: Task[]; current: string}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  if (!drafts.length) return null
  return (
    <div className="menu-wrap task-drafts">
      <button type="button" className="chip-btn plain" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {t('Draft')} <ChevronDown />
      </button>
      {open && (
        <MenuPopover className="popover menu task-drafts-menu" aria-label={t('Drafts')} onClose={() => setOpen(false)}>
          <p className="menu-heading">{t('Drafts')}</p>
          {drafts.map((x) => (
            <button key={x._id} type="button" role="menuitem" className="menu-item" aria-current={x._id === current || undefined} onClick={() => (setOpen(false), showTasks({kind: 'create', target: null, draft: x._id}))}>
              <span>{x.title.trim() || t('Untitled')}</span>
              {x._id === current && <Check />}
            </button>
          ))}
        </MenuPopover>
      )}
    </div>
  )
}
