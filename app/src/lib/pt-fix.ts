// A stored Portable Text value the editor can't read (its 'invalid value' event) comes with
// the editor's resolution, as Sanity's 'Invalid Portable Text value' card offers it: what is
// wrong, and patches that fix it. These apply the patches to the stored value (pure), and
// name the problem and its fix in the studio's words (English keys for t(), i18n/nb).

// A range ([0, 5]) is a segment the editor's patches can hold; none of these apply to one.
type Seg = string | number | {_key: string} | [number | '', number | '']
export type FixPatch = {type: string; path: Seg[]; value?: unknown; items?: unknown[]; position?: string}

const FAIL = Symbol('fail')
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Where `seg` points in `node`: an index of a list, a property of an object, or null. */
function indexOf(node: unknown, seg: Seg): number | string | null {
  if (Array.isArray(node)) {
    const i = typeof seg === 'number' ? (seg < 0 ? node.length + seg : seg) : isObj(seg) ? node.findIndex((x) => isObj(x) && x._key === seg._key) : -1
    return i >= 0 && i < node.length ? i : null
  }
  return isObj(node) && typeof seg === 'string' ? seg : null
}

const replace = (node: unknown, at: number | string, v: unknown): unknown => {
  if (Array.isArray(node)) return node.map((x, i) => (i === at ? v : x))
  return {...(node as Record<string, unknown>), [at]: v}
}

/** The last step of a patch, on the list or object that holds what its path names. */
function leaf(node: unknown, seg: Seg, p: FixPatch): unknown {
  if (p.type === 'insert') {
    if (!Array.isArray(node) || !Array.isArray(p.items) || (p.position !== 'before' && p.position !== 'after')) throw FAIL
    // An index past the end (after 0 in an empty list, as the editor sends it) appends.
    const at = typeof seg === 'number' ? Math.min(Math.max(seg < 0 ? node.length + seg : seg, 0), node.length) : indexOf(node, seg)
    if (typeof at !== 'number') throw FAIL
    const i = p.position === 'before' ? at : Math.min(at + 1, node.length)
    return [...node.slice(0, i), ...p.items, ...node.slice(i)]
  }
  const at = indexOf(node, seg)
  if (p.type === 'unset') {
    if (at === null) return node
    if (Array.isArray(node)) return node.filter((_, i) => i !== at)
    const {[at]: _gone, ...rest} = node as Record<string, unknown>
    return rest
  }
  if (at === null) throw FAIL
  const here = (node as Record<string | number, unknown>)[at]
  if (p.type === 'set') return replace(node, at, p.value)
  if (p.type === 'setIfMissing') return here === undefined ? replace(node, at, p.value) : node
  throw FAIL
}

function apply(node: unknown, path: Seg[], p: FixPatch): unknown {
  if (!path.length) {
    if (p.type === 'set') return p.value
    if (p.type === 'setIfMissing') return node === undefined ? p.value : node
    if (p.type === 'unset') return undefined
    throw FAIL
  }
  const [seg, ...rest] = path
  if (!rest.length) return leaf(node, seg, p)
  const at = indexOf(node, seg)
  if (at === null) throw FAIL
  return replace(node, at, apply((node as Record<string | number, unknown>)[at], rest, p))
}

/** `value` with the resolution's patches applied in order, or null when one can't apply. */
export function applyFix(value: unknown, patches: readonly FixPatch[]): unknown {
  try {
    return patches.reduce<unknown>((v, p) => apply(v, p.path, p), value)
  } catch (e) {
    if (e === FAIL) return null
    throw e
  }
}

// The editor's resolution kinds (its i18n keys, inputs.portable-text.invalid-value.<kind>.*):
// what is wrong, and what the fix button says.
export const FIX_WORDS: Record<string, [description: string, action: string]> = {
  'not-an-array': ['The value must be a list of blocks.', 'Unset the value'],
  'not-an-object': ['Block {index} is not an object.', 'Remove the item'],
  'missing-key': ['Block {index} is missing its key.', 'Add a key'],
  'incorrect-block-type': ['Block {key} has the wrong type name. The schema calls it {expectedTypeName}.', 'Use type {expectedTypeName}'],
  'missing-block-type': ['Block {key} has no type name. The schema calls it {expectedTypeName}.', 'Use type {expectedTypeName}'],
  'disallowed-type': ['Block {key} has the type {typeName}, which this field does not allow.', 'Remove the block'],
  'missing-type': ['Block {key} has no type.', 'Remove the block'],
  'missing-or-invalid-children': ['The children of block {key} are not a list.', 'Reset the children'],
  'empty-children': ['Block {key} has no text span.', 'Insert empty text span'],
  'orphaned-mark-defs': ['Block {key} holds marks no text uses: {unusedMarkDefs}.', 'Remove the unused marks'],
  'non-object-child': ['Item {index} in block {key} is not an object.', 'Remove the item'],
  'missing-child-key': ['Item {index} in block {key} is missing its key.', 'Add a key'],
  'invalid-span-text': ['Span {childKey} in block {key} has no text.', 'Set empty text value'],
  'disallowed-child-type': ['Item {childKey} in block {key} has the type {childType}, which this field does not allow.', 'Remove the item'],
  'missing-child-type': ['Item {childKey} in block {key} has no type.', 'Remove the item'],
}

type Resolution = {description: string; action: string; i18n?: {description: string; values?: Record<string, string | number | string[]>}}

/**
 * The words for a resolution: English keys for t() and their values (a position counts from 1,
 * a list joins), or, for a kind not listed, the editor's own English with no values.
 */
export function fixWords(r: Resolution): {description: string; action: string; vars: Record<string, string | number>} {
  const kind = /^inputs\.portable-text\.invalid-value\.([a-z-]+)\.description$/.exec(r.i18n?.description ?? '')?.[1]
  const words = kind ? FIX_WORDS[kind] : undefined
  if (!words) return {description: r.description, action: r.action, vars: {}}
  const vars: Record<string, string | number> = {}
  for (const [k, v] of Object.entries(r.i18n?.values ?? {})) vars[k] = Array.isArray(v) ? v.join(', ') : k === 'index' && typeof v === 'number' ? v + 1 : v
  return {description: words[0], action: words[1], vars}
}
