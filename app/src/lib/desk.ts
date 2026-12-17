// B12: the declared desk. A workspace with a `deskStructure` document gets its
// panes from Barkpark's resolved tree (GET /v1/structure/:dataset), the way a
// Sanity Studio gets them from its structure builder: nested lists, titled
// dividers, filtered and ordered type lists, pinned singletons and a
// parent-child tree. Without one, nothing here runs and the type list stays.
import {parseDocSegments, parsePanes, safeDecode, type Pane} from './panes.ts'
import type {Sort, View} from './list-prefs.ts'
import type {ComponentType} from 'react'

/**
 * Barkpark's filter shape, as the query API reads it: {field: {op: value}}, plus an optional
 * `$or` group (Barkpark #23981): a list of such maps, the row matching any one, as Sanity's
 * `(!defined(x) || x == "")` desk filters. A bare null on a field is shorthand for
 * `{is: "null"}`, which matches a missing field or an explicit JSON null.
 */
export type DeskFilter = {[field: string]: Record<string, unknown> | DeskFilter[] | null}
export type DeskNode = {
  id: string
  type: 'list' | 'divider' | 'document' | 'document_type_list' | 'component'
  title?: string
  /**
   * component, a studio config item only (Sanity's `S.component(MyPane)`): drawn as a pane of
   * its own, under the item's title (or `paneTitle`), at its own place in the URL.
   */
  component?: ComponentType
  icon?: string
  /** The icon's SVG body, added by the server ('' for an unknown name; server/desk-icons.ts). */
  iconSvg?: string
  /** document, document_type_list: the schema type. */
  typeName?: string
  /** document: the pinned singleton's id. */
  docId?: string
  filter?: DeskFilter
  orderings?: {field: string; direction: 'asc' | 'desc'}[]
  /**
   * document_type_list: a parent-child tree over this reference field. `filter` (Barkpark's tree
   * filter) narrows every level, as it narrows the root through `filter`. `op: 'has'`: the
   * parents are an array of references (Barkpark's parentOp has), so a level reads `has`.
   */
  tree?: {parent: string; filter?: DeskFilter; op?: 'has'}
  /**
   * document_type_list (J18, Sanity's `.child((id) => S.documentList()…)`): a row opens the
   * `typeName` docs whose `field` points at it, and that list's "+" starts `template` with
   * `{[param]: the row's id}`. `op: 'has'`: `field` is an array of references (Sanity's
   * `.filter('$id in categories[]._ref')`), so the list reads `has` instead of `eq`.
   */
  child?: {typeName: string; title?: string; field: string; op?: 'has'; template?: {id: string; param: string}}
  /** A list with a `child`: its own pane's title ("Authors"), when not its row's ("Posts by author"). */
  listTitle?: string
  /**
   * A declared list's own pane title, when not its row's (Barkpark's `paneTitle`): Sanity's
   * `S.listItem().title('Med anmeldelser').child(S.documentTypeList('product').title('Produkter med anmeldelser'))`.
   */
  paneTitle?: string
  /**
   * document_type_list: the fields its "+" starts a document with (Barkpark's `initialValues`,
   * Sanity's initialValueTemplates): «Landingssider» → {pageType: 'landingPage'}.
   */
  initialValues?: Record<string, unknown>
  /**
   * document_type_list, a studio config item (Sanity's `.initialValueTemplates([...])`): the
   * template ids its "+" offers, in this order (a type's own id, a language's, a config
   * template's). `[]`: no "+". Absent: every way to start the type.
   */
  templates?: string[]
  /** document_type_list, a studio config item (Sanity's `.defaultLayout('detail')`): the layout it opens in. */
  defaultLayout?: 'default' | 'detail'
  items?: DeskNode[]
}

/** The query API's filter operators (Barkpark's 400 lists them). A desk filter using another can't be listed yet. */
// referencedBy / notReferencedBy: barkpark#22134; notContains / nhas: barkpark#22106;
// neqOrMissing (GROQ's !=, a missing field counts as not equal): barkpark#23913.
// countEq…countLte (array length; no array counts 0): barkpark#22106, a has-tree's root.
const QUERY_OPS = new Set(['eq', 'neq', 'neqOrMissing', 'in', 'nin', 'has', 'nhas', 'hasStrong', 'contains', 'notContains', 'startsWith', 'endsWith', 'gt', 'gte', 'lt', 'lte', 'is', 'referencedBy', 'notReferencedBy', 'countEq', 'countNeq', 'countGt', 'countGte', 'countLt', 'countLte'])

/**
 * The tree as this studio shows it. Plugin links and plugin lists are LiveView
 * pages (admin console, sheets): out of scope for this studio (JOURNEYS.md,
 * Barkpark-native track), so they go, and so do the dividers they leave
 * leading, trailing or doubled.
 */
