import type {Doc, Field, Rule, Schema, UriRule} from './data'
import {itemPath, refId} from './refs.ts'
import {isCodeField} from './code-input.ts'
import {isTableField, tableBlank} from './table-input.ts'
import {patternProblem, sanityRules} from './validation-rules.ts'
import {crossProblems} from './cross-rules.ts'
import {slugText} from './slug-shape.ts'
import {outsideList} from './list-options.ts'
import {narrowImage, type WidthOf} from './image-min-width.ts'
import {imageRef} from './image.ts'
import {isReferenceMembers, memberFor, memberName, membersOf, mergedReference} from './array-members.ts'
import type {T} from './i18n'

// The schema's validation rules, checked as you type, with Sanity's wording.
// Barkpark keeps rules as data on each field: a map or a list of maps
// (`{required, min, max, pattern, unique, level, message}`, Barkpark's
// docs/contracts/schema-reference.md), and Sanity's other rule builders (lib/validation-rules). J13: only errors block publishing;
// a warning or an info is shown the same ways in its own colour.
export type Level = 'error' | 'warning' | 'info'
/**
 * `parents`: the titles of the objects the field sits in (Sanity's "Seo / Meta Title").
 * `parse`: an input's unreadable text (lib/parse-errors), shown as an error but, as Sanity's, not blocking Publish.
 */
export type Problem = {path: string; title: string; message: string; level: Level; parents?: string[]; group?: string; parse?: true}
/** A referenced doc as the cache has it: null = no such doc, undefined = still loading. `field`: the reference field it was asked for, at any depth. */
export type RefTarget = (id: string, field: Field) => Doc | null | undefined

// The messages are English keys; `validate` takes the render's translate (B01).
const english: T = (en, vars) => (vars ? en.replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all)) : en)

const blank = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)
// Barkpark's levels too: warning and info never block a save or a publish (barkpark#22125).
const levelOf = (r: Rule): Level => (r.level === 'warning' || r.level === 'warn' ? 'warning' : r.level === 'info' ? 'info' : 'error')
const rulesOf = (field: Field): Rule[] => (Array.isArray(field.validation) ? field.validation : field.validation ? [field.validation] : [])

/**
 * Whether this person cannot change the field at `at` here (hidden or read-only): the form's
 * rule, conditions.ts fieldState, as the pane asks it with the person and the studio config.
 */
export type Shut = (f: Field, at: {path: string; value: unknown; parent?: Record<string, unknown>}) => boolean
const open: Shut = () => false

/** A value as JSON with every object's keys sorted, so {a, b} and {b, a} read alike (Sanity's deep-equal for Rule.unique). */
const keyOrderFree = (v: unknown) => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x))

/** Where a field sits: the object around it, the rule to ask, whether an object around it is shut already (readOnly or hidden for this person), and what is known of an image's width. */
type Scope = {ask: Shut; parent?: Record<string, unknown>; shut: boolean; widthOf?: WidthOf}

