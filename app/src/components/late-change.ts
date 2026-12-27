import {createContext, useContext, useRef} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {DocIdContext} from './doc-ids'
import {EditPathContext} from './Fields'
import type {Doc} from '../lib/data'
import {changeAt} from '../lib/paths'

// An upload ends a while after it began. By then its author may have typed on, moved or removed the
// list item it was for, or closed that item's dialog. So what it writes is made on the value as it is
// then, found by its path (a list item by its key), never on the value the upload began with.

export type Change = (now: unknown) => unknown

/** A rich-text object's dialog holds its value itself, with no document paths (EditPathContext null): a late change to a path in it goes here. */
export const HeldValueContext = createContext<((path: string, change: Change) => void) | null>(null)

/**
 * Changes the field at `path` whenever the change comes, also once its input is gone from the screen.
 * Nothing is written when its list item is gone, or when `change` gives back what it was given.
 * `at`: the rest of the path, for a change to a part of the field only.
 */
export function useLateChange(path: string, value: unknown, onChange: (v: unknown) => void): (change: Change, at?: string) => void {
  const editPath = useContext(EditPathContext)
  const held = useContext(HeldValueContext)
  const id = useContext(DocIdContext)
  const qc = useQueryClient()
  const latest = useRef({value, onChange})
  latest.current = {value, onChange}
  return (change, at = '') => {
    if (editPath) {
      const doc = qc.getQueryData<Doc>(['doc', id])
      if (!doc || changeAt(doc, path + at, change) !== doc) editPath(path + at, change)
    } else if (held) held(path + at, change)
    else {
      const next = changeAt({v: latest.current.value}, `v${at}`, change).v
      if (next !== latest.current.value) latest.current.onChange((latest.current.value = next))
    }
  }
}
