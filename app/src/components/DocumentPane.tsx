import {announce} from '../lib/announce'
import {foldsOnTheWay} from '../lib/item-fields'
import {GroupIcon} from './GroupIcon'
import {useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject} from 'react'
import {matchesHotkey, type KeyEvent} from '../lib/hotkeys'
import {canPublishNow, publishes} from '../lib/publish-phase'
import {NarrowContext, OpenedPanesContext} from '../lib/layout'
import {AnchoredLayer, DialogBox, MenuPopover} from './FocusScopes'
import {ConfirmDialog} from './ConfirmDialog'
import {useSlugInUse} from '../lib/slug-unique'
import {fileInfoQuery} from '../lib/file-info'
import {useCustomRules} from '../lib/use-custom-rules'
import {useParseErrors} from '../lib/parse-errors'
import {useQueries, useQuery, useQueryClient, type QueryClient} from '@tanstack/react-query'
import {useRouter} from '@tanstack/react-router'
import {newDocHref, useInlineChanges, usePublishedPerspective} from '../lib/perspective'
import {errorsOf, formOrder, worst, type Problem} from '../lib/validation'
import {formCheck} from '../lib/publish-check'
import {advisoryProblems} from '../lib/findings'
import {docQuery, docTitle, isFixed, isSingleton, previewTitle, publishedQuery, refTypesOf, relatedQuery, schemaOf, schemasQuery, type DeskView, type Doc, type Field, type Schema} from '../lib/data'
import {DocPreview, useTitleRefs} from './Preview'
import {commentTrail} from '../lib/comment-trail'
import {createDoc, discardDraft, discardPending, draftNew, edit, fieldTitle, flush, publishReviewed, reasonOf, recoverPending, restorePending, retrySave, setByAction, setKeepScope, undo, unpublish, useAdvisories, useSaveState, type Recovered} from '../lib/edits'
import {fieldNames, keptText} from '../lib/kept-text'
import '../kept-edits.css'
import {openAfter, paneKeyAt, panesPath, splitRight, withView, type Pane, withParams} from '../lib/panes'
import {choiceById, startFixed} from '../lib/templates'
import {reportFocus} from '../lib/presence'
import {useRevealed} from '../lib/reveal'
import {effectiveGroup, fieldState, groupShows, keptEditsWait, roleRuled} from '../lib/conditions'
import {DeletedBanner, ReferenceBanner, useDeleted} from './PaneBanners'
import {SignInAgain} from './SignInAgain'
import {useTip} from './Tip'
import {copyRank} from './OrderableRows'
import {copyFields} from '../lib/bulk'
import {withCopyNulls} from '../lib/create-nulls'
import {PersonCheckBanner} from './PersonCheckBanner'
import {meQuery, useBoundElsewhere, useCanWrite, useStudioTokenRefused} from '../lib/session'
import {useCurrentUser} from '../lib/person-source'
import {currentScopeQuery} from '../lib/scope-switch'
import {editorMode, viewOf, viewParam, type View} from '../lib/editor-mode'
import {onTabListKey, tabStop} from '../lib/tablist'
import {InPresentationContext, PaneLink, usePaneNavigate, useStructureNavigate} from './PaneLink'
import {UnknownFields} from './BrokenValues'
import {unknownFields} from '../lib/broken'
import {ChangesContext, DocProvider, DocIdContext, DocTypeContext, EditPathContext, WriteUrlPathContext, FormDisabledContext, FreeformBodyContext, UrlPathContext, FieldView, Fieldset, inFieldsets, LevelIcon, OpenObjectsContext, ProblemsContext, fieldClipboard} from './Fields'
import {changedFields} from '../lib/changes'
import {DeleteDialog} from './DeleteDialog'
import {offers, opensFixedNew} from '../lib/fixed-documents'
import {TranslationsMenu} from './TranslationsMenu'
import {duplicateWithTranslations, groupQuery, translationsIn} from '../lib/translations'
import {UnpublishDialog} from './UnpublishDialog'
import {PublishReviewDialog} from './PublishReviewDialog'
import {useReviewShortcut} from '../lib/review-shortcut'
import {TITLE_PATH} from '../lib/publish-review'
import {setActiveDocument} from '../lib/tasks-ui'
import {DocHeaderMenu, DocShareMenu, Keys, openPreview, useAltName} from './DocHeaderMenu'
import {InspectDialog, storedValue} from './InspectDialog'
import {CompareVersions, useCompareVersions} from './CompareVersions'
import {ago, HistoryPanel, RevisionFooter} from './HistoryPanel'
import {useNow, useZone} from '../lib/now'
import {LoadedAtContext, madeJustBefore, unedited} from '../lib/pane-clock'
import {CommentsContext, CommentsPanel} from './Comments'
import {commentsQuery, threadsOf} from '../lib/comments'
import {historyQuery, revisionQuery} from '../lib/history'
import {PortableDocEditor, ReviewChanges} from './DocEditors'
import {PaperSidebar} from './PaperSidebar'
import {PAPER_TYPES} from '../lib/paper'
import {ActorAvatar, AvatarStack, PresenceHints, useDocPresence} from './Presence'
import {toast} from './Toasts'
import {useFocusRescue} from '../lib/focus-rescue'
import {focusIntoForm} from '../lib/focus'
import {intlTag, t as tt, useLocale, useT, useWorkspaceZone, type Locale} from '../lib/i18n'
import {messageText} from '../lib/localized-message'
import {BoundDatasetCard, ReadErrorCard, RefusedTokenCard} from './PaneError'
import {cancelSchedule, pauseSchedule, resumeSchedule, scheduleQuery, type Schedule} from '../lib/schedules'
import {ScheduleDialog} from './ScheduleDialog'
import {deleteSchedule, editSchedule, publishScheduledNow, scheduleReviewed} from '../lib/schedule-actions'
import {checkedReview} from '../lib/bulk-publish'
import {documentJudge} from '../lib/publish-judge'
import {scheduleOf} from '../lib/schedule-read'
import {Check, ChevronDown, CheckmarkCircle, Clock, LockIcon, PublishIcon, SyncIcon, UnpublishIcon, Close as CloseIcon, ReadOnlyIcon, CommentIcon, Ellipsis, ErrorOutline, SplitVertical, TagIcon, WarningOutline, Copy, Trash, Undo, Expand, Calendar, Reset, Collapse, MasterDetail} from './icons'
import {useFocusMode} from './FocusMode'
import studio from '../studio.config'
import {actionMenuItem} from '../lib/plugins'
import {afterWrite, paneWriteLock} from '../lib/write-lock'
import {ActionModal} from './ActionModal'
import {footerActions, type FooterActionId} from '../lib/footer-actions'
import {resolveDocumentActions, resolveDocumentBadges} from '../lib/plugin-resolvers'
import {useSchemaActions} from './SchemaActions'
import {LocationsBanner} from './LocationsBanner'
import {IncomingReferences} from './IncomingReferences'
import {IncomingReferencesInputs} from './IncomingReferencesInput'

/** Sanity's inspector name for it, so a copied Sanity-style link opens the same panel. */
const INCOMING = 'sanity/structure/incoming-references'
import {EditIcon, EyeOpenIcon, PreviewView} from './PreviewView'
import {previewViewTemplate} from '../lib/preview-url'
import {formLocked, freeformCanvas, freeformReadOnlyReason, paneFieldLock, unlessLocked} from '../lib/form-lock'
import {segments} from '../lib/paths'
import {hideDoc, showDoc} from '../lib/doc-lock'
import {inspectorOpener, inspectorReturn} from '../lib/inspector-return'

declare module '@tanstack/react-router' {
  interface HistoryState {
    focusClassic?: number
  }
}

type Props = {panes: Pane[]; index: number; split?: boolean; closeHref: string; header: ReactNode; closeIcon: ReactNode}

// Sanity's document views, as the reference configures them: the form, and the doc as
// JSON; plus Freeform where the type's editor mode offers it (FF3, lib/editor-mode.ts).

const NO_PROBLEMS: Problem[] = []
/** A failed publish, as Sanity's: "An error occurred during publish", the server's reason under a
 *  collapsed Details, up 30 s. D12's "say why" stays: the reason is one click away (owner, 2026-10-16). */
const failedPublish = (err: Error) => toast({tone: 'critical', title: tt('An error occurred during publish'), details: reasonOf(err.message) ?? err.message}, 30_000)
/** J44: fields drawn in the first frame; a longer form gets the rest right after. */
const FIRST_FIELDS = 40
// A field by its path: the element itself, or, when that is a wrapper (an image's), the
// first thing in it that takes focus (its drop box), as Sanity focuses (J59).
const TAKES_FOCUS = 'input:not([type=hidden], [hidden]), textarea, select, button, [tabindex], [contenteditable], bp-paper-canvas'
const CLASSIC_FOCUS = 'a[href], button, input:not([type=hidden]), select, textarea, [tabindex], [contenteditable=true]'
let nextClassicFocus = 0
const fieldEl = (root: HTMLElement | null, path: string) => {
  const el = root?.querySelector<HTMLElement>(`#${CSS.escape(path)}`)
  return el && !el.matches(TAKES_FOCUS) ? (el.querySelector<HTMLElement>(TAKES_FOCUS) ?? el) : el
}

