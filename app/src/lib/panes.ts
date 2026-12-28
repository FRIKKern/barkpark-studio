// The pane chain lives in the URL, in Sanity's own format so the same deep link
// opens the same panes in both studios:
//   /structure/post;post-01;author-alan,type=author,parentRefPath=author
// segment 0 = the type list, then one doc per segment. Params are URI-encoded.
// A split (J26) puts siblings in one segment, joined by "|"; an empty sibling id
// means the same doc as the first: /structure/post;post-26|,view=json
// B12: with a declared desk (lib/desk.ts) the segments before the docs are desk
// node ids, as in Sanity's custom structures: /structure/utgivelser;uten-omslag;pub-1.
// A `menu` is a nested desk list; a `list` may carry its desk `node` and, in a
// parent-child tree, the `treeParent` whose children it lists; a singleton `doc`
// carries the `node` that opened it, which is what its URL segment says. A `component`
// is a studio config item's own pane (Sanity's S.component()), named by its node id.
export type Pane =
  | {kind: 'types'}
  | {kind: 'menu'; node: string}
  | {kind: 'component'; node: string}
  | {kind: 'list'; type: string; node?: string; treeParent?: string}
  | {kind: 'doc'; id: string; type: string; parentRefPath?: string; view?: string; sibling?: boolean; inspect?: string; rev?: string; path?: string; node?: string; untyped?: boolean; template?: string; templateParams?: Record<string, string>}

// Sanity's inspector names (`inspect=sanity/structure/validation`), so a link copied
// from either studio opens the same inspector in the other. History is one inspector
// in Sanity, its tab in `changesInspectorTab`; ours names the tab (history | review).
const SANITY_INSPECT: Record<string, string> = {validation: 'sanity/structure/validation', comments: 'sanity/comments'}
const HISTORY = 'sanity/structure/history'
const inspectIn = (inspect?: string, tab?: string) =>
  inspect === HISTORY ? (tab === 'review' ? 'review' : 'history') : (Object.keys(SANITY_INSPECT).find((k) => SANITY_INSPECT[k] === inspect) ?? inspect)
const inspectOut = (inspect: string) =>
  inspect === 'review'
    ? `,since=@lastPublished,changesInspectorTab=review,inspect=${encodeURIComponent(HISTORY)}`
    : inspect === 'history'
      ? `,changesInspectorTab=history,inspect=${encodeURIComponent(HISTORY)}`
      : `,inspect=${encodeURIComponent(SANITY_INSPECT[inspect] ?? inspect)}`

// A new document's template parameters, as Sanity writes them after `template=`: base64 of
// their JSON (url-safe, unpadded when ours writes it; padded or not, either alphabet, read).
const paramsOut = (params: Record<string, string>) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(params)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
function paramsIn(raw: string): Record<string, string> | undefined {
  try {
    const b64 = raw.replace(/-/g, '+').replace(/_/g, '/')
    const json = new TextDecoder().decode(Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0)))
    const v = JSON.parse(json) as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, string>) : undefined
  } catch {
    return undefined
  }
}

/** A broken escape (`post%E0`, a pasted or trimmed link) stays as typed instead of throwing out of the route. */
export function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

export function parsePanes(splat: string | undefined): Pane[] {
  const panes: Pane[] = [{kind: 'types'}]
  const segs = (splat ?? '').split(';').filter(Boolean)
  if (segs.length === 0) return panes
  const listType = segs[0]
  panes.push({kind: 'list', type: listType})
  panes.push(...parseDocSegments(segs.slice(1), listType))
  return panes
}