/**
 * The desk the first pane shows (owner's call, B12): a declared desk is the whole desk,
 * exactly as declared; the studio config's own items (J18) show only when none is declared.
 */
export function rootDesk(declared: DeskNode | null | undefined, own: DeskNode | null): DeskNode | null {
  return declared ?? own
}

export function normalizeDesk(raw: unknown): DeskNode {
  const node = raw as DeskNode & {items?: unknown[]}
  const kept = (node.items ?? [])
    .map((i) => i as DeskNode)
    .filter((i) => i.type === 'list' || i.type === 'divider' || i.type === 'document' || i.type === 'document_type_list')
    .map((i) => (i.type === 'list' ? normalizeDesk(i) : i))
    // A list left empty (Barkpark's Plugins tier, once its plugin rows go) is dropped too.
    .filter((i) => i.type !== 'list' || (i.items?.length ?? 0) > 0)
  const items: DeskNode[] = []
  for (const i of kept) {
    if (i.type === 'divider' && (items.length === 0 || items[items.length - 1].type === 'divider')) continue
    items.push(i)
  }
  while (items.length && items[items.length - 1].type === 'divider') items.pop()
  return {...node, items}
}

/** The title of the pane a desk node opens: its paneTitle, else its row title. */
export const paneTitleOf = (node: DeskNode | undefined) => node?.paneTitle || node?.title

/**
 * What a list's "+" puts on the new document: the node's initialValues, so a page made from
 * «Landingssider» is a landing page and shows in that list. A child list's "+" (J18) starts
 * its template instead.
 */
export function newDocPreset(node: DeskNode | undefined, childTemplate: boolean): Record<string, unknown> {
  if (childTemplate || !node?.initialValues || typeof node.initialValues !== 'object') return {}
  return node.initialValues
}

/**
 * The ways a list's "+" offers to start a document: the ones the node's `templates` names,
 * in its order (an id with no such choice is skipped), or all of them when it names none.
 * An empty result hides the "+".
 */
export function listChoices<C extends {id: string}>(node: DeskNode | undefined, choices: C[]): C[] {
  const ids = node?.templates
  if (!Array.isArray(ids)) return choices
  return ids.flatMap((id) => choices.find((c) => c.id === id) ?? [])
}

/** Every desk node by id (ids are unique in Barkpark's tree). */
export function deskIndex(root: DeskNode): Map<string, DeskNode> {
  const out = new Map<string, DeskNode>()
  const walk = (n: DeskNode) => {
    out.set(n.id, n)
    for (const i of n.items ?? []) walk(i)
  }
  walk(root)
  return out
}

/**
 * Where an edit intent opens under a declared desk, as Sanity resolves one to the first node
 * that can show the doc: its pinned singleton, else the first list of its type, in desk order.
 * A tree or child list is passed over (an id there opens a level, not the doc). Undefined: none.
 */
export function intentPanes(root: DeskNode, type: string, id: string): Pane[] | undefined {
  const chain = new Map<string, Pane[]>()
  const walk = (n: DeskNode, menus: Pane[]) => {
    for (const i of n.items ?? []) {
      chain.set(i.id, menus)
      if (i.type === 'list') walk(i, [...menus, {kind: 'menu', node: i.id}])
    }
  }
  walk(root, [{kind: 'types'}])
  const nodes = [...deskIndex(root).values()].filter((n) => chain.has(n.id) && n.typeName === type)
  const pinned = nodes.find((n) => n.type === 'document' && (n.docId ?? n.id) === id)
  if (pinned) return [...chain.get(pinned.id)!, {kind: 'doc', id, type, node: pinned.id}]
  const list = nodes.find((n) => n.type === 'document_type_list' && !n.tree && !n.child)
  return list && [...chain.get(list.id)!, {kind: 'list', type, node: list.id}, {kind: 'doc', id, type}]
}

/** A desk filter's operators the query API does not have (the list can't be read until it does). */
export function unsupportedOps(filter: DeskFilter | undefined): string[] {
  return Object.entries(filter ?? {}).flatMap(([field, ops]) => {
    if (field === '$or') return Array.isArray(ops) ? ops.flatMap(unsupportedOps) : [field]
    if (Array.isArray(ops)) return [field]
    return Object.keys(ops ?? {}).filter((op) => !QUERY_OPS.has(op))
  })
}

/**
 * Whether Barkpark refused a list read because it does not take `$or` groups: a
 * server older than Barkpark #23981 answers 400 naming `$or`. The list then shows the
 * unsupported-filter advisory instead of failing.
 */
export function orGroupRefused(filter: DeskFilter | undefined, status: number, body: unknown): boolean {
  if (status !== 400 || !filter || !('$or' in filter)) return false
  const error = (body as {error?: {message?: unknown; details?: unknown}} | null)?.error
  return JSON.stringify([error?.message, error?.details]).includes('$or')
}