function check(field: Field, value: unknown, path: string, parents: string[], group: string | undefined, out: Problem[], target: RefTarget | undefined, t: T, at: Scope) {
  const title = field.title ?? field.name
  const push = (rule: Rule, message: string, where = path) => out.push({path: where, title, message: rule.message ?? message, level: levelOf(rule), ...(parents.length ? {parents} : {}), group})
  const rules = rulesOf(field)
  const required = rules.find((r) => r.required)
  // A code object with no code in it is empty too (its language alone is not a value).
  // So is a table with no text in any cell, and a Sanity-shaped slug with no `current` text.
  if (required && (blank(value) || (isCodeField(field) && blank((value as {code?: unknown}).code)) || (isTableField(field) && tableBlank(value)) || (field.type === 'slug' && !slugText(value)))) return push(required, t('Required'))
  if (blank(value)) return
  const shut = at.shut || at.ask(field, {path, value, parent: at.parent})
  // A slug's text is its `current` when Sanity-shaped.
  const text = typeof value === 'string' ? value : field.type === 'slug' && typeof (value as {current?: unknown})?.current === 'string' ? (value as {current: string}).current : undefined
  for (const r of rules) {
    // Sanity's Rule.regex, named or inverted (Barkpark enforces a plain `pattern` on write).
    const mismatch = text !== undefined && text !== '' ? patternProblem(r, text, t) : undefined
    if (mismatch) push(r, mismatch)
    // An arrayOf with no two items alike (Sanity's Rule.unique()): the same reference or value.
    // As Sanity's, each duplicated item is marked on its own row; the list lights through markedAt.
    if (r.unique && Array.isArray(value)) {
      const seen = value.map((it) => refId(it) ?? keyOrderFree(it && typeof it === 'object' ? {...(it as object), _key: undefined} : it))
      const count = new Map<string, number>()
      for (const s of seen) count.set(s, (count.get(s) ?? 0) + 1)
      value.forEach((it, i) => (count.get(seen[i]) ?? 0) > 1 && push(r, t("Can't be a duplicate"), itemPath(path, it, i)))
    }
    // A number min / max is a length or a number; a string one on a date is a date (lib/validation-rules).
    const [min, max] = [typeof r.min === 'number' ? r.min : undefined, typeof r.max === 'number' ? r.max : undefined]
    // Sanity applies Rule.min / max to any number: number, integer and float alike.
    if (['number', 'integer', 'float'].includes(field.type) && typeof value === 'number') {
      if (max !== undefined && value > max) push(r, t('Must be lower than or equal to {max}', {max}))
      if (min !== undefined && value < min) push(r, t('Must be greater than or equal to {min}', {min}))
    } else if (typeof value === 'string') {
      if (max !== undefined && value.length > max) push(r, t('Must be at most {max} characters long', {max}))
      if (min !== undefined && value.length < min) push(r, t('Must be at least {min} characters long', {min}))
    } else if (Array.isArray(value)) {
      // An array's item count, as you type (Sanity's); Barkpark's save says the same after.
      if (max !== undefined && value.length > max) push(r, t('Must have at most {max} items', {max}))
      if (min !== undefined && value.length < min) push(r, t('Must have at least {min} items', {min}))
    }
    for (const message of sanityRules(field, r, value, t)) push(r, message)
  }
  // Sanity's field types carry rules of their own: a URL, an email, a whole number, a date.
  // A url field's `uri` rule (Sanity's Rule.uri) speaks for its shape with its own message and level.
  const uriRule = field.type === 'url' ? rules.find((r) => r.uri && typeof r.uri === 'object') : undefined
  const wrongShape = typeRule(field.type, value, t, uriRule?.uri)
  if (wrongShape) push(uriRule ?? {}, wrongShape)
  // Sanity's rule from options.list (`valid(list)`): a value the list doesn't hold is said, and kept.
  // On a field the editor can't change here (readOnly or hidden for this document) it is a
  // warning, never blocking Publish: a list that changed must not lock anyone out (unlike Sanity).
  if (outsideList(field, value)) push({level: shut ? 'warning' : 'error'}, notAllowed(value, t))
  // An image narrower than options.minWidth: a warning only, its own words (lib/image-min-width).
  const narrow = narrowImage(field.type, field.options, value, at.widthOf, t)
  if (narrow) out.push(narrowWarning({path, title, message: narrow, level: 'warning', ...(parents.length ? {parents} : {}), group}))
  // Sanity: a reference field holding something without a `_ref` (a bare {_type: 'reference'}) is not one.
  if (field.type === 'reference' && !refId(value)) push({}, t('Must be a reference to a document'))
  // Sanity: a strong reference must point at a published doc (a missing one fails the same
  // way), a bare id or Sanity's object alike. A weak field's may point anywhere (Sanity's).
  const ref = field.type === 'reference' && !field.weak ? refId(value) : undefined
  if (ref && target) {
    const doc = target(ref, field)
    if (doc === null || doc?._hasPublished === false) push({}, t('Referenced document must be published'))
  }
  // Sanity: an empty row in an array of references is an error on that row, one reference member or several.
  if ((field.of?.type === 'reference' || isReferenceMembers(membersOf(field))) && Array.isArray(value))
    value.forEach((it, i) => refId(it) || out.push({path: itemPath(path, it, i), title, message: t('Must be a reference to a document'), level: 'error', ...(parents.length ? {parents} : {}), group}))
  // An image's own fields (alt, caption) as an object's, once it has a file: Sanity asks
  // nothing of an empty image's alt. An image item in a list comes here too (checkItems).
  if ((field.type === 'composite' && !isCodeField(field) && !isTableField(field)) || (field.type === 'image' && imageRef(value)))
    for (const f of field.fields ?? []) check(f, (value as Record<string, unknown>)?.[f.name], `${path}.${f.name}`, [...parents, title], group, out, target, t, {ask: at.ask, parent: value as Record<string, unknown>, shut, widthOf: at.widthOf})
  // An array's items are checked too (Sanity's "Links / External link / URL"): an object
  // item's fields under the item's kind, a plain item by its type's own rule. A page builder's
  // (several members, HSO's innhold): each item under the member its _type names, that member's
  // title in its parents; an item no member names is not judged (lib/array-members).
  if (Array.isArray(value)) checkItems(membersOf(field), false, value, path, [...parents], title, group, out, target, t, {...at, shut})
  // A rich-text field's blocks are items of its declared block types (blocks.of), walked the same
  // way. Only the image minWidth warning is kept there (HSO's «Bilde» gallery); the other rules
  // inside rich text stay Barkpark's findings (lib/findings). Keep the keyed path so the
  // inspector can open the block and focus its image, falling back to the field for legacy blocks without keys.
  if (field.type === 'richText' && Array.isArray(value)) {
    const found: Problem[] = []
    // No reference target is asked there: nothing in it is judged by one, so nothing is read for it (refsToRead).
    checkItems(blockMembers(field), true, value, path, [...parents], title, group, found, undefined, t, {...at, shut})
    for (const p of found) if (narrowWarnings.has(p)) out.push(inText(p.path.startsWith(`${path}[_key=="`) ? p : {...p, path}))
  }
}

