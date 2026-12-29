import {useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from 'react'
import {rankRefs} from '../lib/ref-rank'
import {usePaneNavigate} from './PaneLink'
import {MenuPopover} from './FocusScopes'
import {keepPreviousData, useQuery, useQueryClient} from '@tanstack/react-query'
import {docQuery, isFixed, isSingleton, previewTitle, refId, schemaOf, schemasQuery, searchQuery, textSearchQuery, type Doc, type RefFilter} from '../lib/data'
import {createDoc} from '../lib/edits'
import {choicesFor, type Choice} from '../lib/templates'
import {focusFirstField} from '../lib/focus'
import {useT} from '../lib/i18n'
import {acceptsWord} from '../lib/hotkeys'
import {Add, ChevronDown, Close, Ellipsis, HelpCircle, LaunchIcon, SyncIcon, Trash} from './icons'
import {DocPreview} from './Preview'
import {DocIdContext} from './doc-ids'
import {valueAtRefPath} from './PaneBanners'
import {useLateChange} from './late-change'
import {pickedRef} from '../lib/refs'
import {RefStrength} from './RefStrength'

// Survives collapsed parent panes. Only the latest creation for a field may set
// its reference; picking/clearing it meanwhile cancels that pending assignment.
const creatingReferences = new Map<string, symbol>()

type Props = {
  id: string
  /** Stable keyed path when the input id is an array index. */
  referencePath?: string
  /** Target types; more than one adds a type badge to results and a type menu to Create. */
  types: string[]
  /** Only docs matching this show up in search (Sanity's `options.filter`). */
  filter?: RefFilter
  value: string | undefined
  /** The value as stored (a bare id, Sanity's object, an array row): a pick keeps its shape (lib/refs.ts pickedRef). */
  stored?: unknown
  /** Sanity's `weak: true`: a pick stores `_weak: true`. */
  weak?: boolean
  /** Red, like Sanity, when the field has a validation error. */
  invalid?: boolean
  /** The value to store: a bare id or Sanity's reference object (pickedRef), undefined when cleared. */
  onChange: (v: unknown) => void
  linkFor: (id: string, type: string) => {href: string; selected: boolean; active: boolean}
  /** Focus the search when it mounts (a row just added, Sanity's). */
  autoFocus?: boolean
  /** Sanity's `options.disableNew`: no Create beside the search. */
  disableNew?: boolean
  /** A read-only field (its condition, a role): the search, Show all and Create are shut. */
  readOnly?: boolean
  /**
   * An array row being replaced: the search opens over its stored reference, and Cancel or
   * Escape hands the row back unwritten (`cancel`). `storedIn` reads the row in a document
   * (an old row has no `_key` to be found by).
   */
  replace?: {cancel: () => void; storedIn: (doc: unknown) => unknown}
}

/**
 * Sanity's reference input: a preview that opens the doc in the next pane, with a
 * "…" menu (Clear / Replace / Open in new tab); empty or replacing, a combobox
 * that searches the referenced type. Keyboard: arrows move, Enter picks, Esc cancels.
 */
export function RefInput({id, referencePath = id, types, filter, value: outer, stored, weak, invalid, onChange, linkFor, autoFocus, disableNew, readOnly, replace}: Props) {
  const parentId = useContext(DocIdContext)
  const writeField = useLateChange(referencePath, stored, onChange)
  const creationKey = JSON.stringify([parentId, referencePath])
  // Show a pick at once; the cache (and so `outer`) catches up a tick later.
  const [value, setValue] = useState(outer)
  const [seen, setSeen] = useState(outer)
  if (outer !== seen) {
    setSeen(outer)
    setValue(outer)
  }
  const [searching, setSearching] = useState(!value || !!replace)
  const previewRef = useRef<HTMLDivElement>(null)
  const focusPreview = useRef(false)
  const focusSearch = useRef(false)
  useEffect(() => setSearching(!outer || !!replace), [outer, !!replace])
  // Land on the new preview so Enter opens it (Sanity drops focus to <body>). Layout
  // effect: focus moves before the next key event, not a frame later.
  useLayoutEffect(() => {
    if (searching) focusSearch.current = false
    if (!focusPreview.current || searching) return
    focusPreview.current = false
    previewRef.current?.querySelector('a')?.focus()
  })
  const qc = useQueryClient()
  const navigate = usePaneNavigate()
  const {data: schemas = []} = useQuery(schemasQuery)
  // null: the id points at no doc (deleted, or never there).
  const {data: target} = useQuery({...docQuery(types, value ?? ''), enabled: !!value})
  const targetType = target?._type ?? types[0]
  const change = (v: string | undefined, store: unknown = v) => {
    creatingReferences.delete(creationKey)
    setValue(v)
    setSearching(!v)
    onChange(v === undefined ? undefined : store)
  }

  // Filled, the card carries the field's id and takes focus as Sanity's does (tabindex -1):
  // a `path=` link to the field (an incoming reference's) lands on it, not on <body>.
  if (!searching && value)
    return (
      <>
        <div className="ref-box ref-row" id={id} tabIndex={-1} ref={previewRef} data-invalid={invalid || undefined}>
          <div className="ref-preview">
            {target === null ? <Unavailable id={value} /> : <DocPreview doc={target} {...linkFor(value, targetType)} />}
          </div>
          <RefMenu
            onClear={() => { focusSearch.current = true; change(undefined) }}
            onReplace={() => setSearching(true)}
            newTabHref={`/structure/${targetType};${value}`}
          />
        </div>
        {/* Sanity's strip, once the target is there (an unavailable one says so instead). */}
        {target && refId(stored) === value && <RefStrength stored={stored} weak={weak} onConvert={onChange} />}
      </>
    )

  return (
    <RefSearch
      id={id}
      types={types}
      filter={filter}
      disableNew={disableNew}
      readOnly={readOnly}
      current={value}
      autoFocus={autoFocus || focusSearch.current}
      invalid={invalid}
      onPick={(picked, doc) => {
        focusPreview.current = true
        change(picked, pickedRef(stored, picked, {weak, published: hasPublished(doc), type: doc._type}))
      }}
      // A row handed back takes no document still being created for it.
      onCancel={replace ? () => { creatingReferences.delete(creationKey); replace.cancel() } : value ? () => { focusPreview.current = true; setSearching(false) } : undefined}
      onCreate={async (q, start) => {
        const refType = start.type
        // J22: a new draft of the referenced type, opened in the next pane at once
        // (it is in the cache before the request leaves); the reference is set
        // as soon as the server has the doc. The search text becomes its title, over
        // the chosen template's values (J18).
        const schema = schemaOf(schemas, refType)
        const titleField = schema?.listPreview?.title ?? (schema?.fields.some((f) => f.name === 'title') ? 'title' : 'name')
        const newId = crypto.randomUUID()
        const choice = Symbol()
        creatingReferences.set(creationKey, choice)
        const own = start.id === refType
        const created = createDoc(qc, refType, newId, {
          local: own ? {} : start.value,
          templateInitial: own ? undefined : schema?.initialValues,
          asIs: q ? {[titleField]: q} : {},
        })
        setValue(newId)
        setSearching(false)
        void navigate({href: linkFor(newId, refType).href})
        focusFirstField(newId)
        await created
        if (creatingReferences.get(creationKey) === choice) {
          creatingReferences.delete(creationKey)
          // A remote edit or a remounted parent's newer choice must win too.
          const parent = qc.getQueryData<Doc>(['doc', parentId])
          if (!parent) return
          // A new draft has no published version: weak until this document is published (Sanity's).
          const pick = (current: unknown) => pickedRef(current, newId, {weak, published: false, type: refType, template: own ? undefined : start.id})
          // A field inside a keyed row can be unset. Write just that field on the latest
          // row. useLateChange skips the write if the row itself has gone.
          if (!replace && referencePath.includes('[_key==') && !referencePath.endsWith(']')) {
            writeField((current) => refId(current) === outer ? pick(current) : current)
            return
          }
          const current = replace ? replace.storedIn(parent) : valueAtRefPath(parent, referencePath)
          const removedRow = referencePath.includes('[') && current === undefined
          if (!removedRow && refId(current) === outer) onChange(pick(current))
        }
      }}
    />
  )
}


/** Sanity's `hit.published`: a search hit that is not a draft, or a draft of a published doc. */
export const hasPublished = (doc: Doc) => !doc._draft || doc._hasPublished === true

/** Sanity's card for a reference to a doc that does not exist, with the why on hover. */
/** Sanity's mark for a reference whose target no document holds: in a reference field and in a reference array row. */
export function Unavailable({id}: {id: string}) {
  const t = useT()
  // The id sits in a <code> inside the sentence: split the translated sentence around it.
  const [before, after] = t('The referenced document does not exist (ID: {id}). You can either remove the reference or replace it with another document.').split('{id}')
  const tooltipId = useId()
  const [dismissed, setDismissed] = useState(false)
  useEffect(() => {
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDismissed(true)
    }
    window.addEventListener('keydown', dismiss)
    return () => window.removeEventListener('keydown', dismiss)
  }, [])
  return (
    <div className="preview unavailable">
      <span className="text">{t('Document unavailable')}</span>
      <span className="help" tabIndex={0} role="img" aria-label={t('Not found')} aria-describedby={tooltipId}
        data-dismissed={dismissed || undefined} onMouseEnter={() => setDismissed(false)} onFocus={() => setDismissed(false)}>
        <HelpCircle />
        <span className="tip" role="tooltip" id={tooltipId}>
          <b>{t('Not found')}</b>
          {before}<code>{id}</code>{after}
        </span>
      </span>
    </div>
  )
}