/** A desk list's filter as query parameters, with `$or` branches indexed as Barkpark reads them. */
export function deskFilterParams(filter?: DeskFilter, prefix = 'filter'): string {
  return Object.entries(filter ?? {})
    .flatMap(([field, ops]) => {
      if (field === '$or' && Array.isArray(ops)) return ops.map((branch, i) => deskFilterParams(branch, `${prefix}[$or][${i}]`))
      if (Array.isArray(ops)) return []
      return Object.entries(ops ?? {is: 'null'}).map(([op, v]) => `&${prefix}[${encodeURIComponent(field)}][${encodeURIComponent(op)}]=${encodeURIComponent(String(v))}`)
    })
    .join('')
}

/**
 * Whether `doc` belongs in a list read with `filter`, as the query API decides it: true or
 * false when this studio can tell, undefined when only Barkpark can (an operator not mirrored
 * here, a token such as `$today`). A saved document goes only into the cached lists it fits
 * (barkpark#26358). Fields read as Barkpark names them (`content.parent._ref`); scalar ops
 * compare scalar values at the exact path (matching `jsonb_extract_path_text`), while array
 * membership (`in`, `has`, `nhas`) also matches reference elements by `_ref`.
 */
export function deskFilterMatches(doc: Record<string, unknown>, filter: DeskFilter | undefined): boolean | undefined {
  return all(Object.entries(filter ?? {}).map(([field, ops]) => {
    if (field === '$or') return Array.isArray(ops) ? any(ops.map((branch) => deskFilterMatches(doc, branch))) : undefined
    if (Array.isArray(ops)) return undefined
    const value = valueAt(doc, field)
    return all(Object.entries(ops ?? {is: 'null'}).map(([op, operand]) => opMatches(op, value, operand)))
  }))
}

const all = (xs: (boolean | undefined)[]) => (xs.includes(false) ? false : xs.includes(undefined) ? undefined : true)
const any = (xs: (boolean | undefined)[]) => (xs.includes(true) ? true : xs.includes(undefined) ? undefined : false)
const valueAt = (doc: Record<string, unknown>, field: string): unknown =>
  field.replace(/^content\./, '').split('.').reduce<unknown>((at, k) => (at && typeof at === 'object' && !Array.isArray(at) ? (at as Record<string, unknown>)[k] : undefined), doc)
/** A JSON scalar as query text; objects and arrays are not unwrapped for scalar path ops. */
const scalarText = (v: unknown): string | undefined =>
  typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? String(v) : undefined
/** An array element as query text: scalar value or a reference object's `_ref` id. */
const elementText = (v: unknown): string | undefined => {
  const s = scalarText(v)
  if (s !== undefined) return s
  const id = (v as {_ref?: unknown} | null)?._ref
  return typeof id === 'string' ? id : undefined
}

function opMatches(op: string, value: unknown, operand: unknown): boolean | undefined {
  if (typeof operand === 'string' && operand.startsWith('$')) return undefined
  const missing = value === undefined || value === null
  const v = Array.isArray(value) ? undefined : scalarText(value)
  const want = String(operand)
  const members = () => (Array.isArray(operand) ? operand.map((x) => String(x).trim()) : want.split(',').map((s) => s.trim()))
  const items = Array.isArray(value) ? value.map(elementText) : undefined
  switch (op) {
    case 'is': return want === 'null' ? missing : want === 'notnull' ? !missing : undefined
    case 'eq': return missing ? false : v === undefined ? undefined : v === want
    case 'neq': return missing ? false : v === undefined ? undefined : v !== want
    case 'neqOrMissing': return missing ? true : v === undefined ? undefined : v !== want
    case 'in': {
      if (missing) return false
      if (items) {
        const set = members()
        return items.some((x) => x !== undefined && set.includes(x))
      }
      return v === undefined ? undefined : members().includes(v)
    }
    case 'has': return missing ? false : items ? items.includes(want) : undefined
    case 'nhas': return missing ? true : items ? !items.includes(want) : undefined
    default: return undefined
  }
}

/** What a list pane reads: the node's filter, or one tree level's children. */
export function listFilter(node: DeskNode | undefined, treeParent?: string): DeskFilter | undefined {
  if (node?.child && treeParent) return {[node.child.field]: {[node.child.op ?? 'eq']: treeParent}}
  if (node?.tree && treeParent) return {...node.tree.filter, [node.tree.parent]: {[node.tree.op ?? 'eq']: treeParent}}
  return node?.filter
}

/**
 * What an empty list says, as Sanity's document list pane: a search that found nothing,
 * a type's own list with no documents, or a filtered list (a desk list's `filter`, a child
 * list) whose filter leaves none. The type may well have documents then.
 */