/** Doc segments (one doc, or split siblings joined by "|") after a list of `listType`. */
export function parseDocSegments(segs: string[], listType: string): Extract<Pane, {kind: 'doc'}>[] {
  const panes: Extract<Pane, {kind: 'doc'}>[] = []
  for (const [k, seg] of segs.entries()) {
    let first: Extract<Pane, {kind: 'doc'}> | undefined
    for (const part of seg.split('|')) {
      const [id, ...params] = part.split(',')
      // Split each param at its first "=" only: the router shows the URL decoded, and a
      // field path inside an array item has its own (path=links[_key=="l1"].title).
      const p = Object.fromEntries(params.filter(Boolean).map((kv) => [kv.slice(0, kv.indexOf('=') < 0 ? kv.length : kv.indexOf('=')), kv.indexOf('=') < 0 ? '' : kv.slice(kv.indexOf('=') + 1)].map(safeDecode)))
      // The param after `template=` with no "=" of its own (or base64 padding only) is its parameters.
      const payload = p.template ? params.slice(params.findIndex((kv) => kv.startsWith('template=')) + 1).find((kv) => /^[A-Za-z0-9+/_-]+=*$/.test(kv)) : undefined
      const templateParams = payload ? paramsIn(safeDecode(payload)) : undefined
      const pane: Extract<Pane, {kind: 'doc'}> = {
        kind: 'doc',
        id: id ? safeDecode(id) : first?.id ?? '',
        type: p.type ?? first?.type ?? listType,
        parentRefPath: p.parentRefPath ?? first?.parentRefPath,
        view: p.view,
        // J16: an inspector open beside the doc (Sanity's `inspect=…/history`), and an
        // old revision shown read-only in its place (`rev=<revision id>`).
        inspect: inspectIn(p.inspect, p.changesInspectorTab),
        rev: p.rev,
        // J52: the focused field (Sanity's `path=seo.metaTitle`): a reload or a copied
        // link opens on it.
        path: p.path,
        // A new document's template (Sanity's `template=post-by-author,<params>`): until its
        // first edit it exists only in the tab, so a reload rebuilds it from these.
        ...(p.template && {template: p.template}),
        ...(templateParams && {templateParams}),
        sibling: !!first || undefined,
        // A followed doc with no `type=` (a hand-trimmed link): its type is looked up, as Sanity does.
        ...(k > 0 && !p.type && !first && {untyped: true}),
      }
      first ??= pane
      panes.push(pane)
    }
  }
  return panes
}

/**
 * B13: with no declared desk, a singleton type's segment opens its one document (id =
 * the type, Barkpark's rule) instead of a list, as a desk singleton does (B12): the doc
 * carries the segment as its `node`, so it prints back as just the type.
 */
export function parseSingletonPanes(splat: string | undefined, singletons: Set<string>): Pane[] {
  const segs = (splat ?? '').split(';').filter(Boolean)
  const idOf = (seg = '') => safeDecode(seg.split('|')[0]!.split(',')[0]!)
  const type = idOf(segs[0])
  if (!singletons.has(type)) return parsePanes(splat)
  // A list-style link to it (`type;id`: search, Copy URL, an old link) is the same doc.
  const docs = idOf(segs[1]) === type ? segs.slice(1) : segs
  return [{kind: 'types'}, ...parseDocSegments(docs, type).map((d, k) => (k === 0 ? {...d, node: type} : d))]
}

