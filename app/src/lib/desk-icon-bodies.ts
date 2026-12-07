/**
 * A desk tree (or its "…Rest" rows) with each named icon's SVG body as `iconSvg` ('' for a
 * name the table lacks), so the client draws them without the icon table: its 237 bodies
 * (96 KB) were in every page's first chunk (components/DeskIcon.tsx). The server passes
 * lib/desk-icons.json (server/schemas.ts).
 */
export function withIconBodies<T>(node: T, bodies: Record<string, string>): T {
  if (Array.isArray(node)) return node.map((n) => withIconBodies(n, bodies)) as T
  if (!node || typeof node !== 'object') return node
  // iconSvg is drawn as markup: it only ever comes from the table, by an own key. One the
  // desk itself carries (it is content) is dropped, and `__proto__` or `constructor` is no name.
  const {iconSvg: _carried, ...rest} = node as {iconSvg?: unknown; icon?: unknown; items?: unknown}
  const svg = typeof rest.icon === 'string' ? (Object.hasOwn(bodies, rest.icon) ? bodies[rest.icon]! : '') : undefined
  return {...rest, ...(svg !== undefined && {iconSvg: svg}), ...(Array.isArray(rest.items) && {items: rest.items.map((i) => withIconBodies(i, bodies))})} as T
}

/**
 * A field tree with each select option's icon as its SVG body, the same way: an array's member
 * types named by a select (decision 0005) show their icons in the insert menu's list and grid.
 * A select field draws them in its dropdown, its radios and a list row's media (lib/list-options.ts).
 * Only an entry of an `options` list, Barkpark's `options: [...]` or Sanity's `options.list`
 * ({value, icon}), gets one; such an entry's carried `iconSvg` is dropped. Nothing else
 * changes (an initial value is content and stays as written).
 */
export function withOptionIconBodies<T>(node: T, bodies: Record<string, string>, option: boolean | 'options' = false): T {
  if (Array.isArray(node)) return node.map((n) => withOptionIconBodies(n, bodies, option === true)) as T
  if (!node || typeof node !== 'object') return node
  const src = node as Record<string, unknown>
  if (option === true && typeof src.value === 'string') {
    const {iconSvg: _carried, ...rest} = src
    return (typeof rest.icon === 'string' ? {...rest, iconSvg: Object.hasOwn(bodies, rest.icon) ? bodies[rest.icon]! : ''} : rest) as T
  }
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(src)) out[k] = k === 'initialValue' || k === 'initialValues' ? v : withOptionIconBodies(v, bodies, k === 'options' ? (Array.isArray(v) || 'options') : option === 'options' && k === 'list')
  return out as T
}