export function DocumentPane({panes, index, split, closeHref, header, closeIcon}: Props) {
  const t = useT()
  const locale = useLocale()
  const pane = panes[index] as Extract<Pane, {kind: 'doc'}>
  // Split siblings share a document id; field focus belongs to this pane instance.
  const paneRoot = useRef<HTMLElement>(null)
  const {data: schemas = []} = useQuery(schemasQuery)
  // Who is signed in: a role condition can make the body read-only, and the canvas with it.
  const user = useCurrentUser()
  // Sanity's two perspectives, in the URL: the draft you edit (default), or the
  // published version, read-only (?perspective=published).
  const viewingPublished = usePublishedPerspective()
  const narrow = useContext(NarrowContext)
  const draftQ = useQuery(docQuery(pane.type, pane.id))
  // A new document lives only in the tab until its first edit. Its URL names its template
  // (template=…, as Sanity's), so after a reload or from a copied link Barkpark has none, and
  // it opens new again with the template's values, not "not found".
  const qcHere = useQueryClient()
  useEffect(() => {
    // A type with a fixed set of documents opens no new one, from a link either (lib/fixed-documents.ts).
    if (!pane.template || draftQ.data !== null || !schemas.length || isFixed(schemas, pane.type)) return
    const choice = choiceById(schemas, pane.type, pane.template, pane.templateParams)
    if (choice) draftNew(qcHere, pane.type, pane.id, choice.id === pane.type
      ? {schema: choice.value}
      : {local: choice.value, templateInitial: schemaOf(schemas, pane.type)?.initialValues})
  }, [pane.template, pane.templateParams, pane.type, pane.id, draftQ.data, schemas, qcHere])
  // The published version: for its perspective, and (J15) to see what the draft changed.
  const publishedQ = useQuery({...publishedQuery(pane.type, pane.id), enabled: viewingPublished || (!!draftQ.data?._draft && draftQ.data?._hasPublished !== false)})
  const docQ = viewingPublished ? publishedQ : draftQ
  const schedule = useSchedule(pane.id, pane.type, draftQ.data?._rev)
  // J40: Sanity's "Pause to edit": the schedule keeps its time and the draft is editable
  // until Schedule reactivates it. A Barkpark without pause (barkpark#23198) cancels it.
  const scheduleLocked = schedule?.status === 'scheduled'
  const [pausing, setPausing] = useState(false)
  const pause = () => {
    if (!schedule) return
    setPausing(true)
    pauseSchedule({data: {scheduleId: schedule._id}})
      .then(async ({paused}) => void (paused || (await cancelSchedule({data: {scheduleId: schedule._id}}))))
      .then(() => qc.invalidateQueries({queryKey: ['schedule', pane.id]}))
      .catch((e: Error) => toast({tone: 'critical', title: tt('Could not pause the schedule'), description: e.message}))
      .finally(() => setPausing(false))
  }
  const {data: shown, isPending, error} = docQ
  // J04: the Published perspective of a document that has only a draft (unpublished, or
  // never published): Sanity keeps the form, empty and read-only, and its footer says what
  // happened. A stub with no fields stands in for the published version.
  const noPublished = viewingPublished && publishedQ.data === null && !!draftQ.data
  const stub = useMemo(() => ({_id: pane.id, _publishedId: pane.id, _type: pane.type, _draft: false, _rev: '', _updatedAt: ''}) as Doc, [pane.id, pane.type])
  // J32: a doc someone deleted keeps its pane, as Sanity's: the banner on top, "Untitled",
  // the form empty and read-only, its footer; the same stub stands in for it.
  const deleted = useDeleted(pane.type, pane.id, draftQ.data === null && !viewingPublished)
  // A listed fixed page (task-b3f4ccc4f9cfe129) that has no document, for one who may create: Barkpark creates it on its first write.
  const mayCreate = useCanWrite().canWrite
  const fixedNew = isFixed(schemas, pane.type) && opensFixedNew(schemaOf(schemas, pane.type), pane.id, mayCreate)
  // Not a singleton's one doc, nor a listed fixed page: those open empty and are created on their first edit (B13).
  const gone = deleted === true && !viewingPublished && !(pane.id === pane.type && isSingleton(schemas, pane.type)) && !fixedNew
  const doc = noPublished || gone ? stub : shown
  // J16: an old revision (rev=… in the URL) shows in the form's place, read-only.
  const revQ = useQuery({...revisionQuery(pane.rev ?? ''), enabled: !!pane.rev})
  const revision = pane.rev ? revQ.data : undefined
  const reviewSchema = schemaOf(schemas, pane.type)
  const changedSet = new Set(
    !viewingPublished && !pane.rev && draftQ.data?._draft && publishedQ.data && reviewSchema ? changedFields(reviewSchema, publishedQ.data, draftQ.data).map((c) => c.field.name) : [],
  )
  const base = panesPath(panes)
  const navigate = usePaneNavigate()
  const router = useRouter()
  const inPresentation = useContext(InPresentationContext)
  const toStructure = useStructureNavigate()
  // Field groups (Sanity's tabs): the schema's default group first; '' = all fields.
  const defaultGroup = schemaOf(schemas, pane.type)?.groups?.find((g) => g.default)?.name ?? ''
  const [chosenGroup, setGroup] = useState<string | null>(null)
  // Sanity's: while History or Review changes is open the form shows all its fields (every
  // change in view) and the tabs wait; closed, the group chosen before is back.
  const reviewing = pane.inspect === 'history' || pane.inspect === 'review'
  // A group whose fields an edit hid (its tab gone) falls back to the default, then All fields.
  const schemaForPane = schemaOf(schemas, pane.type)
  const group = reviewing
    ? ''
    : doc && schemaForPane
      ? effectiveGroup(schemaForPane.fields, chosenGroup ?? defaultGroup, defaultGroup, doc, (f) => fieldState(schemaForPane.name, f, doc, user, studio.form?.conditions).hidden, schemaForPane.groups)
      : (chosenGroup ?? defaultGroup)
  // J18: a new doc nobody has typed in yet exists only here; Sanity checks nothing until the first edit.
  const pristine = isPristine(doc, useSaveState(pane.id).state)
  // D04: on a doc made here, fields stay quiet until someone types (its initial values or an
  // Expectation's prefill are the studio's writes, not an edit): no red Title on a doc you
  // just made. Publishing still checks everything (the errors below are unchanged).
  // Made here: not saved yet, or created a moment ago (an Expectation's prefill saves at once),
  // judged against the page's load time, never the clock: the server's page and the browser's
  // first paint decide alike (task-96c28256661a6179, lib/pane-clock.ts). And not edited yet, by
  // the doc as held now and this page's edits: a cached route's load time is as old as its first open.
  const [made, setMade] = useState<{id: string; acted: boolean}>()
  const loadedAt = useContext(LoadedAtContext)
  const justMade = !!doc && (pristine || (madeJustBefore(doc, loadedAt) && unedited(doc, pane.id)))
  if (justMade && made?.id !== pane.id) setMade({id: pane.id, acted: false})
  const quiet = made?.id === pane.id && !made.acted
  // After the keystroke lands: re-rendering the form inside its input event drops it.
  const acted = () => quiet && setTimeout(() => setMade((m) => (m?.id === pane.id ? {...m, acted: true} : m)))
  // An image's width for options.minWidth (lib/image-min-width): what the media-info reads hold;
  // the refs the check asked for are read below (one read each, kept), and it checks again then.
  const askedWidths = new Set<string>()
  const widthOf = (ref: string) => (askedWidths.add(ref), qcHere.getQueryData(fileInfoQuery(ref).queryKey))
  // Collect strong reference reads at any depth during the form check. Use their cached
  // values now, and subscribe below so the same check runs again when a target changes.
  const askedRefs = new Map<string, ReturnType<typeof docQuery>>()
  const target = (id: string, field: Field) => {
    const query = askedRefs.get(id) ?? docQuery(refTypesOf(field), id)
    askedRefs.set(id, query)
    return qcHere.getQueryData(query.queryKey)
  }
  const checked = doc && schemaForPane && !viewingPublished && !gone && !pristine ? formCheck(doc, schemaForPane, user, studio.form?.conditions, {target, t, widthOf}) : []
  useQueries({queries: [...askedRefs.values()].map((query) => ({...query, notifyOnChangeProps: ['data']}))})
  useQueries({queries: [...askedWidths].map(fileInfoQuery)})
  // J28: a slug another document of this type has (a duplicate's copied slug) is taken, as Sanity says.
  const slugTaken = useSlugInUse(doc, schemaForPane, !!doc && !!schemaForPane && !viewingPublished && !gone && !pristine, t)
  // The studio config's custom rules (Sanity's Rule.custom), sync and async; studio only.
  const custom = useCustomRules(doc, schemaForPane, !!doc && !!schemaForPane && !viewingPublished && !gone && !pristine)
  // An input's unreadable text (a date typed in another format), as Sanity's useReportParseError.
  const unreadable = useParseErrors(!viewingPublished && !gone ? doc?._publishedId : null)
  const parsed: Problem[] = unreadable.map(([path, message]) => ({path, title: fieldTitle(schemaForPane?.fields ?? [], path) ?? path, message, level: 'error', parse: true}))
  const own = slugTaken.length || custom.problems.length || parsed.length ? [...checked, ...slugTaken, ...custom.problems, ...parsed] : checked
  // Barkpark's check on the last save adds the rules ours doesn't run (#22406).
  const advisories = useAdvisories(pane.id)
  const extra = advisories.length && schemaForPane && !viewingPublished && !gone ? advisoryProblems(advisories, schemaForPane, own, t) : []
  // In the form's order, as Sanity lists them (a field's own problems stay in theirs), the
  // studio config's rules among them: SEO / Meta title before SEO / Meta description.
  const problems = extra.length || custom.problems.length ? [...own, ...extra].map((p, i) => [p, i] as const).sort(([a, i], [b, j]) => formOrder(schemaForPane, a.path, b.path) || i - j).map(([p]) => p) : own
  // J13: only errors block publishing; warnings and infos are shown, never in the way.
  const errors = errorsOf(problems).filter((p) => !p.parse) // an unreadable input is shown, not blocking (as Sanity's)
  const openObjects = useOpenObjects(pane.id)
  // Sanity's `inspect=…/validation`: the panel survives a reload and a copied link.
  const inspecting = pane.inspect === 'validation'
  // QUALITY F13: an inspector remembers the control that opened it (a menu item: its menu
  // button) and hands focus back to it on close, else to the document actions button.
  const inspectorFrom = useRef<HTMLElement | null>(null)
  const actionsMenu = () => paneRoot.current?.querySelector<HTMLElement>('[data-doc-actions]') ?? null
  const openInspector = (params: Parameters<typeof withParams>[2]) => {
    inspectorFrom.current = inspectorOpener(document.activeElement as HTMLElement | null, actionsMenu(), document.body)
    return navigate({href: withParams(panes, index, params)})
  }
  const closeInspector = (params: Parameters<typeof withParams>[2] = {inspect: undefined}) =>
    navigate({href: withParams(panes, index, params)}).then(() => {
      const target = inspectorReturn(inspectorFrom.current, actionsMenu())
      inspectorFrom.current = null
      target?.focus()
    })
  const toggleValidation = () => (inspecting ? closeInspector({inspect: undefined, rev: undefined}) : openInspector({inspect: 'validation', rev: undefined}))
  // A field inside collapsed objects and fieldsets: open each one on the way (J13/J14),
  // as Sanity's expandFieldSet. A fieldset's fold is keyed as Fieldset draws it.
  // Into an array item too: a fieldset in its dialog (lib/item-fields.ts).
  const openTheWay = (path: string) => foldsOnTheWay(schemaForPane?.fields, path).forEach((key) => openObjects.toggle(key, true))
  const goTo = (p: Pick<Problem, 'path' | 'group'>) => {
    // A document rule's problem names no field: picking it goes nowhere, as Sanity's.
    if (!p.path) return
    // A field inside an array item: the item opens from the URL's path (J52, its dialog),
    // and the pane focuses the field once it is drawn, as a link to it does (Sanity's jump).
    if (p.path.includes('[_key==')) {
      opened.current = null
      return void navigate({href: withParams(panes, index, {path: p.path}), replace: true})
    }
    // Sanity's: the field's own group (All fields for one in none).
    if (group && p.group !== group) setGroup(p.group ?? '')
    // And a step in history naming the field (path=, as Sanity's): Back undoes only the jump, and
    // a reload or a copied link lands on it. Ours: focused below, not a link to follow.
    if (p.path) {
      clearTimeout(pathTimer.current)
      opened.current = `${pane.id}|${p.path}`
      void navigate({href: withParams(panes, index, {path: p.path})})
    }
    openTheWay(p.path)
    requestAnimationFrame(() => fieldEl(paneRoot.current, p.path)?.focus())
  }
  // J40: the document's comment threads, for the field buttons and the inspector.
  const commentsQ = useQuery(commentsQuery(pane.id))
  const [commentField, setCommentField] = useState<string | undefined>()
  // The picked thread (an inline comment's): its span shows active in the body.
  const [commentThread, setCommentThread] = useState<string | undefined>()
  const openComments = useRef((_path?: string, _thread?: string) => {})
  openComments.current = (path, thread) => {
    setCommentField(path)
    setCommentThread(thread)
    if (pane.inspect !== 'comments') void openInspector({inspect: 'comments', rev: undefined})
  }
  const commentsApi = useMemo(
    () => ({docId: pane.id, docType: pane.type, threads: threadsOf(commentsQ.data ?? []), open: (path?: string, thread?: string) => openComments.current(path, thread), active: commentThread, select: setCommentThread, otherVersion: viewingPublished || !!revision}),
    [pane.id, pane.type, commentsQ.data, commentThread, viewingPublished, revision],
  )
  const schema = schemaOf(schemas, pane.type)
  const fieldLabels = useMemo(() => Object.fromEntries((schema?.fields ?? []).map((f) => [f.name, f.title ?? f.name])), [schema])
  // Decision 0004: a type with a layout also opens in Barkpark's block canvas (FF3,
  // lib/editor-mode.ts, from the schema's layout); an Expectation doc once it carries its block list.
  const {canWrite, canPublish, editReason, signedOut} = useCanWrite()
  const boundElsewhere = useBoundElsewhere()
  const studioTokenRefused = useStudioTokenRefused()

  // Opening a document (a row, a reference, a split, a link, a reload) moves focus into
  // its form once it is drawn, as Sanity's does; `path=` focuses its field instead.
  const openedPanes = useContext(OpenedPanesContext)
  const opening = useRef(!openedPanes || openedPanes.current.has(paneKeyAt(pane, index)))
  const hasDoc = !!doc
  useEffect(() => {
    if (!hasDoc || pane.path || !opening.current || !paneRoot.current) return
    return focusIntoForm(paneRoot.current, pane.id)
    // Once per pane: a later edit, view or group change is not an open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasDoc])

  // J52: the focused field lives in the URL (Sanity's `path=`): a reload or a copied
  // link opens on it. Opening: focus the named field (selecting its group if it sits
  // in another, as Sanity's). Editing: the URL follows focus, replaced (no history entries).
  const schemaHere = schemaOf(schemas, pane.type)
  const opened = useRef<string | null>(null)
  // The path this effect last saw. A save re-runs it (the doc changed) and can come before the
  // router has the URL a moment-old write named (an item dialog's path): that older path was
  // already followed, so it isn't again. It pulled focus out of a new item's dialog (keyboard).
  const seen = useRef<string | null>(null)
  const currentPath = useRef(pane.path)
  currentPath.current = pane.path
  useEffect(() => {
    const want = pane.path
    if (!want) {
      seen.current = null
      return
    }
    if (!doc || !schemaHere) return
    const key = `${pane.id}|${want}`
    const followed = opened.current === key || seen.current === key
    seen.current = key
    if (followed) return
    opened.current = key
    const top = schemaHere.fields.find((f) => f.name === want.split(/[.[]/)[0])
    if (top && group && top.group !== group) setGroup(top.group ?? '')
    openTheWay(want)
    let frames = 90
    const tryFocus = () => {
      if (currentPath.current !== want || !paneRoot.current) return
      const el = fieldEl(paneRoot.current, want)
      if (el) (el.focus({preventScroll: true}), el.scrollIntoView({block: 'center'}))
      else if (frames-- > 0) requestAnimationFrame(tryFocus)
    }
    requestAnimationFrame(tryFocus)
  }, [pane.path, pane.id, doc, schemaHere, group])
  // J07: in the body canvas the caret moves between blocks without a focus event;
  // the block it is in is this editor's presence (`body[_key=="p5"]`, Sanity's path).
  useEffect(() => {
    const on = () => {
      const node = getSelection()?.focusNode
      const el = node && (node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element))
      if (!el || !paneRoot.current?.contains(el)) return
      const block = el.closest('[data-bp-id]')
      const canvas = el.closest('.body-canvas')
      if (block && canvas?.id) reportFocus(pane.id, `${canvas.id}[_key=="${block.getAttribute('data-bp-id')}"]`)
    }
    document.addEventListener('selectionchange', on)
    return () => document.removeEventListener('selectionchange', on)
  }, [pane.id])
  const pathTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // Only focus the author moved (a click or a key in the form), not the studio's own
  // focusing of a field on open.
  const userMoved = useRef(0)
  const keepPathInUrl = (id: string) => {
    if (Date.now() - userMoved.current > 1000) return
    if (!id || id === pane.path || !schemaHere?.fields.some((f) => f.name === id.split(/[.[]/)[0])) return
    // An array item's "…" button (links[_key=="l1"]-menuButton) is not a field: written as the
    // path, it read as a link into the item and opened its dialog (J33).
    if (id.endsWith('-menuButton')) return
    clearTimeout(pathTimer.current)
    // The whole URL: in Presentation the panes and the perspective are its query (J63: a
    // Published click within these 300 ms was undone by a write built from the old URL).
    const at = location.pathname + location.search
    pathTimer.current = setTimeout(() => {
      // The URL moved meanwhile (a reference opened, a pane closed, Published): it wins.
      if (location.pathname + location.search !== at) return
      opened.current = `${pane.id}|${id}` // ours, not a link to follow
      void navigate({href: withParams(panes, index, {path: id}), replace: true})
    }, 300)
  }
  // An array item opened by hand names itself in the URL at once, and closing it goes back to the
  // item around it, as Sanity's: a reload reopens what is open (task-aa8a7bdb1107c924). Steady,
  // so the arrays don't redraw with the pane.
  const writePath = useRef<(path: string | undefined) => void>(() => {})
  writePath.current = (path) => {
    clearTimeout(pathTimer.current)
    opened.current = path ? `${pane.id}|${path}` : null
    void navigate({href: withParams(panes, index, {path}), replace: true})
  }
  const writeUrlPath = useCallback((path: string | undefined) => writePath.current(path), [])
  const saveState = useSaveState(pane.id).state
  const loggedOut = saveState === 'signedOut' || signedOut
  // A read-only form (lib/form-lock.ts) refuses every edit, however it was reached.
  const lockState = {published: viewingPublished, revision: !!pane.rev, gone, scheduled: scheduleLocked, canWrite}
  // The header's controls outside the form (Translations): the seat, then the schedule, each with its reason.
  const paneLock = paneWriteLock({canWrite, editReason, scheduled: scheduleLocked}, t)
  const locked = formLocked(lockState)
  const lockedNow = useRef(locked)
  lockedNow.current = locked
  const mode = editorMode(pane.type, schemaOf(schemas, pane.type))
  // Published and a revision are read in Classic: the canvas holds the draft. Locked, or a field
  // of it read-only for this person, it is read-only; a field of it hidden from them, not drawn.
  const canvasMode = freeformCanvas(lockState, user, {schema, doc, rules: studio.form?.conditions})
  const canvasReadOnly = freeformReadOnlyReason(lockState, user, {schema, doc, rules: studio.form?.conditions})
  // The same lock where edits are written (lib/doc-lock.ts): edit() and the canvas's batches,
  // field by field as the form judges them (the one rule), on the doc at the write, for this person.
  const lockHolder = useRef({}).current
  // The schemas too: a rich-text object of a named type is judged by its dialog's fields (none until they load).
  // The zone: "$today" in an added item's start, as the form's Add item resolves it (task-4a676e4c83835f8f).
  const zone = useWorkspaceZone()
  const judged = useRef({schema, doc, rules: studio.form?.conditions, canvas: canvasMode, schemas: schemas.length ? schemas : undefined, zone})
  judged.current = {schema, doc, rules: studio.form?.conditions, canvas: canvasMode, schemas: schemas.length ? schemas : undefined, zone}
  const fieldLock = useMemo(
    () =>
      paneFieldLock(
        () => judged.current,
        user,
        (path) => {
          const names = segments(path).flatMap((x) => ('name' in x ? [x.name] : [])).join('.')
          const field = fieldTitle(judged.current.schema?.fields ?? [], names) ?? path
          toast({key: `read-only-${pane.id}-${path}`, tone: 'caution', title: (t) => t('“{field}” is read-only for you: the change was not saved.', {field})})
        },
      ),
    [pane.id, user],
  )
  useLayoutEffect(() => showDoc(pane.id, lockHolder, locked, fieldLock), [pane.id, locked, fieldLock])
  // Kept edits to fields read-only for this person now: not put back, named, and still kept in this browser.
  const notPutBack = (refused: string[], at: number, others: boolean) => {
    const fields = refused.map((f) => fieldTitle(judged.current.schema?.fields ?? [], f) ?? f).join(', ')
    toast({
      key: JSON.stringify(['kept-field-refusal', at, others, fields]),
      tone: 'caution',
      title: (t, locale) => {
        const date = longDate(new Date(at).toISOString(), locale)
        return others
          ? t('Unsaved changes from {date} were put back, except to {fields}: read-only for you. Those are kept in this browser.', {fields, date})
          : t('Unsaved changes to {fields} from {date} were not put back: read-only for you. They are kept in this browser.', {fields, date})
      },
    })
  }
  useLayoutEffect(() => () => hideDoc(pane.id, lockHolder), [pane.id])
  const freeform = mode !== 'none' && canvasMode !== 'hidden' && (mode === 'main' || Array.isArray(doc?.blocks))
  const view: View = viewOf(pane.view, mode) === 'freeform' && !freeform ? 'classic' : viewOf(pane.view, mode)
  const classicTab = useRef<HTMLButtonElement>(null)
  const focusClassic = useRef<number | null>(null)
  const openClassic = () => {
    const request = ++nextClassicFocus
    focusClassic.current = request
    const clear = () => {
      if (focusClassic.current === request) focusClassic.current = null
    }
    void navigate({href: withView(panes, index, viewParam('classic', mode)), state: () => ({focusClassic: request})}).then(clear, clear)
  }
  useLayoutEffect(() => {
    const request = focusClassic.current
    focusClassic.current = null
    if (view !== 'classic' || request === null) return
    // A different navigation can render Classic before the original promise settles.
    const state = router.history.location.state
    if (!('focusClassic' in state) || state.focusClassic !== request) return

    const root = paneRoot.current
    const candidates = new Set([
      classicTab.current,
      ...[...(root?.querySelectorAll<HTMLElement>(`.doc-form :is(${CLASSIC_FOCUS})`) ?? [])].filter((el) => !el.closest('.locations-banner')),
      actionsMenu(),
      ...(root?.querySelectorAll<HTMLElement>(CLASSIC_FOCUS) ?? []),
    ])
    for (const el of candidates) {
      if (!el?.isConnected || el.closest('[hidden], [aria-hidden="true"], fieldset[disabled]') || (el as HTMLButtonElement).disabled || el.tabIndex < 0) continue
      const win = el.ownerDocument.defaultView
      let hidden = false
      for (let ancestor: HTMLElement | null = el; ancestor && win?.getComputedStyle; ancestor = ancestor.parentElement) {
        const style = win.getComputedStyle(ancestor)
        if (style.display === 'none' || (ancestor === el && (style.visibility === 'hidden' || style.visibility === 'collapse'))) {
          hidden = true
          break
        }
      }
      if (hidden) continue
      el.focus()
      if (el.ownerDocument.activeElement === el) break
    }
  }, [view, pane.id, router])
  const [canvasSeen, setCanvasSeen] = useState<string | null>(null)
  // D02: in Classic, the layout's body regions say they are edited in Freeform, with a button there (LiveView's).
  const layout = schemaOf(schemas, pane.type)?.layout
  const classicBody = useMemo(
    () =>
      freeform && view === 'classic'
        ? {
            regions: new Set((layout ?? []).filter((l) => l.kind === 'region').map((l) => l.name)),
            open: () => navigate({href: withView(panes, index, viewParam('freeform', mode))}),
            readOnly: canvasReadOnly,
          }
        : null,
    [freeform, view, layout, navigate, panes, index, mode, canvasReadOnly],
  )
  if (freeform && view === 'freeform' && canvasSeen !== pane.id) setCanvasSeen(pane.id)
  // Agency parity (demo): VITE_FORM_VIEW_TITLE names the form tab with Sanity's edit icon
  // ("Felt", as the Agency's default-document-node.ts does); VITE_HIDE_JSON_VIEW=1 drops
  // the JSON tab (Sanity has it as Inspect in the menu). Unset, both stay as before.
  const formTitle = import.meta.env.VITE_FORM_VIEW_TITLE as string | undefined
  const hideJson = import.meta.env.VITE_HIDE_JSON_VIEW === '1'
  // The Preview view: a schema opts in (desk.previewView), as a view is declared in Sanity's
  // structure; desk.preview alone (the reference post's, for Presentation) adds no tab. A
  // template that loads from nowhere is not offered (task-37691740e53e77b7).
  const previewTemplate = previewViewTemplate(schema)
  // B13: a singleton opens as Sanity's S.document() child: the form, no JSON view.
  const single = isSingleton(schemas, pane.type)
  const views: {id: View; title: string; icon?: ReactNode}[] = [
    formTitle && !freeform ? {id: 'classic', title: formTitle, icon: <EditIcon />} : {id: 'classic', title: freeform ? t('Classic') : t('Editor')},
    ...(freeform ? [{id: 'freeform' as View, title: t('Freeform')}] : []),
    ...(hideJson || single ? [] : [{id: 'json' as View, title: 'JSON'}]),
    // The schema's desk.preview as a view: the site in an iframe (Agency's "Forhåndsvisning").
    ...(previewTemplate ? [{id: 'preview' as View, title: schema?.previewView?.title ?? t('Preview'), icon: <EyeOpenIcon />}] : []),
    // B09: the schema's related-document views (desk.views), after the doc's own.
    ...(schema?.views ?? []).map((v) => ({id: `desk:${v.id}` as View, title: v.title})),
  ]
  const next = panes[index + 1]
  const qc = useQueryClient()
  // Creation actions seed their draft explicitly. A missing deep link must not
  // silently become a new document; keep the deleted-document recovery (J32, above).
  // B13: a singleton's one document (id = its type) that does not exist opens empty and
  // is created on its first edit, like a new doc; never "not found" nor "deleted" (it
  // can't be deleted here; History still restores an old version).
  useEffect(() => {
    if (single && pane.id === pane.type && draftQ.data === null && !viewingPublished) draftNew(qc, pane.type, pane.id, {schema: schemaOf(schemas, pane.type)?.initialValues ?? {}})
  }, [single, pane.id, pane.type, draftQ.data, viewingPublished])
  // A listed fixed page with no document opens empty the way the + button opens its type
  // (startFixed: the type's own choice), so its first edit sends the same create.
  useEffect(() => {
    if (fixedNew && draftQ.data === null && !viewingPublished && !pane.template) startFixed(qc, schemas, pane.type, pane.id).catch((err) => toast({tone: 'critical', title: t('Could not create the document'), description: (err as Error).message}))
  }, [fixedNew, pane.id, pane.type, pane.template, draftQ.data, viewingPublished])
  // J44: the form's fields are memoized, so what they get must hold still while
  // typing: one steady onEdit (it reads the latest doc), one onChange per field
  // name, and context values that change only when their content does.
  const latestDoc = useRef(doc)
  latestDoc.current = doc
  const onEdit = useCallback(unlessLocked(() => lockedNow.current, (field: string, value: unknown): boolean => !!latestDoc.current && edit(qc, latestDoc.current, field, value) !== false), [qc])
  // F7's undo and redo write the draft too: refused while locked (a revision shows another version).
  const undoDoc = useCallback(unlessLocked(() => lockedNow.current, (back: boolean) => undo(qc, pane.id, back)), [qc, pane.id])
  const onChangeOf = useMemo(() => {
    const byName = new Map<string, (v: unknown) => void>()
    return (name: string) => byName.get(name) ?? byName.set(name, (v) => onEdit(name, v)).get(name)!
  }, [onEdit])
  // Closing the pane (or navigating it away) sends what is still waiting.
  useEffect(() => () => flush(qc, pane.id), [qc, pane.id])
  // B11 widen: edits this browser kept from a reload or crash (lib/pending-edits.ts), per
  // workspace, project, dataset and editor. Unchanged underneath: sent again; else asked.
  const scopeNow = useQuery(currentScopeQuery).data
  const me = useQuery(meQuery).data
  const keepScope = scopeNow && me ? [scopeNow.workspace, scopeNow.project, scopeNow.dataset, me.editorKey ?? '-'].join('|') : null
  useEffect(() => setKeepScope(keepScope), [keepScope])
  const [recovered, setRecovered] = useState<Recovered | null>(null)
  // Kept edits replay into the draft only while this pane may edit it: not in a revision, a
  // scheduled draft (once its schedule is known), a deleted doc or a seat that can't write.
  // While locked they stay kept, and are offered again once it is editable (Pause to edit).
  const editable = !!draftQ.data && !locked && schedule !== undefined
  // Only a type with a role rule waits on the person: elsewhere who it is decides nothing.
  const keptWait = !!schema && roleRuled(schema.name, studio.form?.conditions) && keptEditsWait(user)
  useEffect(() => {
    setRecovered(null)
    // Judged against the schema as it is now (a field it dropped or retyped is not sent).
    // And once the person is known: a field a rule may lock for them refuses its kept edits until then.
    if (!keepScope || !editable || !draftQ.data || !schema || keptWait) return
    let live = true
    void recoverPending(qc, draftQ.data, schema).then((r) => {
      if (!live || !r) return
      if ('ask' in r) return setRecovered(r.ask)
      if (r.refused.length) return notPutBack(r.refused, r.replayed, r.put > 0)
      toast({
        key: `kept-edits-restored-${r.replayed}`,
        title: (t, locale) => t('Unsaved changes from {date} were put back.', {date: longDate(new Date(r.replayed).toISOString(), locale)}),
      })
    })
    return () => void (live = false)
  }, [keepScope, pane.id, editable, !!schema, keptWait])
  // J28: Inspect (Ctrl+Alt+I) and Duplicate, which opens the copy in this pane.
  // Sanity's Inspect is in the URL (`inspect=on`): Back closes and reopens it, a link or a
  // reload opens it, and it takes the inspector's place (History closes), as there.
  const inspectOpen = pane.inspect === 'on'
  const setInspectOpen = (open: boolean) => navigate({href: withParams(panes, index, open ? {inspect: 'on', rev: undefined} : {inspect: undefined})})
  const [askDelete, setAskDelete] = useState(0)
  const [askPublish, setAskPublish] = useState(0)
  const metaButton = useRef<HTMLButtonElement>(null)
  const duplicate = (from: Doc) => {
    const id = crypto.randomUUID()
    // What the original left empty stays empty: a null where Barkpark would fill an initial value.
    const fields = withCopyNulls(schema?.initialValues, copyFields(from, copyRank(qc, from)))
    // A copy as it is: a "$today" typed into a field stays text.
    const created = createDoc(qc, from._type, id, {asIs: fields})
    navigate({href: newDocHref(panesPath([...panes.slice(0, index), {...pane, id, view: undefined, path: undefined, rev: undefined}]))})
    created.then(
      () => toast({title: tt('The document was successfully duplicated')}),
      (err) => toast({tone: 'critical', title: tt('Could not duplicate the document'), description: reasonOf((err as Error).message) ?? (err as Error).message}),
    )
  }
  // B15: the plugin's Duplicate with translations, offered when this document has linked translations.
  const groupId = doc?._publishedId ?? pane.id
  const {data: translationGroup} = useQuery({...groupQuery(groupId), enabled: !!schema?.translations})
  const groupCopyable = !!schema?.translations && !gone && Object.keys(translationsIn(translationGroup, groupId)).length > 1
  const duplicateGroup = (from: Doc) =>
    void duplicateWithTranslations(qc, from, schema?.initialValues).then(
      (id) => (navigate({href: newDocHref(panesPath([...panes.slice(0, index), {...pane, id, view: undefined, path: undefined, rev: undefined}]))}), toast({title: tt('The document was successfully duplicated')})),
      (err) => toast({tone: 'critical', title: tt('Could not duplicate the document'), description: reasonOf((err as Error).message) ?? tt((err as Error).message)}),
    )
  // Keyed by `base`, the pane chain as a string: a new array each render, the same chain.
  // The field it opens from leaves this pane's `path=` (Sanity's Create new does): a reload
  // focused nothing on a filled reference and kept the form from taking focus.
  const openRef = useCallback(
    (type: string, id: string, parentRefPath: string) => ({
      href: openAfter(pane.path === parentRefPath ? panes.map((p, i) => (i === index ? {...pane, path: undefined} : p)) : panes, index, {kind: 'doc', id, type, parentRefPath}),
      selected: next?.kind === 'doc' && next.id === id && next.parentRefPath === parentRefPath,
      active: index === panes.length - 2,
    }),
    [base, index],
  )
  // Keyed by content: both are rebuilt on every render.
  const formFields = (schema?.fields ?? []).filter((f) => !group || f.group === group)
  const revealed = useRevealed(formFields.length, FIRST_FIELDS, `${pane.id}|${group}`)
  const changedKey = [...changedSet].join(',')
  const review = useRef(() => {})
  review.current = () => navigate({href: withParams(panes, index, {inspect: 'review'})})
  // J68: Sanity's "Inline changes" (sticky in the URL) and "Compare versions" (draft beside published).
  const inline = useInlineChanges()
  const compare = useCompareVersions(pane.type, pane.id)
  const comparable = !viewingPublished && !pane.rev && !!draftQ.data?._draft && !!publishedQ.data
  const changes = useMemo(() => ({changed: changedSet, review: () => review.current(), inline, published: publishedQ.data}), [changedKey, inline, publishedQ.data])
  const problemsKey = JSON.stringify(problems)
  const steadyProblems = useMemo(() => problems, [problemsKey])
  // A doc made a moment ago stays quiet, but a taken slug shows at once (Sanity flags a duplicate's).
  const quietProblems = useMemo(() => (slugTaken.length ? slugTaken : NO_PROBLEMS), [slugTaken.map((p) => p.path).join()])
  // Document-level fieldsets (Sanity's) group the form's fields as a composite's do.
  const fieldView = (f: (typeof formFields)[number], values: Record<string, unknown>) => (
    <FieldView key={f.name} field={f} path={f.name} value={values[f.name]} openRef={openRef} onChange={onChangeOf(f.name)} />
  )
  // The form's fields with what they read: the pane's form, and (J68) each side of Compare versions.
  // Sanity's document shortcuts (Ctrl+Alt+P publish, I inspect, O preview, D delete).
  const docShortcut = (e: KeyEvent & Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'code' | 'defaultPrevented' | 'preventDefault'>) => {
    // Sanity's publish shortcut, also mid-edit (publish flushes first). Like its button, a
    // no-op with nothing to publish, without the right, during a publish or with a paused schedule.
    if (e.ctrlKey && e.altKey && e.code === 'KeyP' && doc && !gone && !errors.length && !custom.validating) {
      e.preventDefault()
      const now = canPublishNow({canPublish, phase: publishes.phase(doc._publishedId), paused: schedule?.status === 'paused'})
      if (now && !pristine && (doc._draft || saveState !== 'saved')) {
        // I6014: the shortcut opens the same review as the button; nothing is published unconfirmed.
        setAskPublish((n) => n + 1)
      }
    }
    if (e.ctrlKey && e.altKey && e.code === 'KeyI' && doc) (e.preventDefault(), setInspectOpen(true))
    if (e.ctrlKey && e.altKey && e.code === 'KeyO' && doc) {
      const url = studio.document?.productionUrl?.(doc)
      if (url) (e.preventDefault(), openPreview(url))
    }
    if (e.ctrlKey && e.altKey && e.code === 'KeyD' && doc && !viewingPublished) (e.preventDefault(), setAskDelete((n) => n + 1))
    // J65: a plugin action's own `shortcut`, after the built-in ones (DocFooter fills this in).
    if (!e.defaultPrevented) actionKeys.current?.(e)
  }
  const actionKeys = useRef<ActionKeys | undefined>(undefined)
  // Sanity moves focus into a document as it opens, so its shortcuts work at once. Ours
  // stays where it was (the list row clicked, or the page): the last document pane
  // takes Inspect and Open preview from there too, but never from inside another pane,
  // a dialog or a menu. Publish and Delete only from inside the pane, as Sanity's: from a
  // list row they published or offered to delete the open document unseen.
  const shortcut = useRef(docShortcut)
  shortcut.current = docShortcut
  const lastDoc = panes.slice(index + 1).every((p) => p.kind !== 'doc')
  useEffect(() => {
    if (!lastDoc) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.ctrlKey && e.altKey)) return
      if ((e.target as Element | null)?.closest?.('.pane.doc, [role=dialog], [role=menu], [role=listbox]')) return
      if (e.code !== 'KeyI' && e.code !== 'KeyO') return
      shortcut.current(e)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lastDoc])
  // `path`: the field the URL names, for the pane's form only. The sides of Compare versions would each open its item's dialog again.
  const formBody = (o: {shown: Doc; values: Record<string, unknown>; changes: typeof changes | null; problems: Problem[]; disabled: boolean; fields: typeof formFields; unknown: boolean; path?: string}) => (
    <CommentsContext.Provider value={commentsApi}>
    <ChangesContext.Provider value={o.changes}>
    <DocIdContext.Provider value={o.shown._publishedId}>
    <DocTypeContext.Provider value={pane.type}>
    <DocProvider doc={o.shown}>
    <UrlPathContext.Provider value={o.path}>
    <WriteUrlPathContext.Provider value={writeUrlPath}>
    <EditPathContext.Provider value={onEdit}>
    <ProblemsContext.Provider value={o.problems}>
    <OpenObjectsContext.Provider value={openObjects}>
    <FormDisabledContext.Provider value={o.disabled}>
    <FreeformBodyContext.Provider value={classicBody}>
    <fieldset className="form-fields" disabled={o.disabled} title={editReason}>
      {inFieldsets(o.fields, schema?.fieldsets).map((g) => ('set' in g ? <Fieldset key={`fs:${g.set.name}`} path={`fieldset:${g.set.name}`} fieldset={g.set} fields={g.fields} values={o.values}>{g.fields.map((f) => fieldView(f, o.values))}</Fieldset> : fieldView(g, o.values)))}
      {o.unknown && <UnknownFields doc={o.shown} names={unknownFields(schema!, o.shown)} onRemove={(name) => onEdit(name, undefined)} />}
    </fieldset>
    </FreeformBodyContext.Provider>
    </FormDisabledContext.Provider>
    </OpenObjectsContext.Provider>
    </ProblemsContext.Provider>
    </EditPathContext.Provider>
    </WriteUrlPathContext.Provider>
    </UrlPathContext.Provider>
    </DocProvider>
    </DocTypeContext.Provider>
    </DocIdContext.Provider>
    </ChangesContext.Provider>
    </CommentsContext.Provider>
  )
  // J47: validation is heard when an edit changes it, with what it blocks (the
  // count, then the first field and message). Opening a doc says nothing new.
  const problemCount = useRef<number | null>(null)
  const errorsKey = JSON.stringify(errors)
  useEffect(() => {
    if (!doc) return
    const was = problemCount.current
    problemCount.current = errors.length
    if (was === null) return
    if (errors.length) {
      if (errors.length !== was || was === 0)
        announce(
          `${errors.length === 1 ? tt('1 validation error') : tt('{n} validation errors', {n: errors.length})}. ${errors[0]!.title ? `${errors[0]!.title}: ` : ''}${errors[0]!.message}. ${tt('Publishing is blocked.')}`,
        )
    } else if (was > 0) announce(tt('No validation errors'))
  }, [errorsKey, !!doc])

  // J07: the room sees this doc as where we are when it is the last pane, and the
  // field as soon as the caret enters one (inputs carry id = the field path).
  const here = useDocPresence(pane.id)
  const body = useRef<HTMLDivElement>(null)
  // Focus taken away with an element (an array item removed, a reference picked) goes back to its field.
  const [formEl, formRef] = useState<HTMLDivElement | null>(null)
  useFocusRescue(formEl)
  const isLast = index === panes.length - 1
  useEffect(() => {
    if (isLast) reportFocus(pane.id, null)
  }, [isLast, pane.id])
  // F7: the browser's own undo (Cmd+Z pressed while the focus is outside the pane, the Edit
  // menu) undoes the last field typed in, and the field would record that as a new edit:
  // the next Mod+Z then put it back. It is this document's undo instead, as Mod+Z in the pane.
  useEffect(() => {
    const root = paneRoot.current
    if (!root) return
    const onBeforeInput = (e: InputEvent) => {
      if (e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo') return
      const target = e.target as HTMLElement
      if (!target.closest('.form-fields') || target.closest('bp-paper-canvas') || lockedNow.current) return
      e.preventDefault()
      const field = undoDoc(e.inputType === 'historyUndo')
      if (field) requestAnimationFrame(() => fieldEl(paneRoot.current, field)?.focus())
    }
    root.addEventListener('beforeinput', onBeforeInput, true)
    return () => root.removeEventListener('beforeinput', onBeforeInput, true)
  }, [undoDoc])
  // Sanity's phone document: its header (the chips and buttons) scrolls away with the form while
  // the title and tabs stay. Under 600 px the form's scroll lifts the header out of view (all but
  // 1 px: Sanity's title stops 15 px under the navbar).
  useEffect(() => {
    const root = paneRoot.current
    const scroller = body.current
    if (!root || !scroller) return
    const phone = matchMedia('(max-width: 599px)')
    const header = root.querySelector<HTMLElement>(':scope > .pane-header')
    const sync = () => root.style.setProperty('--header-lift', `${phone.matches && header ? Math.min(scroller.scrollTop, header.offsetHeight - 1) : 0}px`)
    scroller.addEventListener('scroll', sync, {passive: true})
    phone.addEventListener('change', sync)
    sync()
    return () => (scroller.removeEventListener('scroll', sync), phone.removeEventListener('change', sync))
  }, [])
  // J66: the last pane's document is the Tasks sidebar's "Active Document".
  useEffect(() => {
    if (!isLast) return
    setActiveDocument({id: pane.id, type: pane.type})
    return () => setActiveDocument(null)
  }, [isLast, pane.id, pane.type])

  return (
    <section
      ref={paneRoot}
      aria-label={doc && schema ? docTitle(doc, schema, t) : t('Document')}
      className="pane doc"
      data-testid="document-pane"
      data-pane={`doc:${pane.id}`}
      data-pane-index={index}
      onInputCapture={acted}
      onPasteCapture={acted}
      onDropCapture={acted}
      onFocus={(e) => {
        // J07: the most specific path: an array item (data-presence-path) unless a
        // field inside it has its own, longer one.
        const target = e.target as HTMLElement
        const field = target.closest('.form-fields [id]')?.id
        const item = target.closest<HTMLElement>('[data-presence-path]')?.dataset.presencePath
        reportFocus(pane.id, (item && !(field?.startsWith(`${item}.`) || field?.startsWith(`${item}[`)) ? item : field) ?? null)
      }}
      onKeyDown={(e) => {
        docShortcut(e)
        // F7: the document's own undo (this editor's changes only, across fields and
        // across others' edits). A body canvas takes its own steps first; one with none
        // left lets the key through, and the document's undo goes on into the form.
        const mod = e.metaKey || e.ctrlKey
        const key = e.key.toLowerCase()
        if (mod && !e.altKey && (key === 'z' || key === 'y') && !locked && !e.defaultPrevented) {
          e.preventDefault()
          const field = undoDoc(key === 'z' && !e.shiftKey)
          if (field) requestAnimationFrame(() => fieldEl(paneRoot.current, field)?.focus())
        }
      }}
    >
      <header className="pane-header">
        <AvatarStack people={here} />
        <span className="title chips">
          {/* No published version, the doc gone, or none by this id at all (not found): Sanity's greyed Published. */}
          {draftQ.data?._hasPublished === false || draftQ.data === null || gone ? (
            <span className="chip" data-off="" aria-disabled="true" title={t('Not published')}>
              <span className="dot published" />
              <span className="chip-label">{t('Published')}</span>
            </span>
          ) : (
            <TipChip
              tip={() => {
                const at = draftQ.data?._draft ? publishedQ.data?._updatedAt : draftQ.data?._updatedAt
                return at ? t('Published {date}', {date: longDate(at, locale)}) : t('Published')
              }}
              data-selected={viewingPublished ? '' : undefined}
              data-tone="positive"
              aria-pressed={viewingPublished}
              onClick={() => navigate({href: `${base}?perspective=published`})}
            >
              <span className="dot published" />
              <span className="chip-label">{t('Published')}</span>
            </TipChip>
          )}
          <TipChip
            tip={() => (draftQ.data?._draft && draftQ.data._updatedAt ? t('Edited {date}', {date: longDate(draftQ.data._updatedAt, locale)}) : t('No unpublished edits'))}
            data-active={!viewingPublished && draftQ.data?._draft && !pristine ? '' : undefined}
            data-selected={!viewingPublished ? '' : undefined}
            aria-pressed={!viewingPublished}
            onClick={() => navigate({href: `${base}?perspective=drafts`})}
          >
            <span className="dot draft" />
            <span className="chip-label">{t('Draft')}</span>
          </TipChip>
          {/* J40: Sanity's scheduled version chip. */}
          {schedule && (
            <span className="chip" data-tone="scheduled" title={t('Scheduled to be published on {date}', {date: longDate(schedule.publishAt, locale)})}>
              <Clock />
              {t('Scheduled publish')}
              {scheduleLocked && <LockIcon />}
            </span>
          )}
        </span>
        {doc && !pristine && !gone && <DocShareMenu doc={doc} />}
        {/* Document translations (the schema's desk.translations): the language badge and the Translations menu. */}
        {doc && schema?.translations && !gone && <TranslationsMenu doc={doc} config={schema.translations} panes={panes} index={index} readOnly={viewingPublished || !!pane.rev || !paneLock.canWrite} reason={paneLock.reason} />}
        {/* Sanity shows it only when there is something to show (an info alone: a check). */}
        {!viewingPublished && (problems.length > 0 || inspecting) && (
          <button
            type="button"
            className="icon-btn validation-btn"
            aria-label={t('Validation')}
            data-tip={t('Validation')}
            aria-pressed={inspecting}
            data-problems={problems.length || undefined}
            data-level={worst(problems)}
            onClick={() => void toggleValidation()}
          >
            {worst(problems) === 'warning' ? <WarningOutline /> : worst(problems) === 'info' ? <CheckmarkCircle /> : <ErrorOutline />}
          </button>
        )}
        {/* D12: a paper's metadata (slug, description, weighted tags) beside the canvas. */}
        {doc && PAPER_TYPES.has(pane.type) && !viewingPublished && (
          <button
            ref={metaButton}
            type="button"
            className="icon-btn"
            aria-label={t('Document metadata')}
            data-tip={t('Document metadata')}
            aria-pressed={pane.inspect === 'meta'}
            onClick={() => navigate({href: withParams(panes, index, {inspect: pane.inspect === 'meta' ? undefined : 'meta'})})}
          >
            <TagIcon />
          </button>
        )}
        {doc && (
          <button
            type="button"
            className="icon-btn comments-btn"
            aria-label={t('Comments')}
            data-tip={t('Comments')}
            title={t('Comments')}
            aria-pressed={pane.inspect === 'comments'}
            onClick={() => void (pane.inspect === 'comments' ? closeInspector({inspect: undefined, rev: undefined}) : openInspector({inspect: 'comments', rev: undefined}))}
          >
            <CommentIcon />
          </button>
        )}
        {/* Sanity's Presentation: the document opens in Structure, leaving the preview (its root
            field action, before the menu, with the Structure tool's icon). */}
        {inPresentation && (
          <button type="button" className="icon-btn" aria-label={t('Open in Structure')} data-tip={t('Open in Structure')} onClick={() => toStructure(`/structure/${pane.type};${pane.id}`)}>
            <MasterDetail />
          </button>
        )}
        {doc && schema && (
          <DocHeaderMenu doc={doc} copyValues={pane.rev && view === 'classic' ? revision?.content ?? null : doc} schema={schema} readOnly={locked} onEdit={onEdit} onInspect={() => setInspectOpen(true)} onHistory={() => void openInspector({inspect: 'history'})} onIncoming={() => void openInspector({inspect: INCOMING, rev: undefined})} onCompare={comparable ? compare.open : undefined} inline={inline} onInline={compare.toggleInline} />
        )}
        {/* Sanity's Presentation: no focus mode, and a close that goes back to the page's documents. */}
        {inPresentation && (
          <PaneLink href={closeHref} className="icon-btn" aria-label={t('Close pane')} data-tip={t('Close pane')} data-testid="pane-close">
            {closeIcon}
          </PaneLink>
        )}
        {/* J42: a narrow window has no splits and no close: the back link goes back. */}
        {narrow && !inPresentation && <FocusButton index={index} />}
        {!narrow && !inPresentation && (
          <>
            {/* Sanity's: a split shows another view, so one view has no split button. */}
            {views.length > 1 && <button type="button" className="icon-btn" aria-label={t('Split pane right')} data-tip={t('Split pane right')} onClick={() => navigate({href: splitRight(panes, index)})}>
              <SplitVertical />
            </button>}
            <FocusButton index={index} />
            {split ? (
              // Like Sanity: closing one side of a split is a button, closing a pane a link.
              <button type="button" className="icon-btn" aria-label={t('Close split pane')} data-tip={t('Close split pane')} data-testid="pane-close" onClick={() => navigate({href: closeHref})}>
                {closeIcon}
              </button>
            ) : (
              // Sanity's tooltip names what this closes: the document's pane group.
              <PaneLink href={closeHref} className="icon-btn" aria-label={t('Close pane')} data-tip={t('Close pane group')} data-testid="pane-close">
                {closeIcon}
              </PaneLink>
            )}
          </>
        )}
      </header>
      {/* Sanity's document panel: a column (banners, title bar, form, footer) with the inspector beside it, under the pane header. */}
      <div className="doc-split">
      <div className="doc-column">
      {/* Sanity's banners sit right under the pane header, above the title bar and the scrolling form: always in view. */}
      <div className="pane-banners">
        {gone && <DeletedBanner type={pane.type} id={pane.id} />}
        <ReferenceBanner panes={panes} index={index} closeHref={closeHref} />
        {loggedOut && doc && (
          // J48: the session is gone — said where you are editing, with the way back.
          <div className="pane-banner" role="alert">
            <span>{t("You've been logged out. Your edits are kept here and saved once you sign in again.")}</span>
            <SignInAgain />
          </div>
        )}
        {doc && <PersonCheckBanner docId={pane.id} ruled={roleRuled(doc._type, studio.form?.conditions)} dateOf={(at) => longDate(new Date(at).toISOString(), locale)} />}
        {recovered && doc && (
          <div className="pane-banner" role="alert" data-testid="kept-edits">
            <span>
              {recovered.untold?.length ? (
                <>
                  {t('Unsaved changes to {fields} from {date} could not be put back: the text changed since. They are kept in this browser.', {fields: fieldNames(recovered.untold, fieldLabels), date: longDate(new Date(recovered.pending.at).toISOString(), locale)})}
                  {/* task-28470f0d0ace566c: the kept text itself, to copy. */}
                  <span className="kept-text" data-testid="kept-text">{recovered.fields.map(([, v]) => keptText(v)).filter(Boolean).join('\n\n')}</span>
                </>
              ) : (
                recovered.fields.length > 0 && t('Unsaved changes from {date}, kept in this browser. The document has changed since.', {date: longDate(new Date(recovered.pending.at).toISOString(), locale)})
              )}
              {recovered.gone?.length
                ? `${recovered.fields.length ? ' ' : ''}${t('Unsaved changes to {fields} from {date} cannot be put back: the schema has changed since.', {fields: recovered.gone.map((f) => fieldLabels[f.split(/[.[]/)[0]!] ?? f).join(', '), date: longDate(new Date(recovered.pending.at).toISOString(), locale)})}`
                : null}
            </span>
            <span className="pane-banner-actions">
              {recovered.fields.length > 0 && !recovered.untold?.length && (
                <button type="button" className="btn-text" onClick={() => {
                  const done = restorePending(qc, doc, recovered)
                  if (done?.refused.length) notPutBack(done.refused, recovered.pending.at, done.refused.length < recovered.fields.length)
                  // Edits whose place cannot be told stay kept, and the card stays up for them.
                  setRecovered(done?.left ?? null)
                }}>
                  {t('Restore')}
                </button>
              )}
              <button type="button" className="btn-text" onClick={() => (discardPending(recovered), setRecovered(null))}>
                {t('Discard')}
              </button>
            </span>
          </div>
        )}
        {/* J40: Sanity's paused schedule: editable, until Schedule reactivates it. */}
        {schedule && !scheduleLocked && doc && (
          <div className="pane-banner" role="note">
            <span>{t('Schedule paused while editing. Press Schedule to reactivate or pick a new date.')}</span>
          </div>
        )}
        {/* J40: as Sanity's scheduled version, the draft is locked until its schedule is paused. */}
        {scheduleLocked && doc && (
          <div className="pane-banner" data-tone="scheduled" role="note">
            <span className="pane-banner-text">
              <LockIcon />
              {t('Scheduled to be published on {date}', {date: longDate(schedule.publishAt, locale)})}
            </span>
            {canWrite && (
              <button type="button" className="btn pane-banner-primary" disabled={pausing} onClick={pause}>
                {t('Pause to edit')}
              </button>
            )}
          </div>
        )}
        {/* J49: Sanity's permission banner: no tint, the read-only icon, medium text. */}
        {editReason && doc && (
          <div className="pane-banner" data-tone="transparent" role="note">
            <ReadOnlyIcon />
            <span>{editReason}</span>
          </div>
        )}
      </div>
      <div className="doc-title-bar">
        {header}
        {/* Sanity shows the view tabs only when a document has more than one view, and none in Presentation. */}
        {views.length > 1 && !inPresentation && <div className="view-tabs" role="tablist" aria-label={t('Views')} onKeyDown={onTabListKey}>
          {views.map((v, i) => (
            <button key={v.id} ref={v.id === 'classic' ? classicTab : undefined} type="button" role="tab" aria-selected={view === v.id} tabIndex={tabStop(i, views.findIndex((w) => w.id === view))} onClick={() => navigate({href: withView(panes, index, viewParam(v.id, mode))})}>
              {v.icon}
              {v.title}
            </button>
          ))}
        </div>}
      </div>
      <div className="doc-main">
      <PresenceHints docId={pane.id} scroller={body} />
      <div className="pane-body" ref={body}>
        {/* J50: a read that fails is tried again by itself (the toast says "Trying to connect…"); after that, Retry. */}
        {isPending && !error && (
          <div className="pane-loading" aria-busy="true" data-testid="doc-loading">
            {t('Loading document…')}
          </div>
        )}
        {error &&
          !doc &&
          (boundElsewhere ? (
            <BoundDatasetCard {...boundElsewhere} />
          ) : studioTokenRefused ? (
            <RefusedTokenCard />
          ) : /→ 403\b/.test(String(error)) ? (
            // J49: a doc this editor may not read.
            <div className="pane-banner" role="alert">
              <span>{t("You don't have access to this document.")}</span>
            </div>
          ) : (
            <ReadErrorCard title={t('Could not load the document')} error={error} failures={docQ.failureCount} retrying={docQ.fetchStatus !== 'idle'} onRetry={() => void docQ.refetch()} />
          ))}
        {doc === null && !error && !viewingPublished && !deleted && (
          <div className="pane-not-found">
            {/* J02: Sanity's title, its text with our known type. */}
            <h2>{t('The document was not found')}</h2>
            <p>
              <WithCode text={t('A document with the {id} identifier could not be found.')} code={pane.id} />
            </p>
            <PaneLink className="btn" href={closeHref}>
              {t('Go back')}
            </PaneLink>
          </div>
        )}
        {!isPending && !doc && !error && viewingPublished && <p role="alert">{t('Not published.')}</p>}
        {doc && view === 'json' && <pre className="json-view">{JSON.stringify(storedValue(doc), null, 2)}</pre>}
        {doc && view === 'preview' && previewTemplate && <PreviewView template={previewTemplate} doc={doc} id={pane.id} />}
        {doc && view.startsWith('desk:') && (() => {
          const v = schema?.views?.find((x) => `desk:${x.id}` === view)
          return v ? <RelatedView view={v} id={pane.id} hrefOf={(d) => openAfter(panes, index, {kind: 'doc', id: d._publishedId, type: d._type})} selected={next?.kind === 'doc' ? next.id : undefined} /> : null
        })()}
        {/* Mounted once per doc and then only hidden: the canvas mis-places typing
            after it is mounted again in a page (task-f24549dea0618da2), and a remount costs a load. */}
        {/* A doc still being created has no block list yet (D04): the canvas waits for it. */}
        {freeform && !!doc?._rev && (view === 'freeform' || canvasSeen === pane.id) && (
          <div hidden={view !== 'freeform'}>
            {canvasReadOnly && (
              <div className="pane-banner pd-readonly" data-tone="neutral" role="note" data-testid="freeform-readonly">
                <span className="pane-banner-text">
                  <ReadOnlyIcon />
                  <span>
                    {canvasReadOnly === 'locked'
                      ? t('Read-only — the document is locked.')
                      : canvasReadOnly === 'field'
                        ? t('Read-only — this field is read-only for you.')
                        : canvasReadOnly === 'nested'
                          ? t('Read-only — a block rule locks Freeform here.')
                          : t('Read-only in Freeform.')}
                  </span>
                </span>
                <button
                  type="button"
                  className="btn"
                  onClick={openClassic}
                >
                  {t('Open in Classic')}
                </button>
              </div>
            )}
            {/* D11: the canvas is not live co-editing (decision 0004, Known limit): say so
                when someone else has this doc open. */}
            {here.length > 0 && (
              <p className="pd-hint" role="note" data-testid="coediting-hint">
                {here.length === 1
                  ? t('{name} has this document open. You see where the others are typing. Their saved changes appear when this canvas is idle. Avoid editing the same block at the same time.', {name: here[0]!.name})
                  : t('{n} others have this document open. You see where the others are typing. Their saved changes appear when this canvas is idle. Avoid editing the same block at the same time.', {n: here.length})}
              </p>
            )}
            <PortableDocEditor
              type={pane.type}
              id={pane.id}
              labels={fieldLabels}
              openDoc={(docId, docType) => navigate({href: openAfter(panes, index, {kind: 'doc', id: docId, type: docType})})}
              editable={canvasMode === 'editable'}
            />
          </div>
        )}
        {pane.rev && revQ.data === null && <p role="alert">{t("This revision can't be found. Pick another entry in the history.")}</p>}
        {doc && schema && view === 'classic' && (!pane.rev || revision) && (
          <div
            className="doc-form"
            ref={formRef}
            onBlur={() => flush(qc, pane.id)}
            onFocus={(e) => keepPathInUrl((e.target as HTMLElement).id)}
            onPointerDown={() => (userMoved.current = Date.now())}
            onKeyDown={(e) => {
              userMoved.current = Date.now()
              copyPasteKey(e)
            }}
          >
            {/* The type's name above the title, but not on a singleton: Sanity's FormHeader hides it when the doc's id is its type. */}
            {pane.id !== pane.type && <div className="kind">{schema.title}</div>}
            <h1 data-off={gone || undefined}>{gone ? t('Untitled') : <DocHeading doc={doc} schema={schema} />}</h1>
            {!revision && <LocationsBanner doc={doc} />}
            <GroupTabs schema={schema} doc={revision ? ({...doc, ...revision.content} as Doc) : doc} value={group} onChange={setGroup} problems={problems} disabled={reviewing} />
            {/* The published version is read-only: a disabled fieldset disables every control in it. */}
            {formBody({
              shown: revision ? ({...doc, ...revision.content} as Doc) : doc,
              values: revision ? revision.content : doc,
              changes,
              problems: revision ? NO_PROBLEMS : quiet ? quietProblems : steadyProblems,
              disabled: locked,
              fields: formFields.slice(0, revealed),
              unknown: !revision && revealed >= formFields.length,
              path: pane.path,
            })}
            {/* Sanity's incoming references input: the declared lists of documents that reference this one. No field, no value. */}
            {revealed >= formFields.length && <IncomingReferencesInputs schema={schema} group={group} doc={doc} panes={panes} index={index} published={viewingPublished} revision={!!revision} locked={gone || scheduleLocked} />}
          </div>
        )}
      </div>
      {pane.inspect === 'meta' && doc && PAPER_TYPES.has(pane.type) && !viewingPublished && (
        <PaperSidebar
          key={pane.id}
          doc={doc}
          published={!doc._draft || doc._hasPublished !== false}
          onEdit={onEdit}
          onClose={() => void navigate({href: withParams(panes, index, {inspect: undefined})}).then(() => metaButton.current?.focus())}
        />
      )}
      </div>
      {pane.rev
        ? <RevisionFooter type={pane.type} revisionId={pane.rev} timestamp={revision?.timestamp} onRestored={() => navigate({href: withParams(panes, index, {rev: undefined})})} />
        : viewingPublished
        ? doc && <PublishedFooter doc={doc} single={single} />
        : gone
        ? <GoneFooter type={pane.type} id={pane.id} />
        : doc && <DocFooter doc={doc} closeHref={closeHref} blocked={errors.length} validating={custom.validating} checkRules={custom.check} single={single} fixed={schemaOf(schemas, pane.type)?.fixedDocuments} onDuplicate={() => duplicate(doc)} onDuplicateGroup={groupCopyable ? () => duplicateGroup(doc) : undefined} askDelete={askDelete} askPublish={askPublish} actionKeys={actionKeys} onReview={() => void openInspector({inspect: 'review', rev: undefined})} />}
      </div>
      {inspecting && !viewingPublished && <ValidationPanel problems={problems} onPick={goTo} onClose={() => void toggleValidation()} />}
      {pane.inspect === INCOMING && <IncomingReferences id={pane.id} panes={panes} index={index} onClose={() => void closeInspector()} />}
      {pane.inspect === 'comments' && (
        <CommentsPanel
          docId={pane.id}
          docType={pane.type}
          fieldTitle={(path) => commentTrail(schema?.fields ?? [], doc, path, schemas).join(' › ')}
          focusField={commentField}
          active={commentThread}
          onSelect={setCommentThread}
          onGoToField={(path) => goTo({path, group: (schema?.fields.find((f) => f.name === path.split('.')[0]) as {group?: string} | undefined)?.group})}
          onClose={() => (setCommentThread(undefined), void closeInspector())}
        />
      )}
      {(pane.inspect === 'history' || pane.inspect === 'review') && (
        <HistoryPanel
          type={pane.type}
          id={pane.id}
          tab={pane.inspect}
          onTab={(tab) => navigate({href: withParams(panes, index, {inspect: tab, rev: undefined})})}
          review={
            draftQ.data && reviewSchema && (
              <ReviewChanges
                schema={reviewSchema}
                draft={draftQ.data}
                published={publishedQ.data}
                onRevert={(changes) => changes.forEach((c) => onEdit(c.field.name, c.before))}
              />
            )
          }
          selected={pane.rev}
          onPick={(e) => navigate({href: withParams(panes, index, {rev: e?.revision.id})})}
          onClose={() => void closeInspector({inspect: undefined, rev: undefined})}
        />
      )}
      </div>
      {/* J68: one dialog per document, not one per split sibling. */}
      {compare.isOpen && comparable && !pane.sibling && doc && schema && publishedQ.data && (
        <CompareVersions
          onClose={compare.close}
          published={
            <>
              <LocationsBanner doc={publishedQ.data} />
              <GroupTabs schema={schema} doc={publishedQ.data} value={group} onChange={setGroup} problems={NO_PROBLEMS} disabled={reviewing} />
              {formBody({shown: publishedQ.data, values: publishedQ.data, changes: null, problems: NO_PROBLEMS, disabled: true, fields: formFields, unknown: false})}
            </>
          }
          draft={
            <>
              <LocationsBanner doc={doc} />
              <GroupTabs schema={schema} doc={doc} value={group} onChange={setGroup} problems={problems} disabled={reviewing} />
              {formBody({shown: doc, values: doc, changes: {...changes, inline: true}, problems: quiet ? quietProblems : steadyProblems, disabled: !canWrite || scheduleLocked, fields: formFields, unknown: false})}
            </>
          }
        />
      )}
      {inspectOpen && doc && schema && <InspectDialog doc={doc} title={docTitle(doc, schema, t)} onClose={() => setInspectOpen(false)} />}
    </section>
  )
}

/** The document's title over its form; a title path through a reference ("author.name", J56) reads its target. */
function DocHeading({doc, schema}: {doc: Doc; schema: Schema}) {
  const t = useT()
  const titleRefs = useTitleRefs(doc)
  return <>{docTitle(doc, schema, t, titleRefs)}</>
}

/** Sanity's validation inspector: every problem, click one to go to its field. */
function ValidationPanel({problems, onPick, onClose}: {problems: Problem[]; onPick: (p: Problem) => void; onClose: () => void}) {
  const t = useT()
  return (
    <aside className="inspector validation" aria-label={t('Validation')}>
      <header>
        <h2>{t('Validation')}</h2>
        <button type="button" className="icon-btn" aria-label={t('Close validation')} data-tip={t('Close validation')} onClick={onClose}>
          <CloseIcon />
        </button>
      </header>
      {problems.length === 0 ? (
        <p className="muted">{t('No validation errors')}</p>
      ) : (
        <ul className="problems">
          {/* One row each, even for problems with the same path and message. */}
          {problems.map((p, i) => (
            <li key={`${p.path} ${p.message} ${i}`}>
              <button type="button" className="problem" data-level={p.level} onClick={() => onPick(p)}>
                <LevelIcon level={p.level} label="" />
                <span>
                  {/* A document rule's problem is its message alone, as Sanity's. */}
                  {p.title && (
                    <strong>
                      {p.parents?.map((parent) => (
                        <span key={parent} className="problem-parent">
                          {parent} <span className="problem-slash">/</span>{' '}
                        </span>
                      ))}
                      {p.title}
                    </strong>
                  )}
                  <span>{p.message}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  )
}

/**
 * Sanity's field-group tabs: "All fields" + one per group. Arrow keys move between
 * tabs (roving tabindex), Enter/Space or a click selects. No groups, no tabs. In a
 * pane under 360 px (Presentation's panel) they are a select instead, as Sanity's
 * (its ElementQuery: `data-eq-max~='0'` shows the Select); CSS picks which.
 */
/** The word for a group's worst problem in the select (Sanity's field-group-tabs.validation-*). */
const LEVEL_WORD = {error: 'error', warning: 'warning', info: 'info'} as const

function GroupTabs({schema, doc, value, onChange, problems, disabled}: {schema: Schema; doc: Record<string, unknown>; value: string; onChange: (g: string) => void; problems: Problem[]; disabled?: boolean}) {
  const t = useT()
  const user = useCurrentUser()
  if (!schema.groups?.length) return null
  // A field hidden by its condition or the studio config's callback (a role) shows no tab (Sanity's visibleGroups).
  const hidden = (f: Field) => fieldState(schema.name, f, doc, user, studio.form?.conditions).hidden
  const tabs = [{name: '', title: t('All fields')}, ...schema.groups.filter((g) => groupShows(schema.fields, g.name, doc, hidden, g))]
  return (
    <div className="group-tabs-root">
      <span className="select-box group-select">
        <select className="input" aria-label={t('Field groups')} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          {tabs.map((g) => {
            // Sanity's select names a group's worst problem after its title: "Meta (info)".
            const level = worst(problems.filter((p) => !g.name || p.group === g.name))
            return (
              <option key={g.name} value={g.name}>
                {g.title ?? g.name}
                {level && ` (${t(LEVEL_WORD[level])})`}
              </option>
            )
          })}
        </select>
        <ChevronDown />
      </span>
      <div
        className="group-tabs"
        role="tablist"
        aria-label={t('Field groups')}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
          const btns = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]')]
          const i = btns.indexOf(document.activeElement as HTMLButtonElement)
          btns[(i + (e.key === 'ArrowRight' ? 1 : btns.length - 1)) % btns.length]?.focus()
          e.preventDefault()
        }}
      >
        {tabs.map((g) => (
          <button
            key={g.name}
            type="button"
            role="tab"
            id={`group-tab-${g.name || 'all-fields'}`}
            aria-selected={value === g.name}
            tabIndex={value === g.name ? 0 : -1}
            // Reviewing, as Sanity's: the shown tab (All fields) stays live and takes focus; the rest wait.
            disabled={disabled && value !== g.name}
            onClick={() => onChange(g.name)}
          >
            {/* A group's `icon` (a Sanity icon name) before its title, as Sanity's tabs. */}
            <GroupIcon name={(g as {icon?: unknown}).icon} />
            {g.title ?? g.name}
            {/* The most serious level in the group, like Sanity's tab icons. */}
            {(() => {
              const level = worst(problems.filter((p) => !g.name || p.group === g.name))
              return level && <LevelIcon level={level} label={level === 'error' ? t('has validation errors') : level === 'warning' ? t('has validation warnings') : t('has validation info')} />
            })()}
          </button>
        ))}
      </div>
    </div>
  )
}

/** A translated sentence with one `{id}` set as code. */
function WithCode({text, code}: {text: string; code: string}) {
  const [before, after = ''] = text.split('{id}')
  return (
    <>
      {before}
      <code>{code}</code>
      {after}
    </>
  )
}

/** `single` (B13): a singleton keeps Publish, Discard changes and (in History) Restore only. */
type ActionKeys = (e: KeyEvent & {preventDefault: () => void}) => void

function DocFooter({doc, closeHref, blocked, validating = false, checkRules, single, fixed, onDuplicate, onDuplicateGroup, askDelete, askPublish, actionKeys, onReview}: {doc: Doc; closeHref: string; blocked: number; validating?: boolean; checkRules?: () => Promise<Problem[]>; single: boolean; fixed?: string[]; onDuplicate: () => void; onDuplicateGroup?: () => void; askDelete: number; askPublish: number; actionKeys: RefObject<ActionKeys | undefined>; onReview: () => void}) {
  const actionsButton = useRef<HTMLButtonElement>(null)
  const t = useT()
  const locale = useLocale()
  const zone = useZone()
  const qc = useQueryClient()
  const {state, error: reason, retry} = useSaveState(doc._publishedId)
  const error = reason === undefined ? undefined : messageText(reason, t)
  const {canWrite, canPublish, editReason, publishReason, createReason, unpublishReason, deletePublishedReason} = useCanWrite()
  // A Contributor deletes a draft only: deleting a published document unpublishes it.
  const deleteReason = doc._hasPublished !== false && !canPublish ? deletePublishedReason : editReason
  const canDelete = canWrite && !(doc._hasPublished !== false && !canPublish)
  // A fixed set of documents (lib/fixed-documents.ts): no Duplicate, and no Delete of a listed one.
  const copyable = !single && offers(fixed, 'duplicate', doc._publishedId)
  const deletable = !single && offers(fixed, 'delete', doc._publishedId)
  // "Publishing…", then "Published" with a check for a moment (lib/publish-phase.ts). Only while
  // the draft is gone, as Sanity's: the next edit (or one typed during the publish) ends it.
  const phase = useSyncExternalStore(publishes.subscribe, () => publishes.phase(doc._publishedId), () => 'idle' as const)
  useEffect(() => void (phase === 'published' && doc._draft && publishes.edited(doc._publishedId)), [phase, doc._draft])
  const [menu, setMenu] = useState(false)
  const closeMenu = useCallback(() => setMenu(false), [])
  const [deleting, setDeleting] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const [scheduling, setScheduling] = useState(false)
  const [unscheduling, setUnscheduling] = useState(false)
  const [rescheduling, setRescheduling] = useState(false)
  const [unpublishing, setUnpublishing] = useState(false)
  // I6014: the review dialog (lib/publish-review.ts), open for Publish, Schedule publish (at its
  // time) or a scheduled draft's Publish now. Each publishes or schedules only its confirmed review.
  const [reviewing, setReviewing] = useState<{kind: 'publish'} | {kind: 'schedule'; publishAt: string} | {kind: 'publishNow'} | null>(null)
  const user = useCurrentUser()
  const checkingRules = useRef(false)
  // The custom rules on the form as it is first (and any Promise of theirs): an error stops it,
  // said in the form. The review itself is then checked again on exactly the revision reviewed.
  const askReview = async (open: NonNullable<typeof reviewing> = {kind: 'publish'}) => {
    if (checkingRules.current || reviewing) return
    checkingRules.current = true
    try {
      if (!(await checkRules?.())?.some((p) => p.level === 'error')) setReviewing(open)
    } finally {
      checkingRules.current = false
    }
  }
  // Barkpark's review, offered only once the revision it reviewed passes Publish's checks (slugs, rules).
  const checked = () => checkedReview(qc, doc, user, documentJudge(qc, tt), tt)
  // J65: a plugin action that asks first or shows its own dialog (its `dialog`), while open.
  const [confirming, setConfirming] = useState<ReturnType<typeof actionMenuItem>>()
  const scheduleQ = useQuery(scheduleQuery(doc._publishedId, doc._type))
  const schedule = scheduleQ.data?.schedule ?? null
  const paused = schedule?.status === 'paused'
  // J40: the studio config's actions write the draft, which a schedule locks until Pause to edit.
  const actionLock = paneWriteLock({canWrite, editReason, scheduled: schedule?.status === 'scheduled'}, t)
  // The menu's built-in actions, in Sanity's order, each disabled with its reason (lib/footer-actions.ts).
  // The studio config's resolver may drop built-ins for this type (Sanity's `(prev, context)`).
  const resolved = resolveDocumentActions(studio.document?.actions, {schemaType: doc._type, documentId: doc._publishedId})
  const items = footerActions(doc, {canWrite, canPublish, canDelete, editReason, publishReason, createReason, unpublishReason, deleteReason}, {unsaved: isPristine(doc, state), single, copyable, deletable, duplicateGroup: !!onDuplicateGroup, schedulable: !!scheduleQ.data?.supported, schedule: schedule ? {paused} : undefined, blocked}, t).filter((a) => resolved.builtIns.has(a.id))
  const MENU: Record<Exclude<FooterActionId, 'delete'>, {icon: ReactNode; label: string; run: () => void; danger?: boolean}> = {
    schedule: {icon: <Calendar />, label: t('Schedule publish'), run: () => setScheduling(true)},
    duplicate: {icon: <Copy />, label: t('Duplicate'), run: onDuplicate},
    duplicateGroup: {icon: <Copy />, label: t('Duplicate with translations'), run: () => onDuplicateGroup?.()},
    // J40: Sanity's "Publish now" on a scheduled draft: published at once, the schedule dropped
    // (I6014: only once its review is confirmed; the schedule stays until then).
    publishNow: {icon: <PublishIcon />, label: t('Publish now'), run: () => void askReview({kind: 'publishNow'}).catch((e: Error) => failedPublish(e))},
    editSchedule: {icon: <Calendar />, label: t('Edit schedule'), run: () => setRescheduling(true)},
    deleteSchedule: {icon: <Trash />, label: t('Delete schedule'), run: () => setUnscheduling(true), danger: true},
    unpublish: {icon: <UnpublishIcon />, label: t('Unpublish'), run: () => setUnpublishing(true), danger: true},
    discardChanges: {icon: <Reset />, label: t('Discard changes'), run: () => setDiscarding(true), danger: true},
  }
  const del = items.find((a) => a.id === 'delete')
  // Duplicate keeps the focus (a singleton's Discard changes). Delete, with its shortcut, is last.
  const menuItems = items.flatMap((a) => (a.id === 'delete' ? [] : [{...a, id: a.id}])).map((a) => (
    <button key={a.id} type="button" role="menuitem" className={MENU[a.id].danger ? 'menu-item danger' : 'menu-item'} autoFocus={a.id === 'duplicate' || (single && a.id === 'discardChanges')} disabled={a.disabled} title={a.reason} onClick={() => (setMenu(false), MENU[a.id].run())}>
      <span className="menu-icon-text">
        {MENU[a.id].icon} {MENU[a.id].label}
      </span>
    </button>
  ))
  // An action's set is the action's code, not an edit by hand: the document lock only (lib/doc-lock.ts).
  // Refused all the same (the lock came after the click): said, so the action is not taken to have done it.
  const set = (field: string, value: unknown) => {
    const result = setByAction(qc, doc, field, value)
    if (result !== false) return true
    const said = afterWrite(result, '', {locked: true, reason: actionLock.reason}, tt)
    if (said) toast({key: `action-refused:${doc._publishedId}`, ...said})
    return false
  }
  const actions = resolved.custom.flatMap((action) => action({doc, set, onComplete: () => setConfirming(undefined)}) ?? [])
  // An action's `shortcut` does what its menu item's click does. A disabled one takes the key and does nothing, as Sanity's.
  useEffect(() => {
    actionKeys.current = (e) => {
      const action = actions.find((a) => a.shortcut && matchesHotkey(a.shortcut, e))
      if (!action) return
      e.preventDefault()
      const item = actionMenuItem(action, actionLock.canWrite, actionLock.reason)
      if (item.disabled) return
      setMenu(false)
      if (item.confirm || item.modal) setConfirming(item)
      else action.onHandle()
    }
    return () => void (actionKeys.current = undefined)
  })
  const schemaActions = useSchemaActions(doc, () => setMenu(false), menu)
  const alt = useAltName()
  // J13: blocked by errors, Sanity's tooltip says why (a role's limit stays the button's title,
  // as on the studio's other buttons). Offline, it says that (task-078de3e8f3aed739).
  const publishTip = useTip(() =>
    publishReason ? null : state === 'offline' ? <span className="tip-text">{t('You are offline. Publishing will be available when you are back online.')}</span> : blocked ? <span className="tip-text">{t('There are validation errors that need to be fixed before this document can be published')}</span> : validating ? <span className="tip-text">{t('Validating…')}</span> : doc._draft && !isPristine(doc, state) ? (
      <Keys keys={['Ctrl', alt, 'P']} />
    ) : doc._hasPublished !== false && doc._updatedAt ? (
      t('Published {ago}', {ago: ago(doc._updatedAt, locale, undefined, zone)})
    ) : (
      t('No unpublished changes')
    ),
  )
  // J28: Sanity's Delete shortcut (Ctrl+Alt+D) asks here.
  useEffect(() => {
    if (askDelete && del && !del.disabled) setDeleting(true)
  }, [askDelete])
  // Ctrl+Alt+P (the pane checked what the button checks): the same review.
  // Never over a review already open: a press inside Schedule or Publish now's review would replace it.
  useReviewShortcut(askPublish, reviewing !== null, canPublish, () => void askReview().catch((e: Error) => failedPublish(e)))
  // J04: Sanity says "Saved" for about 3 s after a save, then "Edited N ago" (a
  // draft opened later says "Edited" at once). The clock's 30 s tick keeps "ago" current,
  // and the hydrating render reads the server's time (lib/now.ts).
  const [justSaved, setJustSaved] = useState(false)
  const now = useNow()
  const was = useRef(state)
  useEffect(() => {
    const before = was.current
    was.current = state
    if (state !== 'saved' || before === 'saved') return
    setJustSaved(true)
    const timer = setTimeout(() => setJustSaved(false), 3000)
    return () => clearTimeout(timer)
  }, [state])
  const saved = state !== 'refused' && !(state in STATE_LABELS) && !isPristine(doc, state) && !!doc._draft && (justSaved || !doc._updatedAt)
  // "Last published …" / "Edited …": Sanity puts who did it beside the words.
  const wantsActor = state !== 'refused' && !(state in STATE_LABELS) && !isPristine(doc, state) && !saved
  const actor = useLastActor(doc, wantsActor)
  const actorPending = useActorPending(doc, wantsActor)
  const label =
    state === 'refused'
      ? t('Not saved: {reason}', {reason: error ?? t('Barkpark refused the change')})
      : state in STATE_LABELS
        ? t(STATE_LABELS[state]!)
        : isPristine(doc, state)
          ? ''
          : !doc._draft
            ? t('Last published {ago}', {ago: ago(doc._updatedAt, locale, now, zone)})
            : saved
              ? t('Saved')
              : t('Edited {ago}', {ago: ago(doc._updatedAt, locale, now, zone)})
  // What a screen reader hears (task-439d714d1ef00cec): only a change of state, once, as
  // Sanity's (which says nothing on save or idle). The label above is a relative time
  // ("Edited 7 min. ago") that the clock rewrites every minute, beside the editor's initial:
  // in the live region it was read out unasked, "B Edited 8 min. ago".
  const spoken = state === 'refused' ? label : state in STATE_LABELS ? t(STATE_LABELS[state]!) : saved ? t('Saved') : ''
  return (
    <footer className="doc-footer">
      {/* Sanity's status bar: the status and the badges wrap as one group (a narrow pane puts the
          badges on a second row), the actions stay on the first. */}
      <div className="doc-footer-status">
        {/* Sanity's status is a button: it opens History on Review changes (the keyboard reaches it too). */}
        <button type="button" className="save-state-btn" aria-label={label || undefined} onClick={onReview} disabled={!label}>
          <span className="save-state" data-state={state} data-saved={saved || undefined} title={error}>
            {/* Sanity's marks: a check once saved, a turning arrow while saving. */}
            {saved ? <CheckmarkCircle /> : state === 'saving' ? <SyncIcon /> : <FooterActor actor={actor} pending={actorPending} />}
            <span className="save-state-text">{label}</span>
          </span>
        </button>
        <span className="sr-only" role="status">
          {spoken}
        </span>
        {state === 'signedOut' && (
          <SignInAgain />
        )}
        {/* A save that stopped with a Retry (too large): the person tries again once content is out. */}
        {state === 'refused' && retry && (
          <button type="button" className="btn" onClick={() => retrySave(qc, doc._publishedId)}>
            {t('Retry')}
          </button>
        )}
        <DocBadges doc={doc} />
      </div>
      {/* Sanity's tooltip: the shortcut while there is something to publish, else when it was published. */}
      {/* J40: a paused schedule's footer offers Schedule, as Sanity's: the same time or a new one. */}
      {paused ? (
        <button type="button" className="publish" disabled={!canPublish} title={publishReason} onClick={() => setScheduling(true)}>
          <Clock />
          {t('Schedule publish')}
        </button>
      ) : (
      <>
      <span className="publish-tip" {...(publishReason ? {} : publishTip.anchor)}>
      <button
        type="button"
        className="publish"
        disabled={!canPublishNow({canPublish, phase, paused}) || !doc._draft || isPristine(doc, state) || (state !== 'saved' && state !== 'saving') || blocked > 0 || validating}
        aria-busy={validating || undefined}
        title={publishReason}
        aria-keyshortcuts="Control+Alt+P"
        onClick={async (e) => {
          // The button disables itself now, which drops keyboard focus on the page; it
          // goes to "…" beside it instead, in the same footer.
          if (document.activeElement === e.currentTarget) actionsButton.current?.focus()
          // I6014: Publish shows the full review first; only its confirmation publishes.
          try {
            await askReview()
          } catch (e) {
            failedPublish(e as Error)
          }
        }}
      >
        {phase === 'published' ? <Check /> : <PublishIcon />}
        {phase === 'publishing' ? t('Publishing…') : phase === 'published' ? t('Published') : t('Publish')}
      </button>
      {publishTip.tip}
      </span>
      </>
      )}
      {(items.length > 0 || actions.length > 0) && <div className="menu-wrap">
        <button ref={actionsButton} type="button" className="icon-btn" aria-label={t('Open document actions')} data-tip={t('Document actions')} aria-haspopup="menu" aria-expanded={menu} onPointerEnter={schemaActions.prefetch} onFocus={schemaActions.prefetch} onClick={() => setMenu((m) => !m)}>
          <Ellipsis />
        </button>
        {menu && (
          <AnchoredLayer anchor={actionsButton} className="doc-menu-layer" onClose={closeMenu}>
          <MenuPopover className="popover menu up" onClose={closeMenu}>
            {menuItems}
            {/* J65: the studio config's actions, after Sanity's built-in ones and before Delete. */}
            {actions.map((action) => {
              const item = actionMenuItem(action, actionLock.canWrite, actionLock.reason)
              return (
                <button key={item.label} type="button" role="menuitem" className={item.className} disabled={item.disabled} title={item.title} onClick={() => (setMenu(false), item.confirm || item.modal ? setConfirming(item) : action.onHandle())}>
                  {item.label}
                  {item.keys && <Keys keys={item.keys} />}
                </button>
              )
            })}
            {/* B10: the schema's own actions (a plugin's), as LiveView lists them last. */}
            {schemaActions.items}
            {del && (
              <button type="button" role="menuitem" className="menu-item danger" aria-keyshortcuts="Control+Alt+D" disabled={del.disabled} title={del.reason} onClick={() => (setMenu(false), setDeleting(true))}>
                <span className="menu-icon-text">
                  <Trash /> {t('Delete')}
                </span>
                <Keys keys={['Ctrl', alt, 'D']} />
              </button>
            )}
          </MenuPopover>
          </AnchoredLayer>
        )}
      </div>}
      {deleting && <DeleteDialog doc={doc} closeHref={closeHref} onClose={() => setDeleting(false)} />}
      {reviewing && (
        <PublishReviewDialog
          title={previewTitle(doc, schemaOf(qc.getQueryData<Schema[]>(schemasQuery.queryKey) ?? [], doc._type), t)}
          {...(reviewing.kind === 'schedule'
            ? {heading: t('Review and schedule “{title}”', {title: previewTitle(doc, schemaOf(qc.getQueryData<Schema[]>(schemasQuery.queryKey) ?? [], doc._type), t)}), action: t('Schedule this version'), busyAction: t('Scheduling…')}
            : reviewing.kind === 'publishNow'
              ? {heading: t('Publish draft now')}
              : {})}
          canPublish={canPublish}
          labelOf={(path) => (path === TITLE_PATH ? t('Document title') : (fieldTitle(schemaOf(qc.getQueryData<Schema[]>(schemasQuery.queryKey) ?? [], doc._type)?.fields ?? [], path) ?? path))}
          prepare={checked}
          refresh={checked}
          confirm={async (review) => {
            if (reviewing.kind === 'schedule') return scheduleReviewed(qc, doc, review, reviewing.publishAt)
            if (reviewing.kind === 'publishNow') {
              if (!schedule) throw new Error(tt('Could not change the schedule'))
              return void (await publishes.track(doc._publishedId, async () => (await publishScheduledNow(qc, doc, schedule, review), true)))
            }
            await publishes.track(doc._publishedId, async () => (await publishReviewed(qc, review), true))
            toast({tone: 'positive', title: named(qc, qc.getQueryData<Doc>(['doc', doc._publishedId]) ?? doc, tt('was published'))})
          }}
          onClose={() => setReviewing(null)}
        />
      )}
      {/* B07: who refers to it is listed before it goes, as the Published footer's. */}
      {unpublishing && <UnpublishDialog docs={[doc]} run={() => unpublish(qc, doc).then(() => toast({tone: 'positive', title: named(qc, doc, tt('was unpublished. A draft has been created from the latest published revision.'))}))} onClose={() => setUnpublishing(false)} />}
      {schemaActions.dialog}
      {scheduling && (
        <ScheduleDialog
          initial={paused && schedule ? new Date(schedule.publishAt) : undefined}
          run={async (publishAt) => {
            // A paused schedule resumes with the consent it was scheduled with (Barkpark checks it when it runs).
            if (paused && schedule) {
              await resumeSchedule({data: {scheduleId: schedule._id, publishAt}})
              toast({tone: 'positive', title: tt('Scheduled draft successfully')})
              await qc.invalidateQueries({queryKey: ['schedule', doc._publishedId]})
              return
            }
            // I6014: a new schedule is the full review's, confirmed: the time is picked, then the review shown.
            await askReview({kind: 'schedule', publishAt})
          }}
          onClose={() => setScheduling(false)}
        />
      )}
      {rescheduling && schedule && <ScheduleDialog initial={new Date(schedule.publishAt)} run={(publishAt) => editSchedule(qc, doc, schedule, publishAt)} onClose={() => setRescheduling(false)} />}
      {unscheduling && schedule && (
        <ConfirmDialog
          title={t('Delete scheduled draft')}
          body={t('Delete this scheduled draft? Your draft is already up to date.')}
          action={t('Yes, delete schedule')}
          run={() => deleteSchedule(qc, doc, schedule)}
          onClose={() => setUnscheduling(false)}
        />
      )}
      {confirming?.confirm && (
        <ConfirmDialog
          title={confirming.label}
          body={confirming.confirm.message}
          action={confirming.confirm.action ?? t('Confirm')}
          cancel={confirming.confirm.cancel}
          tone={confirming.confirm.tone}
          run={confirming.confirm.run}
          onClose={() => (confirming.confirm?.close(), setConfirming(undefined))}
        />
      )}
      {confirming?.modal && <ActionModal title={confirming.label} header={confirming.modal.header} content={confirming.modal.content} footer={confirming.modal.footer} onClose={() => (confirming.modal?.close(), setConfirming(undefined))} />}
      {discarding && (
        <ConfirmDialog
          title={t('Discard changes?')}
          body={t('Are you sure you want to discard all changes since last published?')}
          action={t('Discard changes')}
          run={() => discardDraft(qc, doc).then(() => toast({title: tt('All changes has now been discarded. The discarded draft can still be recovered from history')}))}
          onClose={() => setDiscarding(false)}
        />
      )}
    </footer>
  )
}

// J04: Sanity's toast after each lifecycle action, the document's name in bold.
const named = (qc: QueryClient, doc: Doc, rest: string) => (
  <>
    <strong>{previewTitle(doc, schemaOf(qc.getQueryData<Schema[]>(schemasQuery.queryKey) ?? [], doc._type), tt)}</strong> {rest}
  </>
)

/** J65: the studio config's badges, beside the save state, Sanity's colors. */
/**
 * J40: the document's pending scheduled publish, if any. While one waits it is read
 * every 30 s and again when the draft changes (the scheduled publish lands as a new
 * revision), so the chip goes once Barkpark has published it. With none waiting, a new
 * revision cannot bring one (scheduling goes through this pane's own actions, which read
 * it again): five editors typing made every tab read it on every keystroke's frame.
 */
/** The doc's schedule: null without one, undefined while that is not known (loading, or unreadable). */
function useSchedule(id: string, type: string, rev: string | undefined): Schedule | null | undefined {
  const qc = useQueryClient()
  const q = useQuery({...scheduleQuery(id, type), refetchInterval: (q) => (q.state.data?.schedule ? 30_000 : false)})
  const pending = !!q.data?.schedule
  useEffect(() => void (pending && qc.invalidateQueries({queryKey: ['schedule', id]})), [rev])
  // A failed read stays unknown (undefined), so kept edits are not put back on a guess.
  return scheduleOf(q)
}

function DocBadges({doc}: {doc: Doc}) {
  const badges = resolveDocumentBadges(studio.document?.badges, {schemaType: doc._type, documentId: doc._publishedId}).flatMap((badge) => badge(doc) ?? [])
  if (!badges.length) return null
  return (
    <span className="doc-badges">
      {badges.map((b) => (
        <span key={b.label} className="doc-badge" data-color={b.color ?? 'default'} title={b.title}>
          {b.label}
        </span>
      ))}
    </span>
  )
}

/** Who wrote what the footer dates: the last publish, or the draft's last edit (none for a service token). */
function useLastActor(doc: Doc, enabled: boolean) {
  const {data} = useQuery({...historyQuery(doc._type, doc._publishedId), enabled})
  return enabled ? data?.find((r) => (doc._draft ? r.status === 'draft' : r.action === 'publish'))?.actor : undefined
}
/** Whether the footer's avatar is still on its way (the history is loading): its box is held meanwhile. */
function useActorPending(doc: Doc, enabled: boolean) {
  const {isPending} = useQuery({...historyQuery(doc._type, doc._publishedId), enabled})
  return enabled && isPending
}
/** Who did it, beside the footer's words; while the history loads, an empty avatar-sized box (holding a space, so its
 *  baseline is the avatar's), so the words never move (J21 F2). */
const FooterActor = ({actor, pending}: {actor?: string; pending: boolean}) => (actor ? <ActorAvatar actor={actor} /> : pending ? <span className="p-avatar actor-slot" aria-hidden="true">{'\u00a0'}</span> : null)

/** The Published perspective: read-only, and the way to take a document down. */
/** J32: a deleted doc's footer, as Sanity's: who deleted it and when, Publish off. */
function GoneFooter({type, id}: {type: string; id: string}) {
  const t = useT()
  const locale = useLocale()
  const zone = useZone()
  const now = useNow()
  const {data: revisions} = useQuery(historyQuery(type, id))
  const removal = revisions?.[0]?.action === 'delete' ? revisions[0] : undefined
  return (
    <footer className="doc-footer">
      <div className="doc-footer-status">
        <span className="save-state" role="status">
          <FooterActor actor={removal?.actor} pending={!revisions} />
          <span className="save-state-text">{removal && t('Deleted {ago}', {ago: ago(removal.timestamp, locale, now, zone)})}</span>
        </span>
      </div>
      <button type="button" className="publish" disabled>
        <PublishIcon />
        {t('Publish')}
      </button>
    </footer>
  )
}

function PublishedFooter({doc, single}: {doc: Doc; single: boolean}) {
  const t = useT()
  const locale = useLocale()
  const zone = useZone()
  const now = useNow()
  const qc = useQueryClient()
  const [confirm, setConfirm] = useState(false)
  const {canPublish, unpublishReason} = useCanWrite()
  // After an unpublish the dialog's opener (Unpublish) is disabled, so focus fell to the page and
  // on into the read-only body: it goes to the pane's document actions instead, where the
  // keyboard can go on (the dialog pattern's "back where it started", the opener gone).
  const footer = useRef<HTMLElement>(null)
  const done = useRef(false)
  const closed = () => {
    setConfirm(false)
    if (!done.current) return
    done.current = false
    requestAnimationFrame(() => footer.current?.closest('section.pane')?.querySelector<HTMLElement>('[data-doc-actions]')?.focus())
  }
  // J04: no published version (the pane's stub): Sanity's "Unpublished just now", from the
  // history, when an unpublish was the last publish-or-unpublish; else nothing.
  const none = !doc._rev
  const actor = useLastActor(doc, !none)
  const actorPending = useActorPending(doc, true)
  const {data: revisions} = useQuery({...historyQuery(doc._type, doc._publishedId), enabled: none})
  const last = none ? revisions?.find((r) => r.action === 'publish' || r.action === 'unpublish') : undefined
  const gone = last?.action === 'unpublish' ? last : undefined
  const run = () =>
    unpublish(qc, doc).then(() => ((done.current = true), toast({tone: 'positive', title: named(qc, doc, tt('was unpublished. A draft has been created from the latest published revision.'))})))
  return (
    <footer className="doc-footer" ref={footer}>
      <div className="doc-footer-status">
        <span className="save-state" role="status">
          <FooterActor actor={none ? gone?.actor : actor} pending={actorPending} />
          <span className="save-state-text">{none ? gone && t('Unpublished {ago}', {ago: ago(gone.timestamp, locale, now, zone)}) : t('Last published {ago}', {ago: ago(doc._updatedAt, locale, now, zone)})}</span>
        </span>
        <DocBadges doc={doc} />
      </div>
      {/* B13: a singleton is never unpublished (it keeps Publish, Discard and Restore). */}
      {!single && (
        <button type="button" className="publish danger" disabled={!canPublish || none} title={unpublishReason} onClick={() => setConfirm(true)}>
          <UnpublishIcon />
          {t('Unpublish')}
        </button>
      )}
      {/* B07: who refers to it is listed before it goes. */}
      {confirm && <UnpublishDialog docs={[doc]} run={run} onClose={closed} />}
    </footer>
  )
}

/** A Sanity-style confirm over the pane: Cancel (focused) or the red action. Failures show inline. */
export type {Doc, Schema}

// J14: which collapsible objects are open while the doc stays open (switching group
// tabs keeps them). Like Sanity's, opening the doc again starts from the schema's defaults.
function useOpenObjects(docId: string) {
  const [version, bump] = useState(0)
  const byDoc = useRef<{id: string; open: Map<string, boolean>}>({id: docId, open: new Map()})
  if (byDoc.current.id !== docId) byDoc.current = {id: docId, open: new Map()}
  const state = byDoc.current.open
  const toggle = useCallback((path: string, value: boolean) => {
    if (state.get(path) === value) return
    state.set(path, value)
    bump((n) => n + 1)
  }, [state])
  // Publish a fresh context value when the map changes so fold readers render again.
  return useMemo(
    () => ({
      isOpen: (path: string, byDefault: boolean) => state.get(path) ?? byDefault,
      toggle,
    }),
    [state, toggle, version],
  )
}

/** A new doc that is still only in this tab: created on its first edit (J18). */
const isPristine = (doc: Doc | null | undefined, state: string) => !!doc && doc._rev === '' && doc._hasPublished === false && state === 'saved'

/** "Oct 8, 2026, 12:16 PM", as Sanity's header chips date a version (in Norwegian "8. okt. 2026, 12:16"). */
const longDate = (iso: string, locale: Locale) => new Date(iso).toLocaleString(intlTag(locale), {month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'})

/** The footer's save states that are only words. */
const STATE_LABELS: Record<string, string> = {
  saving: 'Saving…',
  stalled: 'Saving is taking longer than usual…',
  offline: 'Offline — not saving. Your edits are kept here.',
  recovering: 'Back online — saving your edits…',
  error: 'Not saved — retrying',
  signedOut: "You've been logged out — not saving. Sign in to save your edits.",
}

/** A header chip (Published / Draft) with Sanity's dated tooltip (J56). */
function TipChip({tip: content, children, ...rest}: {tip: () => string} & React.ButtonHTMLAttributes<HTMLButtonElement> & Record<`data-${string}`, string | undefined>) {
  const {anchor, tip} = useTip(content)
  return (
    <button type="button" className="chip" {...rest} {...anchor}>
      {children}
      {tip}
    </button>
  )
}

/**
 * J29, Sanity's form hotkeys: Cmd/Ctrl+C or V on focus that isn't a native control (an
 * array row, an object or image's buttons) copies or pastes that field or item. Inputs,
 * switches and selects keep the browser's own behaviour, and so does a text selection.
 */
function copyPasteKey(e: React.KeyboardEvent) {
  const key = e.key.toLowerCase()
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || (key !== 'c' && key !== 'v')) return
  const target = e.target as HTMLElement
  if (target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return
  // Nothing pastes into a read-only form (Published, a revision): no write, no "pasted" toast.
  if (key === 'v' && target.closest('fieldset:disabled')) return
  if (key === 'c' && getSelection()?.toString()) return
  for (let el: HTMLElement | null = target; el; el = el.parentElement) {
    const entry = fieldClipboard.get(el)
    if (!entry || (key === 'v' && !entry.paste)) continue
    e.preventDefault()
    e.stopPropagation()
    return key === 'c' ? entry.copy() : entry.paste!()
  }
}

/** B09: the docs a desk view relates to this one (Barkpark's view bar), each opening to the right. */
function RelatedView({view, id, hrefOf, selected}: {view: DeskView; id: string; hrefOf: (d: Doc) => string; selected?: string}) {
  const t = useT()
  const {data: docs, isPending, error, refetch} = useQuery(relatedQuery(view, id))
  if (isPending) return <div className="pane-loading" aria-busy="true">{t('Loading documents…')}</div>
  if (error) return <ReadErrorCard title={t('Could not load the documents')} error={error} failures={1} retrying={false} onRetry={() => void refetch()} />
  if (!docs?.length) return <p className="muted related-empty">{t('No documents yet')}</p>
  return (
    <div className="related-list" role="list" aria-label={view.title}>
      {docs.map((d) => (
        <div role="listitem" key={d._publishedId}>
          <DocPreview doc={d} href={hrefOf(d)} selected={selected === d._publishedId} testId="related-item" />
        </div>
      ))}
    </div>
  )
}

/** J26: Sanity's "Enter focus mode (hide navigation)", and the way out. */
function FocusButton({index}: {index: number}) {
  const t = useT()
  const {focused, toggle} = useFocusMode()
  const on = focused === index
  return (
    <button type="button" className="icon-btn" data-testid="focus-pane-button" aria-label={t(on ? 'Exit focus mode (show navigation)' : 'Enter focus mode (hide navigation)')} data-tip={t(on ? 'Exit focus mode' : 'Enter focus mode')} aria-pressed={on} onClick={() => toggle(index)}>
      {on ? <Collapse /> : <Expand />}
    </button>
  )
}