type SearchProps = {
  id: string
  types: string[]
  filter?: RefFilter
  current?: string
  autoFocus?: boolean
  invalid?: boolean
  onPick: (id: string, doc: Doc) => void
  onCancel?: () => void
  onCreate: (q: string, choice: Choice) => void
  disableNew?: boolean
  /** Read-only: the search, Show all and Create are disabled, and nothing is offered. */
  readOnly?: boolean
  /** The search filter's: its placeholder and name, and every result's type badge (Sanity's there, one type or many). */
  placeholder?: string
  label?: string
  typeBadge?: boolean
}

/** A typed search reads more than the 20 of the empty list, as Sanity's (it showed 35). */
const REF_SEARCH_LIMIT = 50

export function RefSearch({id, types, filter, current, autoFocus, invalid, onPick, onCancel, onCreate, disableNew, readOnly, placeholder, label, typeBadge}: SearchProps) {
  const t = useT()
  const {data: schemas = []} = useQuery(schemasQuery)
  const {data: currentDoc} = useQuery({...docQuery(types, current ?? ''), enabled: !!current})
  const [q, setQ] = useState(() => (currentDoc ? previewTitle(currentDoc, schemaOf(schemas, currentDoc._type)) : ''))
  const [open, setOpen] = useState(false)
  // Sanity's: nothing lit until the arrow keys move to a result; the pointer only greys one.
  const [active, setActive] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = useId()
  // One request per pause in typing, not per keystroke (one shared rate bucket).
  const [query, setQuery] = useState(q.trim())
  useEffect(() => {
    const timer = setTimeout(() => setQuery(q.trim()), 120)
    return () => clearTimeout(timer)
  }, [q])
  // A typed search is global search's, as Sanity's: every field and the preview's
  // references ("ada" finds Ada's posts), any word; without one, the recent docs.
  // Marked: a pick needs to know whether a draft has a published version (lib/refs.ts pickedRef).
  const recent = useQuery({...searchQuery(types, '', filter, undefined, undefined, true), enabled: open && !query, placeholderData: keepPreviousData})
  const found = useQuery({...textSearchQuery(query, types.map((type) => ({type, filter: filter ?? {}})), '_score:desc', REF_SEARCH_LIMIT), enabled: open && !!query, placeholderData: keepPreviousData})
  const search = query ? found : recent
  // J18: each type's ways to start it (its templates too).
  const creatable = disableNew || readOnly ? [] : types.filter((t) => !isSingleton(schemas, t) && !isFixed(schemas, t)).flatMap((t) => choicesFor(schemas, t))
  const waiting = q.trim() !== query || search.isPending || search.isPlaceholderData
  // Never let Enter select a result belonging to the previous search text.
  const results = useMemo(() => (waiting || search.isError ? [] : rankRefs(search.data ?? [], query, (d) => previewTitle(d, schemaOf(schemas, d._type)))), [waiting, search.isError, search.data, query, schemas])
  const typeTitle = (type: string) => schemaOf(schemas, type)?.title ?? type

  const replacing = !!onCancel
  useEffect(() => {
    // Replacing: focus with the current title selected, so typing starts a new search.
    if (!replacing) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [replacing])
  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({block: 'nearest'})
  }, [active, open, listId])

  const pick = (d: Doc | undefined) => d && onPick(d._publishedId, d)
  // Escape with the list shown closes the list only, as Sanity's: the item dialog around it
  // (its own listener, which runs before React's) closes on the next one.
  const shown = open && (results.length > 0 || waiting || search.isError || (!!query && search.isSuccess))
  useEffect(() => {
    const el = inputRef.current
    if (!el || !shown) return
    const esc = (e: KeyboardEvent) => void (e.key === 'Escape' && (e.preventDefault(), e.stopPropagation(), setOpen(false)))
    el.addEventListener('keydown', esc)
    return () => el.removeEventListener('keydown', esc)
  }, [shown])

  return (
    <div className="ref-search" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
      <div className="combo">
        <input
          ref={inputRef}
          autoFocus={autoFocus && !readOnly}
          id={id}
          disabled={readOnly}
          className="input"
          data-invalid={invalid || undefined}
          aria-invalid={invalid || undefined}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
          aria-autocomplete="list"
          aria-busy={open && waiting}
          aria-label={label}
          placeholder={placeholder ?? t('Type to search')}
          autoComplete="off"
          value={q}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQ(e.target.value)
            setOpen(true)
            setActive(-1)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') (e.preventDefault(), setOpen(true), setActive((a) => Math.max(0, Math.min(a + 1, results.length - 1))))
            else if (e.key === 'ArrowUp') (e.preventDefault(), setActive((a) => Math.max(a - 1, 0)))
            else if (acceptsWord(e)) e.stopPropagation()
            else if (e.key === 'Enter' && open) (e.preventDefault(), pick(results[active]))
            else if (e.key === 'Escape') (e.preventDefault(), open ? setOpen(false) : onCancel?.())
          }}
        />
        {onCancel && (
          <button type="button" className="icon-btn in-input" aria-label={t('Cancel')} onClick={onCancel}>
            <Close />
          </button>
        )}
      </div>
      <button
        type="button"
        className="btn-square"
        aria-label={t('Show all')}
        tabIndex={-1}
        disabled={readOnly || (open && results.length > 0)} // Sanity's: off while its results show, and read-only
        onClick={() => {
          setQ('')
          setActive(-1)
          setOpen(true)
          inputRef.current?.focus()
        }}
      >
        <ChevronDown />
      </button>
      {/* B13: a singleton type is never created from here (it has its one document). */}
      {creatable.length > 1 ? (
        <CreateMenu choices={creatable} onOpen={() => setOpen(false)} onPick={(choice) => onCreate(q.trim(), choice)} />
      ) : creatable.length === 1 ? (
        <button type="button" className="btn-create" onClick={() => onCreate(q.trim(), creatable[0]!)}>
          <Add />
          {t('Create')}
        </button>
      ) : null}
      {open && results.length > 0 && (
        <div className="popover options" role="listbox" id={listId}>
          {results.map((d, i) => (
            <div
              key={d._publishedId}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              data-current={d._publishedId === current ? '' : undefined}
              onMouseDown={(e) => (e.preventDefault(), pick(d))}
            >
              <DocPreview doc={d} selected={false} badge={(typeBadge ?? types.length > 1) ? typeTitle(d._type) : undefined} />
            </div>
          ))}
        </div>
      )}
      {open && waiting && (
        <div className="popover options empty" id={listId} role="status">{t('Searching…')}</div>
      )}
      {open && !waiting && search.isError && (
        <div className="popover options empty" id={listId} role="alert">
          {t('Could not search references.')} <button type="button" className="btn" onMouseDown={(e) => e.preventDefault()} onClick={() => { inputRef.current?.focus(); void search.refetch() }}>{t('Retry')}</button>
        </div>
      )}
      {open && !waiting && query && search.isSuccess && results.length === 0 && (
        <div className="popover options empty" id={listId} role="status">
          {t('No results for')} <b>{t('“{query}”', {query})}</b>
        </div>
      )}
    </div>
  )
}