export function panesPath(panes: Pane[]): string {
  const segs: string[] = []
  for (const [i, p] of panes.entries()) {
    if (p.kind === 'menu' || p.kind === 'component') segs.push(encodeURIComponent(p.node))
    if (p.kind === 'list') segs.push(encodeURIComponent(p.treeParent ?? p.node ?? p.type))
    if (p.kind === 'doc') {
      // The list this doc was opened from: the nearest one to its left.
      const list = panes.slice(0, i).reverse().find((x) => x.kind === 'list')
      let params = p.parentRefPath
        ? `,type=${encodeURIComponent(p.type)},parentRefPath=${encodeURIComponent(p.parentRefPath)}`
        : p.node || (list?.kind === 'list' && list.type === p.type)
          ? ''
          : `,type=${encodeURIComponent(p.type)}`
      if (p.view) params += `,view=${encodeURIComponent(p.view)}`
      if (p.inspect) params += inspectOut(p.inspect)
      if (p.rev) params += `,rev=${encodeURIComponent(p.rev)}`
      if (p.path) params += `,path=${encodeURIComponent(p.path)}`
      if (p.template) params += `,template=${encodeURIComponent(p.template)}${p.templateParams && Object.keys(p.templateParams).length ? `,${paramsOut(p.templateParams)}` : ''}`
      // A sibling of the same doc carries only its own params, like Sanity's "|,": its
      // view, inspector, revision and focused field path.
      if (p.sibling) {
        let own = p.view ? `,view=${encodeURIComponent(p.view)}` : ''
        if (p.inspect) own += inspectOut(p.inspect)
        if (p.rev) own += `,rev=${encodeURIComponent(p.rev)}`
        if (p.path) own += `,path=${encodeURIComponent(p.path)}`
        segs[segs.length - 1] += `|,${own.slice(1)}`
      }
      else segs.push(encodeURIComponent(p.node ?? p.id) + params)
    }
  }
  return segs.length ? `/structure/${segs.join(';')}` : '/structure'
}

/** The last pane of the split group `index` is in (itself when not split). */
export function groupEnd(panes: Pane[], index: number) {
  let end = index
  while (panes[end + 1]?.kind === 'doc' && (panes[end + 1] as {sibling?: boolean}).sibling) end++
  return end
}
/** Whether pane `index` shares its segment with another (a split). */
export const isSplit = (panes: Pane[], index: number) => {
  const p = panes[index]
  return p.kind === 'doc' && (!!p.sibling || groupEnd(panes, index) > index)
}

/** Href for opening `next` to the right of pane `index`'s group (everything right of it is replaced). */
export const openAfter = (panes: Pane[], index: number, next: Pane) => panesPath([...panes.slice(0, groupEnd(panes, index) + 1), next])
/** Href for "Split pane right": the same doc again, beside it in its group. */
export function splitRight(panes: Pane[], index: number) {
  const p = panes[index] as Extract<Pane, {kind: 'doc'}>
  // The new pane opens on the editor's view, without the left one's inspector, revision or focused field path.
  return panesPath([...panes.slice(0, index + 1), {...p, sibling: true, inspect: undefined, rev: undefined, path: undefined}, ...panes.slice(index + 1)])
}
/** Href for "Close split pane": drop just this one; the next sibling takes its place. */
export function closeSplit(panes: Pane[], index: number) {
  const rest = panes.filter((_, i) => i !== index)
  const p = panes[index] as Extract<Pane, {kind: 'doc'}>
  const heir = rest[index]
  if (!p.sibling && heir?.kind === 'doc') rest[index] = {...heir, sibling: undefined}
  return panesPath(rest)
}
/** Href for showing pane `index` in another view ('' = the editor). */
export function withView(panes: Pane[], index: number, view: string) {
  return panesPath(panes.map((p, i) => (i === index && p.kind === 'doc' ? {...p, view: view || undefined} : p)))
}
/** Href for pane `index` with some of its params changed (undefined removes one). */
export function withParams(panes: Pane[], index: number, params: {inspect?: string; rev?: string; path?: string}) {
  return panesPath(panes.map((p, i) => (i === index && p.kind === 'doc' ? {...p, ...params} : p)))
}
/** Href for closing pane `index` and everything to its right. */
export const closeFrom = (panes: Pane[], index: number) => panesPath(panes.slice(0, index))

export const paneKey = (p: Pane) =>
  p.kind === 'types' ? 'types' : p.kind === 'menu' || p.kind === 'component' ? `${p.kind}:${p.node}` : p.kind === 'list' ? `list:${[p.type, p.node, p.treeParent].filter(Boolean).join(':')}` : `doc:${p.id}`
/** A pane's key at its place in the chain. The place comes first: after the id, `doc:a1` + 2 read as `doc:a` + 12. */
export const paneKeyAt = (pane: Pane, index: number) => `${index}:${paneKey(pane)}`
