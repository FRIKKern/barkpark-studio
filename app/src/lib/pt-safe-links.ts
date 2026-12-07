import {createElement, useMemo, useRef} from 'react'
import {defineBehavior, raise} from '@portabletext/editor/behaviors'
import {BehaviorPlugin} from '@portabletext/editor/plugins'
import {safeLinks, type UrlFields} from './link-href.ts'

// What a paste or a drop brings into a rich text field (Portable Text) is its blocks once the
// editor has read them: from HTML (an <a href> becomes a `link` with that href, as written), from
// another editor's copy, from plain text. A link whose href the link input would refuse
// (lib/link-href.ts: javascript:, data:, a protocol-relative address) is taken off before the
// blocks go in; its words stay. The annotation dialog checks the same way (PortableTextInput).
// A block or cell put in by a plugin's own paste (the table plugin distributes a pasted table
// cell by cell with `insert`, never through deserialization) is cleaned the same way. An address
// is `href` and every url field the type's schema has (`urlFields`), whatever its name.
const behaviorsFor = (urlFields: UrlFields) => {
  const clean = <T,>(value: T): T => safeLinks([value], urlFields)[0]!
  return [
  defineBehavior({
    on: 'insert',
    guard: ({event}) => {
      const value = clean(event.value)
      return value !== event.value && {value}
    },
    actions: [({event}, {value}) => [raise({...event, value})]],
  }),
  defineBehavior({
    on: 'insert.block',
    guard: ({event}) => {
      const block = clean(event.block)
      return block !== event.block && {block}
    },
    actions: [({event}, {block}) => [raise({...event, block})]],
  }),
  defineBehavior({
    on: 'deserialization.success',
    guard: ({event}) => {
      const data = safeLinks(event.data, urlFields)
      return data !== event.data && {data}
    },
    actions: [({event}, {data}) => [raise({...event, data})]],
  }),
  ]
}

/** Mounted before the editor's other plugins: behaviors run in the order they register, and the first claims the event. */
export function SafeLinks({urlFields}: {urlFields: UrlFields}) {
  // The behaviors register once; they ask the field's schema as it is now.
  const now = useRef(urlFields)
  now.current = urlFields
  const behaviors = useMemo(() => behaviorsFor((type) => now.current(type)), [])
  return createElement(BehaviorPlugin, {behaviors})
}
