import {useContext, useEffect, useRef, useState, type FocusEvent, type KeyboardEvent} from 'react'
import {flushSync} from 'react-dom'
import {copyItem} from '../lib/clipboard'
import {unsavedElsewhere} from '../lib/edits'
import {Close as CloseIcon} from './icons'
import {useLateChange} from './late-change'
import {SortableRows} from './SortableRows'
import {FormDisabledContext, NumberInput, ProblemMark, TextInput, useProblems} from './Fields'
import {useT} from '../lib/i18n'
import {acceptsWord} from '../lib/hotkeys'
import {sent, settle, shown, type Pending} from '../lib/pending-list'

// Arrays of plain strings (J34), after Sanity's two layouts. `options.layout:
// "tags"` is a box of chips with an input (Enter or leaving it adds; × removes). Otherwise a list
// of rows: a drag handle (mouse, or Space, arrows, Space from the keyboard), the
// value, an item "…" menu, and "Add item" below. Strings carry no _key in either
// studio, so every change writes the whole array.

type Props = {id: string; value: unknown; onChange: (v: unknown) => void; readOnly?: boolean; options?: unknown; /** Rule.max(n) (lib/array-max.ts). */ max?: number}
const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : [])

/**
 * A box whose text is committed when it is left (a tag, a colour's hex). Typed but not committed
 * yet, it is an unsaved edit, as DateTimeInput's is: leaving the page asks first (B11's prompt), and
 * the leaving commits it (beforeunload, or the page hidden). Another window in front is not leaving
 * it: the caret comes back to the same place, and the word goes on. Two ways out give the box no blur:
 * Escape closing the dialog it sits in (committed before the dialog hands its value on), and the box
 * taken off the page (Back, another document: `gone` writes it). A press outside a rich-text object's
 * dialog closes it before the browser moves focus, so the dialog leaves the box itself (BlockObjectDialog).
 * Mod+Z, and the browser's own Undo, take the typed text back first: the pane's undo would change
 * another field and move the caret there, and that would commit this text.
 * `text`: what is typed, null when nothing is. Spread what it returns on the input.
 */
export function useTypedText({text, unsaved, put, commit, gone}: {text: string | null; unsaved: boolean; put: (text: string | null) => void; commit: () => void; gone: () => void}) {
  const box = useRef<HTMLInputElement>(null)
  // The text Undo took, for Redo: until something else is typed, the box is left, or the pane undoes on.
  const undone = useRef<string | null>(null)
  if (text !== null) undone.current = null
  /** True when the key was this box's: there was text to take back, or to bring again. */
  const undo = (back: boolean) => {
    if (text !== null) {
      if (back) ((undone.current = text), put(null))
      return true
    }
    const again = back ? null : undone.current
    undone.current = null
    if (again !== null) put(again)
    return again !== null
  }
  const latest = useRef({unsaved, commit, gone, undo})
  latest.current = {unsaved, commit, gone, undo}
  useEffect(() => {
    if (!unsaved) return
    const held = () => true
    const hidden = () => document.visibilityState === 'hidden' && latest.current.commit()
    const leaving = () => latest.current.commit()
    unsavedElsewhere.add(held)
    document.addEventListener('visibilitychange', hidden)
    addEventListener('beforeunload', leaving)
    return () => (unsavedElsewhere.delete(held), document.removeEventListener('visibilitychange', hidden), removeEventListener('beforeunload', leaving))
  }, [unsaved])
  useEffect(() => {
    // The Edit menu's Undo comes as no key. On the document: the pane listens as it goes down (DocumentPane).
    const menu = (e: InputEvent) => {
      const back = e.inputType === 'historyUndo'
      if (e.target === box.current && (back || e.inputType === 'historyRedo') && latest.current.undo(back)) (e.preventDefault(), e.stopPropagation())
    }
    document.addEventListener('beforeinput', menu, true)
    return () => {
      document.removeEventListener('beforeinput', menu, true)
      if (latest.current.unsaved) latest.current.gone()
    }
  }, [])
  return {
    ref: box,
    onBlur: (e: FocusEvent<HTMLInputElement>) => {
      const el = e.currentTarget
      const leave = () => ((undone.current = null), latest.current.commit())
      if (document.activeElement !== el) return void leave()
      // Still the active element: the whole window lost focus. Or a frame in the page (the preview) took
      // it, which can look the same just now; a moment later the page has focus, and the box was left.
      setTimeout(() => el.isConnected && (document.activeElement !== el || document.hasFocus()) && leave())
    },
    onKeyDownCapture: (e: KeyboardEvent<HTMLInputElement>) => {
      const key = e.key.toLowerCase()
      if ((e.metaKey || e.ctrlKey) && !e.altKey && (key === 'z' || key === 'y')) {
        if (undo(key === 'z' && !e.shiftKey)) e.preventDefault()
      } else if (key === 'escape' && unsaved && !e.nativeEvent.isComposing && e.currentTarget.closest('[data-focus-scope]')) flushSync(commit)
    },
  }
}

/** Keyed by its path: a list item's dialog may show the next item, and the text typed for this one stays with it. */
export const TagsInput = (props: Props) => <TagsBox key={props.id} {...props} />

