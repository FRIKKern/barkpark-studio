import {useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent} from 'react'
import {flushSync} from 'react-dom'
import {useQuery, useQueryClient, type QueryClient} from '@tanstack/react-query'
import {codelistQuery, flatten, search, type Code, type Codelist} from '../lib/codelists'
import {CodeInput} from './NativeInputs'
import {DocIdContext} from './doc-ids'
import {EditPathContext, FormDisabledContext} from './Fields'
import type {Doc} from '../lib/data'
import {unsavedElsewhere} from '../lib/edits'
import {useT} from '../lib/i18n'
import {changeAt, getPath} from '../lib/paths'

// B05: a codelist field picks one code, as Barkpark's LiveView Studio does
// (components/fields/codelist_field.ex, tree_codelist_field.ex): a select for a short
// list (a tree's leaves with their breadcrumb), a search box over a long flat list,
// and a searchable tree for a long tree (Thema). The value is the code itself: only a code
// picked or typed in full is stored, and the stored one always shows (Barkpark's posts every
// letter typed in the long flat list, and calls a code with codes below it not in the list).

const SHORT = 100

type Props = {id: string; codelistId?: string; value: unknown; onChange: (v: unknown) => void; readOnly?: boolean}

export function CodelistInput(props: Props) {
  const t = useT()
  const {id, codelistId} = props
  const q = useQuery({...codelistQuery(codelistId ?? ''), enabled: !!codelistId})
  if (!codelistId || q.data === null) {
    const none = t('(no codelist registered: {id})', {id: codelistId ?? 'none'})
    return (
      <select id={id} className="input" disabled>
        <option>{typeof props.value === 'string' && props.value ? `${props.value} ${none}` : none}</option>
      </select>
    )
  }
  // Unreadable for now: the code as text, still editable.
  if (q.isError) return <CodeInput {...props} />
  if (!q.data)
    return (
      <select id={id} className="input" disabled aria-busy="true">
        <option>{typeof props.value === 'string' ? t('{code} (loading the list…)', {code: props.value}) : t('Loading the list…')}</option>
      </select>
    )
  return <Picker {...props} list={q.data} />
}

function Picker({id, value, onChange, readOnly, list}: Props & {list: Codelist}) {
  const t = useT()
  const docId = useContext(DocIdContext)
  const all = useMemo(() => flatten(list.values), [list])
  const tree = list.values.some((v) => v.children.length > 0)
  const code = typeof value === 'string' ? value : ''
  const current = code ? all.find((c) => c.code.value === code) : undefined
  if (all.length <= SHORT) {
    const options = tree ? all.filter((c) => c.code.children.length === 0) : all
    const name = ({code: c, path}: {code: Code; path: Code[]}) => `${c.value} — ${[...path.map((p) => p.label), c.label].join(' › ')}`
    return (
      <select id={id} className="input" value={code} disabled={readOnly} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">{t('— Select —')}</option>
        {/* The stored code when it is none of the choices: one with codes below it, or no longer in the list. */}
        {code && !options.some((c) => c.code.value === code) && <option value={code}>{current ? name(current) : t('{code} (not in the list)', {code})}</option>}
        {options.map((c) => (
          <option key={c.code.value} value={c.code.value}>
            {name(c)}
          </option>
        ))}
      </select>
    )
  }
  // Keyed by its document and field: what is typed in one is never the next one's.
  if (!tree) return <FlatSearch key={`${docId}|${id}`} docId={docId} id={id} code={code} label={current?.code.label} list={list} onChange={onChange} readOnly={readOnly} />
  return <TreePicker id={id} code={code} current={current} all={all} list={list} onChange={onChange} readOnly={readOnly} />
}

/** Who is signed in: null when nobody is, undefined while that is not known. */
const signedIn = (qc: QueryClient) => {
  const me = qc.getQueryData<{signIn?: string; email?: string | null}>(['me'])
  return me && (me.signIn === 'shared' ? 'shared' : (me.email ?? null))
}

