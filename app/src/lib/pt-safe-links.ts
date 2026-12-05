import {createElement} from 'react'
import {defineBehavior, raise} from '@portabletext/editor/behaviors'
import {BehaviorPlugin} from '@portabletext/editor/plugins'
import {safeLinks} from './link-href.ts'

// What a paste or a drop brings into a rich text field (Portable Text) is its blocks once the
// editor has read them: from HTML (an <a href> becomes a `link` with that href, as written), from
// another editor's copy, from plain text. A link whose href the link input would refuse
// (lib/link-href.ts: javascript:, data:, a protocol-relative address) is taken off before the
// blocks go in; its words stay. The annotation dialog checks the same way (PortableTextInput).
const behaviors = [
  defineBehavior({
    on: 'deserialization.success',
    guard: ({event}) => {
      const data = safeLinks(event.data)
      return data !== event.data && {data}
    },
    actions: [({event}, {data}) => [raise({...event, data})]],
  }),
]

/** Mounted before the editor's other plugins: behaviors run in the order they register, and the first claims the event. */
export const SafeLinks = () => createElement(BehaviorPlugin, {behaviors})