/** Problems that are an image's minWidth warning: what a rich-text field keeps of its blocks' walk. */
const narrowWarnings = new WeakSet<Problem>()
/** Image warnings inside blocks can coexist with a server finding at the same path. */
const textWarnings = new WeakSet<Problem>()
const inText = (p: Problem) => (textWarnings.add(p), p)
/** Whether a problem is an image warning inside rich text. */
export const aboutBlocks = (p: Problem) => textWarnings.has(p)

/**
 * The problems a field's mark shows (components/Fields ProblemMark): its own and its items' (an
 * array's label lights for any row under it, as Sanity's); `within`, a hidden child's too.
 */
export const markedAt = (p: Problem, path: string, within?: boolean) => p.path === path || p.path.startsWith(`${path}[`) || (!!within && p.path.startsWith(`${path}.`))

/**
 * A rich-text field's declared block types as members: an object block (its fields) or an image
 * block. Sanity's usual image member names no name (`{type: 'image', options}`): it is `image`.
 */
function blockMembers(field: Field): Field[] {
  const of = (field.blocks as {of?: unknown} | undefined)?.of
  return (Array.isArray(of) ? of : []).flatMap((d) => {
    if (!d || typeof d !== 'object') return []
    const f = d as Field
    if (typeof f.name !== 'string') return f.type === 'image' ? [{...f, name: 'image'}] : []
    return Array.isArray(f.fields) ? [{...f, type: 'composite'}] : f.type === 'image' ? [f] : []
  })
}

/**
 * The items of an array (or a rich-text field's blocks, `typed`: by _type only, every member
 * titled): each under its member, at its _key path. One walk for both.
 */