/** Several target types: Sanity's "Create…" asks which one first. `onOpen`: the results close, or they are drawn over the menu. */
function CreateMenu({choices, onOpen, onPick}: {choices: Choice[]; onOpen: () => void; onPick: (choice: Choice) => void}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    ref.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus()
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  return (
    <div
      className="menu-wrap"
      ref={ref}
      onKeyDown={(e) => {
        const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])]
        const i = items.indexOf(document.activeElement as HTMLElement)
        if (e.key === 'Escape') setOpen(false)
        if (e.key === 'ArrowDown' && open) (e.preventDefault(), items[(i + 1) % items.length]?.focus())
        if (e.key === 'ArrowUp' && open) (e.preventDefault(), items[(i - 1 + items.length) % items.length]?.focus())
      }}
    >
      <button type="button" className="btn-create" aria-haspopup="menu" aria-expanded={open} onClick={() => (onOpen(), setOpen((o) => !o))}>
        <Add />
        {t('Create…')}
      </button>
      {open && (
        <MenuPopover onClose={() => setOpen(false)}>
          {choices.map((c) => (
            <button key={c.id} type="button" role="menuitem" className="menu-item" onClick={() => (setOpen(false), onPick(c))}>
              {c.title}
            </button>
          ))}
        </MenuPopover>
      )}
    </div>
  )
}

