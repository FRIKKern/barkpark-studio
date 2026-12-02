import {useRef, useState} from 'react'
import {copyItem} from '../lib/clipboard'
import {Close as CloseIcon} from './icons'
import {SortableRows} from './SortableRows'
import {NumberInput, TextInput} from './Fields'
import {numberItems} from '../lib/array-members'
import {useT} from '../lib/i18n'
import {sent, settle, shown, type Pending} from '../lib/pending-list'

// Arrays of plain strings (J34), after Sanity's two layouts. `options.layout:
// "tags"` is a box of chips with an input (Enter adds; × removes). Otherwise a list
// of rows: a drag handle (mouse, or Space, arrows, Space from the keyboard), the
// value, an item "…" menu, and "Add item" below. Strings carry no _key in either
// studio, so every change writes the whole array.

type Props = {id: string; value: unknown; onChange: (v: unknown) => void; readOnly?: boolean; options?: unknown; /** Rule.max(n) (lib/array-max.ts). */ max?: number}
const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : [])

export function TagsInput({id, value, onChange, readOnly}: Props) {
  const t = useT()
  const props = list(value)
  const [text, setText] = useState('')
  // A fast second Enter (or ×) builds on what was sent, not on a lagging `value` (lib/pending-list.ts).
  const pending = useRef<Pending>(null)
  pending.current = settle(pending.current, props)
  const tags = shown(pending.current, props)
  // The last tag removed unsets the field, as Sanity does (an empty [] read as set).
  const change = (next: string[]) => ((pending.current = sent(pending.current, props, next)), onChange(next.length ? next : undefined))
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
        id={id}
        className="tags-input"
        value={text}
        readOnly={readOnly}
        placeholder={tags.length ? undefined : t('Enter tag and press ENTER…')}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // The Enter that commits an IME's word (Japanese, Chinese, Korean) is the IME's, not
          // ours: it added the half-composed text as a tag (Sanity's does). Safari says 229.
          if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229 || !text.trim()) return
          e.preventDefault()
          change([...tags, text.trim()])
          setText('')
        }}
      />
    </div>
  )
}

export function StringArrayInput({id, value, onChange, readOnly, options, max}: Props) {
  const t = useT()
  const items = list(value)
  return (
    <SortableRows
      id={id}
      items={items}
      onChange={onChange}
      readOnly={readOnly}
      options={options}
      max={max}
      blank={() => ''}
      // Sanity's: the caret goes into the new item, so what is typed next lands there (it was
      // left on Add item, and the empty item saved). The row is drawn a frame or two later.
      onAdded={(i) => {
        let frames = 10
        const focus = () => {
          const el = document.getElementById(`${id}[${i}]`)
          if (el) el.focus()
          else if (frames-- > 0) requestAnimationFrame(focus)
        }
        requestAnimationFrame(focus)
      }}
      onCopy={(v, i) => copyItem(id, i, 'array:string', v)}
      // TextInput keeps what is typed until the list draws it: a bare input bound to the list
      // was put back to its last drawn value after every key (React's controlled input), so
      // keys typed faster than the list redrew were lost ("two-A-yz--23" for "two-by-A-x-y-z-1-2-3").
      renderItem={(v, i) => <TextInput id={`${id}[${i}]`} label={t('Item {n}', {n: i + 1})} value={v} readOnly={readOnly} onChange={(x) => onChange(items.map((y, j) => (j === i ? x : y)))} />}
    />
  )
}

/**
 * Arrays of numbers, urls or emails: Sanity's array of primitives gives them the rows strings
 * have, each row that type's own input (a number stays a number). Like strings, no _key.
 */
export function PrimitiveArrayInput({id, kind, sig, value, onChange, readOnly, options, max}: Props & {kind: 'number' | 'integer' | 'url' | 'email'; /** The array's clipboard signature (lib/clipboard.ts). */ sig: string}) {
  const t = useT()
  const number = kind === 'number' || kind === 'integer'
  const items: (string | number | undefined)[] = number ? numberItems(value) : list(value)
  const set = (i: number, x: unknown) => onChange(items.map((y, j) => (j === i ? x : y)))
  return (
    <SortableRows
      id={id}
      items={items}
      onChange={onChange}
      readOnly={readOnly}
      options={options}
      max={max}
      blank={() => (number ? undefined : '')}
      onAdded={(i) => {
        let frames = 10
        const focus = () => {
          const el = document.getElementById(`${id}[${i}]`)
          if (el) el.focus()
          else if (frames-- > 0) requestAnimationFrame(focus)
        }
        requestAnimationFrame(focus)
      }}
      onCopy={(v, i) => copyItem(id, i, sig, v)}
      renderItem={(v, i) =>
        number ? (
          <NumberInput id={`${id}[${i}]`} label={t('Item {n}', {n: i + 1})} value={v as number | undefined} integer={kind === 'integer'} readOnly={readOnly} onChange={(x) => set(i, x)} />
        ) : (
          <TextInput id={`${id}[${i}]`} label={t('Item {n}', {n: i + 1})} kind={kind === 'url' ? 'url' : 'email'} value={String(v ?? '')} readOnly={readOnly} onChange={(x) => set(i, x)} />
        )
      }
    />
  )
}