function TagsBox({id, value, onChange, readOnly}: Props) {
  const t = useT()
  const shut = useContext(FormDisabledContext) || !!readOnly
  const props = list(value)
  const [text, setText] = useState('')
  // A fast second Enter (or ×) builds on what was sent, not on a lagging `value` (lib/pending-list.ts).
  const pending = useRef<Pending>(null)
  pending.current = settle(pending.current, props)
  const tags = shown(pending.current, props)
  // The last tag removed unsets the field, as Sanity does (an empty [] read as set).
  const change = (next: string[]) => ((pending.current = sent(pending.current, props, next)), onChange(next.length ? next : undefined))
  // Taken when it is added, so Enter and then the blur (or the box going) add it once.
  const typed = useRef(text)
  typed.current = text
  const take = () => {
    const tag = shut ? '' : typed.current.trim()
    if (tag) ((typed.current = ''), setText(''))
    return tag
  }
  const add = () => {
    const tag = take()
    if (tag) change([...tags, tag])
  }
  // The box is gone: onto the list as it is now, and nowhere when the item it sat in is gone too.
  const late = useLateChange(id, value, onChange)
  const held = useTypedText({
    text: shut || !text ? null : text,
    unsaved: !shut && !!text.trim(),
    put: (v) => setText(v ?? ''),
    commit: add,
    gone: () => {
      const tag = take()
      if (tag) late((now) => (now === undefined || now === null || Array.isArray(now) ? [...list(now), tag] : now))
    },
  })
  return (
    <div className="tags-box" onClick={(e) => (e.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus()}>
      {tags.map((tag, i) => (
        <span key={i} className="tag">
          {tag}
          <button type="button" aria-label={t('Remove {tag}', {tag})} disabled={readOnly} onClick={() => change(tags.filter((_, j) => j !== i))}>
            <CloseIcon />
          </button>
        </span>
      ))}
      <input
        {...held}
        id={id}
        className="tags-input"
        value={text}
        readOnly={readOnly}
        placeholder={tags.length ? undefined : t('Enter tag and press ENTER…')}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // The Enter that commits an IME's word (Japanese, Chinese, Korean) is the IME's, not
          // ours: it added the half-composed text as a tag (Sanity's does). Safari says 229.
          if (e.key !== 'Enter' || acceptsWord(e) || !text.trim()) return
          e.preventDefault()
          add()
        }}
      />
    </div>
  )
}

export function StringArrayInput(props: Props) {
  return <PrimitiveArrayInput {...props} input="text" sig="array:string" />
}

/**
 * Arrays of plain values (strings, numbers, urls, emails), as Sanity's array of primitives: sortable
 * rows, each that type's own input. A number row stores a number (6, never "6").
 */
export function PrimitiveArrayInput({id, value, onChange, readOnly, options, max, input, sig}: Props & {input: 'text' | 'url' | 'email' | 'number' | 'integer'; sig: string}) {
  const t = useT()
  const numeric = input === 'number' || input === 'integer'
  const items: unknown[] = numeric ? (Array.isArray(value) ? value : []) : list(value)
  const edit = (i: number) => (x: unknown) => onChange(items.map((y, j) => (j === i ? x : y)))
  // A row's own error (its member's rule: a max, a pattern, a bad URL) marks that row, as Sanity's,
  // and the validation panel's jump lands on its input (the row's id is the problem's path).
  const problems = useProblems()
  const bad = (i: number) => problems.some((p) => p.path === `${id}[${i}]` && p.level === 'error')
  const field = useRef<HTMLDivElement>(null)
  const rows = (
    <SortableRows
      id={id}
      items={items}
      onChange={onChange}
      readOnly={readOnly}
      options={options}
      max={max}
      // A new number row is empty until a number is typed (an empty string is not a number).
      blank={() => (numeric ? undefined : '')}
      // Sanity's: the caret goes into the new item, so what is typed next lands there (it was
      // left on Add item, and the empty item saved). The row is drawn a frame or two later.
      onAdded={(i) => {
        let frames = 10
        const focus = () => {
          // Another open form can have exactly the same path, even while this row is still missing.
          if (!field.current) return
          const el = [...field.current.querySelectorAll('input')].find((box) => box.id === `${id}[${i}]`)
          if (el) el.focus()
          else if (frames-- > 0) requestAnimationFrame(focus)
        }
        requestAnimationFrame(focus)
      }}
      onCopy={(v, i) => copyItem(id, i, sig, v)}
      // TextInput keeps what is typed until the list draws it: a bare input bound to the list
      // was put back to its last drawn value after every key (React's controlled input), so
      // keys typed faster than the list redrew were lost ("two-A-yz--23" for "two-by-A-x-y-z-1-2-3").
      renderItem={(v, i) => (
        <>
          {numeric ? (
            <NumberInput id={`${id}[${i}]`} label={t('Item {n}', {n: i + 1})} value={typeof v === 'number' ? v : undefined} readOnly={readOnly} integer={input === 'integer'} invalid={bad(i)} onChange={edit(i)} />
          ) : (
            <TextInput id={`${id}[${i}]`} label={t('Item {n}', {n: i + 1})} value={String(v)} readOnly={readOnly} kind={input === 'url' || input === 'email' ? input : undefined} invalid={bad(i)} onChange={edit(i)} />
          )}
          <ProblemMark path={`${id}[${i}]`} />
        </>
      )}
    />
  )
  // Keep .array-field directly under .field for the form's spacing.
  return <div className="array-field" ref={field}>{rows}</div>
}