function checkItems(members: Field[], typed: boolean, value: unknown[], path: string, parents: string[], title: string, group: string | undefined, out: Problem[], target: RefTarget | undefined, t: T, at: Scope) {
  const shut = at.shut
  // Reference members of the same strength share a target list. With mixed strengths, the
  // item's _type selects the member that controls its publish check.
  const firstWeak = !!members[0]?.weak
  const refMember = !typed && isReferenceMembers(members) && members.every((m) => !!m.weak === firstWeak)
    ? mergedReference(members)
    : undefined
  if (members.length)
    value.forEach((it, i) => {
      const type = it && typeof it === 'object' ? (it as {_type?: unknown})._type : undefined
      const of = refMember ?? (typed ? members.find((m) => memberName(m) === type || m.namedType === type) : memberFor(members, it))
      // Sanity: a strong reference item must point at a published doc, as a reference field
      // must, in its words, on the item (task-e65341609dbe504b). A weak member's may point
      // anywhere and is never asked; an empty row is the rule above's.
      if (of?.type === 'reference') {
        const ref = !of.weak ? refId(it) : undefined
        const doc = ref && target ? target(ref, of) : undefined
        if (doc === null || doc?._hasPublished === false)
          out.push({path: itemPath(path, it, i), title, message: t('Referenced document must be published'), level: 'error', ...(parents.length ? {parents} : {}), group})
        return
      }
      if (!of) return
      const item = itemPath(path, it, i)
      const own = typed || members.length > 1 ? [of.title ?? memberName(of)] : []
      if (of.type === 'composite' && it && typeof it === 'object') {
        const opts = (of.options ?? {}) as {typeField?: string; fieldsByType?: Record<string, string[]>}
        const kind = opts.typeField ? (it as Record<string, unknown>)[opts.typeField] : undefined
        const kindField = opts.typeField ? of.fields?.find((f) => f.name === opts.typeField) : undefined
        const kindTitle = typeof kind === 'string' ? ((kindField?.options as {value: string; title?: string}[] | undefined)?.find((o) => o.value === kind)?.title ?? kind) : undefined
        const shown = typeof kind === 'string' && opts.fieldsByType?.[kind]
        for (const f of of.fields ?? [])
          if (!shown || shown.includes(f.name)) check(f, (it as Record<string, unknown>)[f.name], `${item}.${f.name}`, [...parents, title, ...own, ...(kindTitle ? [kindTitle] : [])], group, out, target, t, {ask: at.ask, parent: it as Record<string, unknown>, shut, widthOf: at.widthOf})
      } else if (of.type !== 'composite') {
        // A plain item (a string, a number, a url) by its member's own rules as well as its
        // type's (Sanity's `of: [{type: 'string', validation: …}]`): required, min, max, pattern
        // at the row's path, under the array's title. In rich text an image block is the image:
        // the row names it under the text field.
        const member = typed ? {...of, title: own[0]!} : {...of, title}
        check(member, it, item, typed ? [...parents, title] : parents, group, out, target, t, {ask: at.ask, shut, widthOf: at.widthOf})
      }
    })
}

const narrowWarning = (p: Problem) => (narrowWarnings.add(p), p)

// A scheme name as the URL parser gives it: lower case, the colon dropped.
const schemeName = (s: string) => s.trim().toLowerCase().replace(/:$/, '')
// A relative address: a path, query or fragment on this site. Never one that names a scheme
// or starts with two slashes (`//evil.com`, `/\\evil.com`: the browser reads those as another host).
const relative = (v: string) => !/^[a-z][a-z0-9+.-]*:/i.test(v) && !/^[\\/]{2}/.test(v) && !/[\s\u0000-\u001f]/.test(v) && URL.canParse(v, 'https://relative.invalid/')

/**
 * A value of the wrong shape for its type, in Sanity's words (its url, email, number and date validators).
 * `uri`: a url field's own `uri` rule (Sanity's Rule.uri): the schemes it takes and whether a relative address is allowed.
 */