function RefMenu({onClear, onReplace, newTabHref}: {onClear: () => void; onReplace: () => void; newTabHref: string}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  // Sanity's menu is centred under its button; where that would run past the pane (a
  // narrow pane, a phone) it opens to the button's left instead, centred on it.
  useLayoutEffect(() => {
    const menu = ref.current?.querySelector<HTMLElement>('.popover')
    const pane = ref.current?.closest('.pane')
    if (!open || !menu || !pane) return
    if (menu.getBoundingClientRect().right > pane.getBoundingClientRect().right - 8) menu.dataset.side = 'left'
  }, [open])
  const item = (label: string, icon: ReactNode, run: () => void, cls = '') => (
    <button type="button" role="menuitem" className={`menu-item ${cls}`} onClick={() => (setOpen(false), run())}>
      <span className="menu-icon-text">
        {icon} {t(label)}
      </span>
    </button>
  )
  return (
    <div
      className="menu-wrap"
      ref={ref}
      onKeyDown={(e) => {
        const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])]
        const i = items.indexOf(document.activeElement as HTMLElement)
        if (e.key === 'Escape') setOpen(false)
        if (e.key === 'ArrowDown' && open) (e.preventDefault(), items[(i + 1) % items.length]?.focus())
        if (e.key === 'ArrowUp' && open) (e.preventDefault(), items[(i - 1 + items.length) % items.length]?.focus())
      }}
    >
      <button type="button" className="icon-btn" aria-label={t('Reference actions')} data-tip={t('Show more')} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Ellipsis />
      </button>
      {open && (
        // Sanity's: the menu takes focus (no item lit by a click); the first arrow picks one.
        <MenuPopover focusMenu className="popover menu ref-menu" onClose={() => setOpen(false)}>
          {item('Clear', <Trash />, onClear, 'danger')}
          {item('Replace', <SyncIcon />, onReplace)}
          <hr />
          {/* A link, as Sanity's: the browser's own new-tab handling. */}
          <a role="menuitem" className="menu-item" href={newTabHref} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
            <span className="menu-icon-text">
              <LaunchIcon /> {t('Open in new tab')}
            </span>
          </a>
        </MenuPopover>
      )}
    </div>
  )
}