export const emptyListText = (searching: boolean, filter: DeskFilter | undefined): 'No results found' | 'No documents of this type' | 'No matching documents' =>
  searching ? 'No results found' : filter && Object.keys(filter).length ? 'No matching documents' : 'No documents of this type'

/** The node's first ordering as a list sort, when the list menu has the same one. */
export function deskSort(node: DeskNode | undefined): Sort | undefined {
  const o = node?.orderings?.[0]
  if (!o) return undefined
  if (node!.orderings!.length === 1) {
    if (o.field === 'title' && o.direction === 'asc') return 'title'
    if (o.field === '_updatedAt' && o.direction === 'desc') return 'updated'
    if (o.field === '_createdAt' && o.direction === 'desc') return 'created'
  }
  // J55: any other declared order opens as is (Sanity's defaultOrdering), e.g. "year:desc".
  return node!.orderings!.map((x) => `${x.field}:${x.direction}`).join(',') as Sort
}

/**
 * J55: the sort the list menu's Default sort returns to (Sanity's defaultOrdering):
 * the node's declared order, else Last edited ('updated', list-prefs' DEFAULT_SORT;
 * not imported, as that file pulls in the server functions).
 */
export function defaultSortOf(node: DeskNode | undefined): Sort {
  return deskSort(node) ?? 'updated'
}

/**
 * The view a list opens in, and Default view returns to (Sanity's defaultLayout): 'detail'
 * opens two-line rows, anything else the compact list ('compact', list-prefs' DEFAULT_VIEW).
 */
export function defaultViewOf(node: DeskNode | undefined): View {
  return node?.defaultLayout === 'detail' ? 'detailed' : 'compact'
}

/** A URL segment's node or doc id. A broken escape (`a%E0`) stays as typed, as in parsePanes. */
const idOf = (seg = '') => safeDecode(seg.split('|')[0]!.split(',')[0]!)

/** Whether a /structure URL starts at one of these items (the studio config's own, J18). */
export function startsAt(items: DeskNode[], splat: string | undefined): boolean {
  const first = idOf((splat ?? '').split(';')[0])
  return items.some((i) => i.id === first && i.type !== 'divider')
}

/**
 * A /structure URL read against the desk. Segment by segment: a desk list opens
 * a menu, a type list a list, a singleton its doc; in a tree, an id opens that
 * category's children, and the category's own id again opens the category
 * (Sanity's buildCategoryTree: the parent row on top, its children below).
 * Docs follow as in parsePanes. A first segment that is no desk node (a type
 * name from search or an old link) reads as before, so those links keep working.
 */
export function parseDeskPanes(splat: string | undefined, root: DeskNode): Pane[] {
  const segs = (splat ?? '').split(';').filter(Boolean)
  const panes: Pane[] = [{kind: 'types'}]
  if (!segs.length) return panes
  if (!root.items?.some((i) => i.id === idOf(segs[0]) && i.type !== 'divider')) return parsePanes(splat)
  let menu: DeskNode | undefined = root
  let list: {node?: DeskNode; type: string; treeParent?: string} | undefined
  for (let i = 0; i < segs.length; i++) {
    const id = idOf(segs[i])
    if (menu) {
      const child: DeskNode | undefined = menu.items?.find((n) => n.id === id && n.type !== 'divider')
      if (!child) break
      if (child.type === 'list') {
        panes.push({kind: 'menu', node: child.id})
        menu = child
        continue
      }
      // A custom component pane (Sanity's S.component()) opens nothing further.
      if (child.type === 'component') {
        panes.push({kind: 'component', node: child.id})
        break
      }
      menu = undefined
      if (child.type === 'document') {
        // The segment names the desk node; the doc (and any split sibling of it) is the singleton.
        const type = child.typeName ?? ''
        const group = segs[i].split('|').length
        const docs = parseDocSegments(segs.slice(i), type)
        panes.push(...docs.map((d, k) => (k < group ? {...d, id: d.id === child.id ? child.docId ?? d.id : d.id, node: k === 0 ? child.id : undefined} : d)))
        break
      }
      list = {node: child, type: child.typeName ?? ''}
      panes.push({kind: 'list', type: list.type, node: child.id})
      continue
    }
    // A child list (J18): the row's id opens the docs that point at it.
    const childOf = list?.node?.child && !list.treeParent ? list.node : undefined
    if (list && childOf) {
      list = {node: childOf, type: childOf.child!.typeName, treeParent: id}
      panes.push({kind: 'list', type: list.type, node: childOf.id, treeParent: id})
      continue
    }
    const treeNode = list?.node?.tree ? list.node : undefined
    if (list && treeNode && id !== list.treeParent) {
      list = {...list, treeParent: id}
      panes.push({kind: 'list', type: list.type, node: treeNode.id, treeParent: id})
      continue
    }
    panes.push(...parseDocSegments(segs.slice(i), list?.type ?? ''))
    break
  }
  return panes
}