function typeRule(type: string, value: unknown, t: T, uri?: UriRule): string | undefined {
  if (type === 'url' && typeof value === 'string') {
    // Sanity's url type: absolute, http or https only unless the field names its schemes, no username or password in it.
    if (uri?.allowRelative && relative(value)) return undefined
    const url = URL.canParse(value) ? new URL(value) : null
    if (!url) return t('Not a valid URL')
    const named = uri?.scheme === undefined ? [] : (Array.isArray(uri.scheme) ? uri.scheme : [uri.scheme]).filter((s) => typeof s === 'string').map(schemeName)
    const schemes = named.length ? named : ['http', 'https']
    if (!schemes.includes(schemeName(url.protocol))) return t('Does not match allowed protocols/schemes')
    if (url.username || url.password) return t('Username/password not allowed')
  }
  if (type === 'email' && typeof value === 'string' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return t('Must be a valid email address')
  if (type === 'integer' && typeof value === 'number' && !Number.isInteger(value)) return t('Must be an integer')
  if ((type === 'date' || type === 'datetime') && typeof value === 'string' && Number.isNaN(Date.parse(value))) return t('Must be a valid ISO-8601 formatted date string')
  return undefined
}

/** Sanity's words for a value outside the list: the value itself, cut at 30 characters. */
function notAllowed(value: unknown, t: T): string {
  const text = typeof value === 'number' || typeof value === 'string' ? String(value) : ''
  return text ? t('Value "{value}" did not match any allowed values', {value: text.length > 30 ? `${text.slice(0, 30)}…` : text}) : t('Value did not match any allowed values')
}

/**
 * `t`: the render's translate (useT), so the messages are in the Studio's language. `shut`: the
 * field rule for this person (fieldState, as the pane asks it); without one no field is shut,
 * so a value outside its list is an error everywhere (Sanity's). `widthOf`: what is known of an
 * image asset's width (the pane's media-info reads); without it no image is judged narrow.
 * `hidden`: the form's visibility check for fields named by a document cross rule.
 */
export function validate(doc: Doc, schema: Schema, target?: RefTarget, t: T = english, shut: Shut = open, widthOf?: WidthOf, hidden?: (field: Field) => boolean): Problem[] {
  const out: Problem[] = []
  for (const f of schema.fields) check(f, doc[f.name], f.name, [], f.group, out, target, t, {ask: shut, shut: false, widthOf})
  // The schema's cross-field rules (lib/cross-rules), as Barkpark checks them on write.
  out.push(...crossProblems(doc, schema, t, hidden))
  return out
}

const rank: Record<Level, number> = {error: 0, warning: 1, info: 2}
/**
 * Two problem paths in the form's order (Sanity's panel): field by field down the path, so
 * "seo.metaTitle" comes before "seo.metaDescription"; a document rule ("") first. Below an
 * array item the order is left to the caller.
 */
export function formOrder(schema: Schema | undefined, a: string, b: string): number {
  const rank = (path: string) => {
    const out: number[] = []
    let fields: Field[] | undefined = schema?.fields
    for (const seg of path.split('.')) {
      const i = fields?.findIndex((f) => f.name === seg.split('[')[0]) ?? -1
      out.push(i)
      if (i < 0 || seg.includes('[')) break
      fields = (fields![i] as {fields?: Field[]}).fields
    }
    return out
  }
  const [x, y] = [rank(a), rank(b)]
  for (let k = 0; k < Math.max(x.length, y.length); k++) {
    const d = (x[k] ?? -1) - (y[k] ?? -1)
    if (d) return d
  }
  return 0
}
/** The most serious level among these problems (what a tab or the header button shows). */
export const worst = (problems: Problem[]): Level | undefined => problems.reduce<Level | undefined>((w, p) => (!w || rank[p.level] < rank[w] ? p.level : w), undefined)
export const errorsOf = (problems: Problem[]) => problems.filter((p) => p.level === 'error')