/**
 * A long flat list: type a code or a label, the browser offers matches (LiveView's datalist).
 * What is typed is a search: a picked match is stored at once, a code typed in full or an emptied
 * box on Enter or on leaving, and anything else gives way to the stored code on leaving. Taken off
 * the page (Back in the browser), it is left too. Undo gives up what is typed and not stored; the
 * document's own undo and redo wait until there is none.
 */
function FlatSearch({docId, id, code, label, list, onChange, readOnly}: {docId: string | null; id: string; code: string; label?: string; list: Codelist; onChange: (v: unknown) => void; readOnly?: boolean}) {
  const t = useT()
  const box = useRef<HTMLInputElement>(null)
  const [typed, setTyped] = useState<string | null>(null)
  // As the date box: a new value from outside wins over what is typed.
  const [seen, setSeen] = useState(code)
  if (code !== seen) (setSeen(code), setTyped(null))
  const isCode = (text: string) => list.values.some((c) => c.value === text.trim())
  // The box as last drawn, for what comes from outside React; `typed` is null at once when the text
  // is stored or given up, so nothing is stored twice.
  const drawn = useRef({typed, leave: () => {}, removed: () => {}})
  const drop = () => {
    drawn.current.typed = null
    setTyped(null)
  }
  const store = (text: string, write = onChange) => {
    drop()
    const next = text.trim()
    if (!readOnly && next !== code) write(next || undefined)
  }
  // Spaces alone are a search, not an emptied box.
  const complete = typed !== null && (typed === '' || isCode(typed))
  const enter = (write = onChange) => {
    if (complete && drawn.current.typed !== null) store(typed, write)
  }
  const qc = useQueryClient()
  const editPath = useContext(EditPathContext)
  const formDisabled = useContext(FormDisabledContext)
  const typedBy = useRef<string | null | undefined>(undefined)
  // Taken off the page: React sends no blur. Written by its own path (in a dialog that holds its
  // value, which has no paths, to that): a list item's onChange writes the whole list as last drawn.
  const removed = () => {
    if (readOnly || formDisabled || typedBy.current === null || typedBy.current !== signedIn(qc)) return
    enter((next) => {
      if (!docId || !editPath) return onChange(next)
      const doc = qc.getQueryData<Doc>(['doc', docId])
      // Another's change not drawn yet wins, as in the box; a list item that is gone takes nothing.
      if (doc && (getPath(doc, id) ?? '') === code && changeAt(doc, id, () => next) !== doc) editPath(id, next)
    })
  }
  useLayoutEffect(() => {
    drawn.current = {typed, leave: () => enter(), removed}
  })
  // A layout effect: its clean-up runs before every useEffect's, so before the pane sends its last changes.
  useLayoutEffect(() => () => drawn.current.removed(), [])
  // Complete but not stored yet (no Enter, no blur): an unsaved edit, stored as the page is left (as the date box).
  const pending = !readOnly && complete && typed.trim() !== code
  const holds = !editPath
  useEffect(() => {
    if (!pending) return
    const unsaved = () => true
    const hidden = () => document.visibilityState === 'hidden' && drawn.current.leave()
    const leaving = () => drawn.current.leave()
    // A dialog that holds its value (a rich-text object's) hands it over in the key or press that
    // closes it, before this box is left: the code goes into it first.
    const closing = (e: Event) => {
      if (holds && (e.type === 'mousedown' ? e.target !== box.current : (e as globalThis.KeyboardEvent).key === 'Escape')) flushSync(leaving)
    }
    unsavedElsewhere.add(unsaved)
    document.addEventListener('visibilitychange', hidden)
    document.addEventListener('keydown', closing, true)
    document.addEventListener('mousedown', closing, true)
    addEventListener('beforeunload', leaving)
    return () => {
      unsavedElsewhere.delete(unsaved)
      document.removeEventListener('visibilitychange', hidden)
      document.removeEventListener('keydown', closing, true)
      document.removeEventListener('mousedown', closing, true)
      removeEventListener('beforeunload', leaving)
    }
  }, [pending, holds])
  // The document's undo knows nothing of this text: passed on, it undid another field and moved the
  // focus there, and leaving this one then removed its code.
  const unsaved = !readOnly && typed !== null && typed !== code
  useEffect(() => {
    if (!unsaved) return
    // The browser's own (its Edit menu): caught before the document pane's listener (DocumentPane, F7).
    const menu = (e: InputEvent) => {
      if (e.target !== box.current || (e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo')) return
      e.preventDefault()
      e.stopPropagation()
      if (e.inputType === 'historyUndo') drop()
    }
    document.addEventListener('beforeinput', menu, true)
    return () => document.removeEventListener('beforeinput', menu, true)
  }, [unsaved])
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') return void enter()
    const key = e.key.toLowerCase()
    if (!unsaved || !(e.metaKey || e.ctrlKey) || e.altKey || (key !== 'z' && key !== 'y')) return
    e.preventDefault() // the pane leaves a key taken here alone
    if (key === 'z' && !e.shiftKey) drop()
  }
  return (
    <div className="codelist-flat">
      <input
        ref={box}
        id={id}
        className="input mono"
        list={`${id}-codes`}
        value={readOnly ? code : (typed ?? code)}
        readOnly={readOnly}
        spellCheck={false}
        placeholder={t('Search {list}…', {list: list.codelistId})}
        onChange={(e) => {
          const text = e.target.value
          // A picked match comes as a replacement (some browsers: an event with no type), never as typing.
          const how = (e.nativeEvent as InputEvent).inputType
          if ((!how || how === 'insertReplacementText') && isCode(text)) store(text)
          else {
            typedBy.current = signedIn(qc)
            setTyped(text)
          }
        }}
        onBlur={() => (complete ? enter() : drop())}
        onKeyDown={onKeyDown}
      />
      <datalist id={`${id}-codes`}>
        {list.values.map((c) => (
          <option key={c.value} value={c.value} label={c.label} />
        ))}
      </datalist>
      {/* During a search the box holds the search, so the stored code is named here. */}
      {code && (
        <span className={label ? 'codelist-label' : 'codelist-label invalid'}>
          {typed === null || readOnly ? (label ?? t('Not in the list')) : label ? `${code} — ${label}` : t('{code} (not in the list)', {code})}
        </span>
      )}
    </div>
  )
}

type Row = {code: Code; path: Code[]; level: number; open: boolean}

/** A long tree (Thema): search codes or labels, or open branches; any code can be chosen. */
function TreePicker({id, code, current, all, list, onChange, readOnly}: {id: string; code: string; current?: {code: Code; path: Code[]}; all: {code: Code; path: Code[]}[]; list: Codelist; onChange: (v: unknown) => void; readOnly?: boolean}) {
  const t = useT()
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 200)
    return () => clearTimeout(t)
  }, [query])
  // Open on the current value's branch, as Barkpark's Studio does.
  const [opened, setOpened] = useState(() => new Set(current?.path.map((p) => p.value) ?? []))
  const hits = useMemo(() => search(all, debounced), [all, debounced])
  const rows = useMemo<Row[]>(() => {
    if (debounced.trim()) {
      // Matches and their ancestors, all open.
      const show = new Set(hits.flatMap((h) => [...h.path, h.code].map((c) => c.value)))
      const walk = (codes: Code[], path: Code[]): Row[] =>
        codes.filter((c) => show.has(c.value)).flatMap((c) => [{code: c, path, level: path.length + 1, open: true}, ...walk(c.children, [...path, c])])
      return walk(list.values, [])
    }
    const walk = (codes: Code[], path: Code[]): Row[] =>
      codes.flatMap((c) => {
        const open = opened.has(c.value)
        return [{code: c, path, level: path.length + 1, open}, ...(open ? walk(c.children, [...path, c]) : [])]
      })
    return walk(list.values, [])
  }, [debounced, hits, opened, list])
  const toggle = (c: Code, open?: boolean) =>
    setOpened((s) => {
      const next = new Set(s)
      if (open ?? !next.has(c.value)) next.add(c.value)
      else next.delete(c.value)
      return next
    })
  const choose = (c: Code) => !readOnly && onChange(c.value)

  // Roving focus over the visible rows (WAI-ARIA tree): one row is tabbable.
  const [active, setActive] = useState(0)
  const at = Math.min(active, Math.max(rows.length - 1, 0))
  const items = useRef<(HTMLLIElement | null)[]>([])
  const move = (i: number) => {
    const n = Math.max(0, Math.min(rows.length - 1, i))
    setActive(n)
    items.current[n]?.focus()
  }
  const onKey = (e: KeyboardEvent, i: number) => {
    const row = rows[i]!
    const branch = row.code.children.length > 0
    const keys: Record<string, () => void> = {
      ArrowDown: () => move(i + 1),
      ArrowUp: () => move(i - 1),
      Home: () => move(0),
      End: () => move(rows.length - 1),
      ArrowRight: () => (branch && !row.open && !debounced.trim() ? toggle(row.code, true) : branch && move(i + 1)),
      ArrowLeft: () => {
        if (branch && row.open && !debounced.trim()) return toggle(row.code, false)
        const parent = row.path.at(-1)
        if (parent) move(rows.findIndex((r) => r.code === parent))
      },
      Enter: () => choose(row.code),
      ' ': () => choose(row.code),
    }
    const run = keys[e.key]
    if (run) (e.preventDefault(), run())
  }

  const label = current ? [...current.path.map((p) => p.label), current.code.label].join(' › ') : undefined
  return (
    <div className="codelist-tree-field">
      {code && (
        <div className="codelist-current">
          <span className="mono">{code}</span>
          <span className={label ? 'codelist-label' : 'codelist-label invalid'}>{label ?? t('Not in the list')}</span>
          {!readOnly && (
            <button type="button" className="icon-btn" aria-label={t('Remove code')} onClick={() => onChange(undefined)}>
              ×
            </button>
          )}
        </div>
      )}
      <div className="codelist-search">
        <input
          id={id}
          className="input"
          type="search"
          placeholder={t('Search codes or labels…')}
          aria-controls={`${id}-tree`} value={query}
          onChange={(e) => (setQuery(e.target.value), setActive(0))}
          // Down arrow goes into the list, as from a combobox.
          onKeyDown={(e) => e.key === 'ArrowDown' && rows.length > 0 && (e.preventDefault(), move(0))}
        />
        {query && (
          <button type="button" className="btn" onClick={() => (setQuery(''), setDebounced(''))}>
            {t('Clear')}
          </button>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="muted codelist-empty">{debounced.trim() ? t('No matches for "{query}".', {query: debounced.trim()}) : t('No entries.')}</p>
      ) : (
        <ul id={`${id}-tree`} className="codelist-tree" role="tree" aria-label={list.name}>
          {rows.map((r, i) => {
            const branch = r.code.children.length > 0
            return (
              <li
                key={`${r.path.map((p) => p.value).join('/')}/${r.code.value}`}
                ref={(el) => void (items.current[i] = el)}
                role="treeitem"
                aria-level={r.level}
                aria-expanded={branch ? r.open : undefined}
                aria-selected={r.code.value === code}
                tabIndex={i === at ? 0 : -1}
                style={{paddingLeft: 4 + (r.level - 1) * 16}}
                onFocus={() => setActive(i)}
                onKeyDown={(e) => onKey(e, i)}
                onClick={() => (setActive(i), choose(r.code))}
              >
                <span
                  className="codelist-toggle"
                  aria-hidden="true"
                  onClick={(e) => {
                    if (!branch || debounced.trim()) return
                    e.stopPropagation()
                    toggle(r.code)
                  }}
                >
                  {branch ? (r.open ? '▼' : '▶') : ''}
                </span>
                <span className="mono">{r.code.value}</span> <span>{r.code.label}</span>
              </li>
            )
          })}
        </ul>
      )}
      {debounced.trim() && hits.length === 200 && <p className="muted codelist-empty">{t('The first 200 matches. Type more to narrow them.')}</p>}
    </div>
  )
}
