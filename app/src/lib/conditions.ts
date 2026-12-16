import type {Field, Group} from './data'
import {getPath, keyedPath, segments, setPath} from './paths.ts'
import {memberFor, membersOf} from './array-members.ts'
import {memberStart} from './today-start.ts'
import {declaredEntry, dialogFields, objectFields, usesSchemas, type PtKind, type SchemaLike} from './pt-value.ts'

// The person (task-4ffed14fbf52dc47). What this guards: a change anywhere in the app that would
// hand the rules a person other than the one made from the session's latest who-am-I answer reads
// as unknown, so fields with a role rule stay closed. What it does not guard: code that edits lib/session.ts, lib/person-source.ts,
// lib/me-query.ts or this file themselves (person-scan.test.ts pins them by export, review reads
// them), and a hostile browser (only the server can stop that).
// Nothing on the server or from hydrate is the session's: only the answer whoAmI's latest completed
// ask returned in the browser, kept by a closure no module exports (lib/me-query.ts, held by
// lib/session.ts); a failed ask clears it, and an older answer is never believed again. Until the
// browser's first answer, a field with a role rule stays closed: one who-am-I round trip, asked
// right after load (routes/__root.tsx), only where a role rule waits.

// Conditional fields (J30). Barkpark's schema says when a field shows with
// `visibleWhen: {field, operator, value}` (api content/field_visibility.ex); these are
// the same operators with the same meaning, so the Studio and Barkpark's own
// validation never disagree. `readOnly` is `true` or the same condition shape:
// Barkpark stores it but has no editor rule for it yet (task-00eac0b023b11517).
// Like Sanity's hidden/readOnly, both are editor behaviour, not access control.
/**
 * `scope` (barkpark#22554, Sanity's `({parent}) => …`): "document" (the default) reads
 * `field` from the document root; "parent" from the object or array item the field sits in.
 */
export type Condition = {field: string; operator: string; value?: unknown; valueField?: string; scope?: 'document' | 'parent'}

// Each rule below is Barkpark's own (api/lib/barkpark/content/field_visibility.ex, walk_path and
// apply_op), so a field shows, locks or breaks a cross rule here exactly when Barkpark says so.
// JSON has one "nothing" there (nil): a missing key, null and undefined are all null here.
// fixtures/field-visibility-cases.json pins the answers Barkpark gives (conditions-server.test.ts).
const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

// Dotted path from the document root. A missing or null step is null; a list on the way fans
// out over its rows, dropping rows where the path finds nothing and splicing lists it finds.
function lookup(doc: unknown, path: string[]): unknown {
  if (!path.length) return doc ?? null
  if (isMap(doc)) {
    const next = doc[path[0]!]
    return next === undefined || next === null ? null : lookup(next, path.slice(1))
  }
  if (Array.isArray(doc)) return doc.flatMap((row) => {
    const v = lookup(row, path)
    return v === null ? [] : Array.isArray(v) ? v : [v]
  })
  return null
}

/** Elixir's `==`: structural, with null for undefined. */
function same(a: unknown, b: unknown): boolean {
  a = a ?? null
  b = b ?? null
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]))
  if (isMap(a) || isMap(b)) {
    if (!isMap(a) || !isMap(b)) return false
    const keys = Object.keys(a)
    return keys.length === Object.keys(b).length && keys.every((k) => k in b && same(a[k], b[k]))
  }
  return a === b
}

// A list counts its rows, an object its keys, anything else 0.
const count = (v: unknown) => (Array.isArray(v) ? v.length : isMap(v) ? Object.keys(v).length : 0)
const isEmpty = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0) || (isMap(v) && Object.keys(v).length === 0)
// gt / gte / lt / lte: both numbers, or both non-empty strings (ISO dates compare as text).
// Anything else (a missing or empty side, mixed kinds) is not comparable, and the compare holds.
const comparable = (a: unknown, b: unknown) => (typeof a === 'number' && typeof b === 'number') || (typeof a === 'string' && typeof b === 'string' && a !== '' && b !== '')
/** Elixir's order: numbers by value, strings by code point (as UTF-8 bytes sort), not by UTF-16 unit. */
function order(a: unknown, b: unknown): number {
  if (typeof a === 'number') return a - (b as number)
  const x = [...(a as string)], y = [...(b as string)]
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i]!.codePointAt(0)! - y[i]!.codePointAt(0)!
    if (d) return d
  }
  return x.length - y.length
}

export function matches(c: Condition, doc: Record<string, unknown>): boolean {
  if (typeof c.field !== 'string' || typeof c.operator !== 'string') return true // not a leaf: holds, as Barkpark's
  const v = lookup(doc, c.field.split('.'))
  // `valueField`: the other side is another field of the same root (Barkpark's `expected`).
  const n = typeof c.valueField === 'string' ? lookup(doc, c.valueField.split('.')) : c.value
  // count_*: only with a whole number; any other value holds (Barkpark's unknown-shape rule).
  const counted = typeof n === 'number' && Number.isInteger(n)
  switch (c.operator) {
    case 'eq':
      return same(v, n)
    case 'neq':
      return !same(v, n)
    case 'in':
      return Array.isArray(n) && n.some((x) => same(v, x))
    case 'empty':
      return isEmpty(v)
    case 'non_empty':
      return !isEmpty(v)
    case 'starts_with':
      return typeof v === 'string' && typeof n === 'string' && v.startsWith(n)
    case 'count_eq':
      return !counted || count(v) === n
    case 'count_neq':
      return !counted || count(v) !== n
    case 'count_gt':
      return !counted || count(v) > n
    case 'count_lt':
      return !counted || count(v) < n
    case 'gt':
      return !comparable(v, n) || order(v, n) > 0
    case 'gte':
      return !comparable(v, n) || order(v, n) >= 0
    case 'lt':
      return !comparable(v, n) || order(v, n) < 0
    case 'lte':
      return !comparable(v, n) || order(v, n) <= 0
    default:
      return true // an operator we don't know never hides a field
  }
}

/** A condition with `all` / `any` / `one` (Barkpark's holds?): each leaf reads its own scope. An empty `any` or `one` holds, as there. */
export function holds(c: unknown, doc: Record<string, unknown>, parent?: Record<string, unknown>): boolean {
  if (!isMap(c)) return true
  if (Array.isArray(c.all)) return c.all.every((x) => holds(x, doc, parent))
  if (Array.isArray(c.any) && c.any.length) return c.any.some((x) => holds(x, doc, parent))
  // Exactly one of them holds.
  if (Array.isArray(c.one) && c.one.length) return c.one.filter((x) => holds(x, doc, parent)).length === 1
  return matches(c as Condition, base(c as Condition, doc, parent))
}

/** What a condition reads from: the enclosing object for scope "parent" (the document when there is none). */
const base = (c: Condition, doc: Record<string, unknown>, parent?: Record<string, unknown>) => (c.scope === 'parent' && parent ? parent : doc)
/** The schema's `hidden: true` (Barkpark's, Sanity's): never in the form, whatever the document; its value kept (a manual order's orderRank). */
export const alwaysHidden = (f: Field) => f.hidden === true
/** The schema's `readOnly: true`, whatever the document. */
export const alwaysReadOnly = (f: Field) => f.readOnly === true
const readOnlyWhen = (f: Field) => (typeof f.readOnly === 'object' && f.readOnly !== null ? f.readOnly : undefined)
export const isHidden = (f: Field, doc: Record<string, unknown>, parent?: Record<string, unknown>) => alwaysHidden(f) || (!!f.visibleWhen && !holds(f.visibleWhen, doc, parent))
export const isReadOnly = (f: Field, doc: Record<string, unknown>, parent?: Record<string, unknown>) => {
  const when = readOnlyWhen(f)
  return alwaysReadOnly(f) || (!!when && holds(when, doc, parent))
}

/**
 * Sanity shows a group's tab only while some field in it shows (`visibleGroups`): one whose fields are all hidden has none.
 * A group declared `hidden: true` (`decl`) has no tab either; its fields still show under All fields.
 */
export const groupShows = (fields: Field[], group: string, doc: Record<string, unknown>, hidden = (f: Field) => isHidden(f, doc), decl?: Group) =>
  decl?.hidden !== true && fields.some((f) => f.group === group && !hidden(f))
/** Sanity drops a fieldset whose members are all hidden: no empty titled box. One declared `hidden: true` (`decl`) is not drawn; its values kept. */
export const fieldsetShows = (fields: Field[], doc: Record<string, unknown>, hidden = (f: Field) => isHidden(f, doc), decl?: NonNullable<Field['fieldsets']>[number]) =>
  decl?.hidden !== true && fields.some((f) => !hidden(f))
/**
 * The group the form shows: the one wanted while its tab shows, else the schema's default
 * (Sanity moves a hidden selected group back to it), else All fields (''). An edit that hides
 * the open group's last field so never leaves a blank form with no tab selected. `groups`: the
 * schema's declarations, so a group declared hidden is never the one shown.
 */
export function effectiveGroup(fields: Field[], wanted: string, fallback: string, doc: Record<string, unknown>, hidden = (f: Field) => isHidden(f, doc), groups: Group[] = []): string {
  const shows = (g: string) => !g || groupShows(fields, g, doc, hidden, groups.find((d) => d.name === g))
  return shows(wanted) ? wanted : shows(fallback) ? fallback : ''
}

// Sanity's hidden and readOnly callbacks: `({currentUser, document, parent, value, path}) => boolean`.
// Barkpark's schemas are JSON, so the callbacks live in the studio config, `form.conditions`
// keyed `type.path` (lib/plugins.ts). A form convenience, as Sanity's: Barkpark's roles decide writes.

/** Sanity's CurrentUser: who is signed in, their role here under Sanity's role names. */
export type CurrentUser = {id: string; name: string; email: string; roles: {name: string; title: string}[]}
/** Who the person is not known yet: whoAmI not read, a provisional stand-in, or a check Barkpark did not answer. Never nobody. */
const UNKNOWN: unique symbol = Symbol('unknown')
/** The seal on a person: not exported, so no other file can make one. */
declare const sealed: unique symbol
type Known = Readonly<CurrentUser> & {readonly [sealed]: 'known'}
/** Nobody signed in (shared sign-in): a role rule's callbacks get `currentUser: null`. */
type Nobody = {readonly [sealed]: 'nobody'}
/**
 * The person a field is judged for, one of three: known (a CurrentUser), nobody signed in, or
 * unknown. Only a maker (mint) makes one, and only its one taker has it (takeMint:
 * lib/person-source.ts). The rule believes only what the maker handed out now made (checked):
 * anything else, a look-alike, a copy, a clone, null, any `any`, a person made by a maker handed
 * back, is unknown, so the field locks. A field with a role rule waits while the person is
 * unknown (awaitsPerson); the marker for unknown never leaves this file.
 * Not held: a known person minted before a check failed is still believed if a component keeps
 * one (task-17875b8357355194; person-scan.test.ts refuses keeping one in a ref or a `let`).
 */
export type Person = Known | Nobody | typeof UNKNOWN
/** Sanity's Path: field names and array items by `_key`. */
export type PathSegment = string | {_key: string}
export type ConditionContext = {currentUser: CurrentUser | null; document: Record<string, unknown>; parent: unknown; value: unknown; path: PathSegment[]}
/** Sanity's ConditionalProperty. */
export type ConditionalProperty = boolean | ((context: ConditionContext) => boolean) | undefined
export type FieldConditions = {hidden?: ConditionalProperty; readOnly?: ConditionalProperty}

const ROLE_TITLES: Record<string, string> = {administrator: 'Administrator', editor: 'Editor', contributor: 'Contributor', viewer: 'Viewer'}
/** A role's title: Sanity's for the built-in four (own keys only, so `constructor` is no title), else its name. */
const roleTitle = (name: string) => (Object.hasOwn(ROLE_TITLES, name) ? ROLE_TITLES[name] : name)

/**
 * A Barkpark seat's role under Sanity's name: owner and admin are `administrator`, member
 * `editor`, contributor `contributor`; a seat that may not write is `viewer`, as the studio
 * calls it (J49). Any other role keeps its own name.
 */
export function sanityRole(role: string | null | undefined, canWrite = true): string | null {
  if (!canWrite) return 'viewer'
  if (!role) return null
  return role === 'owner' || role === 'admin' ? 'administrator' : role === 'member' ? 'editor' : role
}

type Me = {email: string | null; name: string | null; userId: string | null; role: string | null; canWrite: boolean; provisional?: boolean; unchecked?: boolean}
type Maker = (me: Me | undefined) => Person
/** Each person a maker made (known, or its nobody), by that maker. */
const madeBy = new WeakMap<object, Maker>()
const nobodies = new WeakSet<object>()
/** The maker handed out now, if any. */
let taken: Maker | null = null
/**
 * A maker of people: whoAmI as Sanity's currentUser. Nobody signed in (shared sign-in); unknown
 * while Barkpark has not said who (not read yet, a provisional stand-in, or a check it did not
 * answer); else who it is, frozen all the way down, so no role can be added to it. It makes
 * nothing once handed back, and what it made is no longer believed.
 */
function mint(): Maker {
  const nobody = Object.freeze({}) as Nobody
  const maker: Maker = (me) => {
    if (maker !== taken) throw new Error('This person maker was handed back: a person comes only from lib/person-source.ts (useCurrentUser, personOf).')
    if (!me || me.provisional || me.unchecked) return UNKNOWN
    if (!me.email) return nobody
    const role = sanityRole(me.role, me.canWrite)
    const roles = Object.freeze(role ? [Object.freeze({name: role, title: roleTitle(role)})] : [])
    const known = Object.freeze({id: me.userId ?? '', name: me.name ?? me.email, email: me.email, roles}) as unknown as Known
    madeBy.set(known, maker)
    return known
  }
  nobodies.add(nobody)
  madeBy.set(nobody, maker)
  return maker
}
/**
 * The maker of a person, handed out once: lib/person-source.ts takes it as it loads (the tests'
 * people, lib/persons.fixture.ts, in a test run); a second taker throws, so nothing else ever
 * makes a person.
 */
export function takeMint() {
  if (taken) throw new Error('The person maker is taken: a person comes only from lib/person-source.ts (useCurrentUser, personOf).')
  return (taken = mint())
}
/** Not a build (Vite's import.meta.env.DEV is false in one): a dev server, or a test run. */
const DEV = import.meta.env?.DEV !== false
/**
 * A dev reload of lib/person-source.ts hands its maker back before it takes a new one: that maker
 * stops, and what it made is no longer believed. In a build nothing is handed back.
 */
export const giveMintBack = (m: unknown) => void (DEV && m !== null && m === taken && (taken = null))

/** The config key of a field path: its type, then field names with array items left out (`post.links.title`). */
export const conditionKey = (type: string, path: string) => `${type}.${segments(path).flatMap((s) => ('name' in s ? [s.name] : [])).join('.')}`
/**
 * Whether fieldState for the field at `path` depends on the document or the person (a
 * condition in the schema, or a config callback for `type.path`): the form reads the whole
 * document only for those, and draws the rest by alwaysHidden and alwaysReadOnly.
 */
export const dependsOnDoc = (type: string, f: Field, path: string, rules: Record<string, FieldConditions> | undefined) => !!rules?.[conditionKey(type, path)] || !!f.visibleWhen || !!readOnlyWhen(f)
export const sanityPath = (path: string): PathSegment[] => segments(path).map((s) => ('name' in s ? s.name : {_key: s.key}))

const told = new Set<string>()
const tell = (msg: string) => told.has(msg) || (told.add(msg), console.error(msg))

/**
 * A callback's answer, as Sanity's form: only `true` counts. One that throws or returns a
 * Promise leaves the field shown and editable, with the error in the console once
 * (Sanity's useCheckCondition).
 */
export function resolveConditional(property: ConditionalProperty, context: ConditionContext, name: string, log = true): boolean {
  if (typeof property !== 'function') return property === true
  let out: unknown
  try {
    out = property(context)
  } catch (err) {
    if (log) tell(`An error occurred while running the callback from \`${name}\`: ${(err as Error)?.message ?? err}`)
    return false
  }
  if (out && typeof (out as {then?: unknown}).then === 'function') {
    if (log) tell(`The \`${name}\` option is either a promise or a promise returning function. Async callbacks for \`${name}\` option is not currently supported.`)
    return false
  }
  return out === true
}

type Where = {path: string; value: unknown; parent?: Record<string, unknown>}
/** A config callback, which may ask who the person is: until that is known it cannot be answered. */
const awaitsPerson = (p: ConditionalProperty, person: Person): person is typeof UNKNOWN => person === UNKNOWN && typeof p === 'function'
/** Whether the person is known (or known to be nobody). Only this file asks (person-scan.test.ts). */
const personKnown = (person: Person): person is Known | Nobody => person !== UNKNOWN
const isNobody = (person: Person): person is Nobody => nobodies.has(person as object)
/** Whether `mint` made this: a person any other way (a copy, a clone, an object made on one, null, any `any`) is not. */
const isMinted = (p: unknown): p is Person => p === UNKNOWN || (typeof p === 'object' && p !== null && taken !== null && madeBy.get(p) === taken)
/** The person as the rule takes it, first thing at each way in: what `mint` made, or else unknown. */
const checked = (p: unknown): Person => (isMinted(p) ? p : UNKNOWN)
/** A known person (or nobody) as Sanity's callbacks take it: a copy as `currentUser`, or null. Never the person itself. */
const sanityUser = (person: Known | Nobody): CurrentUser | null => (isNobody(person) ? null : {...person, roles: person.roles.map((r) => ({...r}))})
/** Whether kept edits wait to be put back: until the person is known, a role rule may lock a field they hold. */
export const keptEditsWait = (person: Person) => !personKnown(checked(person))
/** Whether a type has a role rule: a `form.conditions` callback under `type.`, which waits while the person is unknown. */
export const roleRuled = (type: string, rules: Record<string, FieldConditions> | undefined) =>
  Object.entries(rules ?? {}).some(([key, c]) => key.startsWith(`${type}.`) && (typeof c.hidden === 'function' || typeof c.readOnly === 'function'))
/** Whether any type has a role rule (a callback, which may read the person). */
export const roleRules = (rules: Record<string, FieldConditions> | undefined) => Object.values(rules ?? {}).some((c) => typeof c.hidden === 'function' || typeof c.readOnly === 'function')
/**
 * Who makes a write, for mayWrite: this person by hand (a key, a menu, an undo), "Keep mine" on
 * a clash, kept edits put back (a replay), or a document action's `set` (code the developer wrote).
 */
export type WriteBy = 'hand' | 'keep-mine' | 'replay' | 'action'
/**
 * Whether a write may go ahead: the one decision, made where the write is (lib/doc-lock.ts
 * writeAllowed asks it with what the doc's panes say now; lib/edits.ts acts on the answer).
 * Every write keeps the document lock. The field rule (fieldState's readOnly for this person)
 * stops a write by hand, Keep mine and a replay; an action's set is code and writes a field the
 * form shows read-only, as Sanity's patch.execute.
 */
export function mayWrite(by: WriteBy, now: {docLocked: boolean; fieldReadOnly: boolean}): 'ok' | 'document locked' | 'field read-only' {
  if (now.docLocked) return 'document locked'
  if (now.fieldReadOnly && by !== 'action') return 'field read-only'
  return 'ok'
}

/**
 * THE rule for whether this person may see and edit a field: hidden and readOnly from the
 * schema (`hidden`, `visibleWhen`, `readOnly`) and the studio config's callbacks for
 * `type.path`. Every surface that shows or edits a field asks it, directly or through a
 * helper built on it (fieldLock and pasteSkips for paste, form-lock's canvasAccess for the
 * Freeform canvas, doc-lock at save); fieldrule-scan.test.ts lists them. Until the person is known
 * (`person` UNKNOWN) a field with a callback is read-only, and hidden if its hidden is one:
 * it opens once Barkpark has said who, never the other way round. `at` defaults to a top-level
 * field (its parent the document), what the group tabs and Paste document ask about.
 */
export function fieldState(type: string, f: Field, doc: Record<string, unknown>, who: Person, rules: Record<string, FieldConditions> | undefined, at: Where = {path: f.name, value: doc[f.name]}) {
  const person = checked(who)
  const key = conditionKey(type, at.path)
  const rule = rules?.[key]
  // A callback is asked only of a known person (awaitsPerson first); a plain true or false asks nobody.
  const context = (known: CurrentUser | null): ConditionContext => ({currentUser: known, document: doc, parent: at.parent ?? doc, value: at.value, path: sanityPath(at.path)})
  const name = (p: string) => `form.conditions['${key}'].${p}`
  const asks = (p: ConditionalProperty, n: string) => p !== undefined && (awaitsPerson(p, person) || (personKnown(person) ? resolveConditional(p, context(sanityUser(person)), name(n)) : p === true))
  const hidden = isHidden(f, doc, at.parent) || asks(rule?.hidden, 'hidden')
  // Not known yet, a hidden callback locks the field as well: its value is not this person's to change before they are known.
  const readOnly = isReadOnly(f, doc, at.parent) || awaitsPerson(rule?.hidden, person) || asks(rule?.readOnly, 'readOnly')
  return {hidden, readOnly}
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
/** PortableDoc objects have `type` and keep their fields directly on the object. */
function canvasObjectEntries(field: Field): Record<string, unknown>[] {
  const blocks = field.blocks
  const marks = blocks?.marks
  return [blocks?.of, blocks?.inline, blocks?.annotations, isObj(marks) ? marks.annotations : undefined]
    .flatMap((entries) => Array.isArray(entries) ? entries.filter(isObj) : [])
}

const canvasRule = (rule: unknown) => rule === true || typeof rule === 'function'

function canvasSchemaRule(f: Record<string, unknown>): boolean {
  return !!(f.readOnly || f.hidden)
    || (Array.isArray(f.fields) && f.fields.some((child) => isObj(child) && canvasSchemaRule(child)))
    || (Array.isArray(f.of) ? f.of.some((child) => isObj(child) && canvasSchemaRule(child)) : isObj(f.of) && canvasSchemaRule(f.of))
}

/** A canvas field may need its objects checked, even when it's empty (a batch can add one). */
export function hasCanvasObjectRules(type: string, field: Field, rules: Record<string, FieldConditions> | undefined): boolean {
  return field.type === 'richText' && (canvasObjectEntries(field).some(canvasSchemaRule)
    || Object.entries(rules ?? {}).some(([key, rule]) => key.startsWith(`${type}.${field.name}.`) && (canvasRule(rule.readOnly) || canvasRule(rule.hidden))))
}

/**
 * The field canvas cannot protect individual objects. Check PortableDoc blocks, inline objects and
 * annotations at `<field>.<type>`, using the same parent as the object dialog.
 */
export function canvasObjectsReadOnly(type: string, field: Field, doc: Record<string, unknown>, who: Person, rules: Record<string, FieldConditions> | undefined): boolean {
  if (!hasCanvasObjectRules(type, field, rules)) return false
  const entries = canvasObjectEntries(field)
  const rulePaths = Object.keys(rules ?? {})
  const locked = (f: Field, path: string, value: unknown, parent: Record<string, unknown>) => {
    // Schema visibleWhen controls what the dialog shows. The canvas still checks edit locks.
    const state = fieldState(type, {...f, visibleWhen: undefined}, doc, who, rules, {path, value, parent})
    return state.readOnly || state.hidden
  }
  const fieldsLocked = (value: Record<string, unknown>, fields: Field[], path: string): boolean => {
    const prefix = `${conditionKey(type, path)}.`
    const names = new Set([...fields.map((f) => f.name), ...rulePaths.filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length).split('.')[0]!)])
    return [...names].some((name) => {
      const f = fields.find((child) => child.name === name) ?? {name, type: 'unknown'}
      const child = value[name]
      const at = `${path}.${name}`
      if (locked(f, at, child, value)) return true
      if (isObj(child)) return fieldsLocked(child, f.fields ?? [], at)
      return Array.isArray(child) && child.some((item) => {
        if (!isObj(item)) return false
        const key = item._key
        // The path grammar cannot read an item key containing a double quote.
        if (typeof key === 'string' && key.includes('"')) return true
        const members = membersOf(f)
        const member = memberFor(members, item)
        const judged = member ? [member] : members
        return judged.some((m) => isReadOnly(m, doc, value) || alwaysHidden(m))
          || fieldsLocked(item, judged.flatMap((m) => m.fields ?? []), typeof key === 'string' ? keyedPath(at, key) : at)
      })
    })
  }
  const walk = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(walk)
    if (!isObj(value)) return false
    const name = value.type
    if (typeof name === 'string') {
      const path = `${field.name}.${name}`
      const candidates = entries.filter((entry) => entry.name === name || entry.type === name) as Field[]
      if (!candidates.length) candidates.push({name, type: 'composite'})
      if (candidates.some((f) => locked(f, path, value, doc) || fieldsLocked(value, f.fields ?? [], path))) return true
    }
    return Object.values(value).some(walk)
  }
  const value = doc[field.name]
  return isObj(value) && walk(value.blocks)
}

/** What a step into `f` reaches: an object's fields, or an array's members and every field they have. */
const inside = (f: Field): {fields: Field[]; members: Field[]} => {
  if (f.fields) return {fields: f.fields, members: []}
  const members = membersOf(f)
  return {fields: members.flatMap((m) => m.fields ?? []), members}
}

/**
 * A write to `path` (a field name, or a path into it as edits take it: "seo.metaTitle",
 * `links[_key=="a"].url`) is one this person may not make: fieldState says read-only at some
 * step on the way (a read-only object keeps all it holds). Steps the schema does not name are
 * judged by the nearest one it does, as the form draws them.
 * An array item is judged by its own member (array-members.ts memberFor: by `_type`; an only
 * member takes every item), and a member marked read-only keeps all its item holds. An array
 * with several members whose item names none of them (no `_type`, or one no member has), or a
 * field the item's member does not declare, is judged by every member: read-only when any of
 * them says so for that name. An item's own `_type` or `_key` may not change while it holds a
 * value this person may not change (re-typed, it would be judged by another member).
 */
export function pathReadOnly(type: string, fields: Field[], doc: Record<string, unknown>, who: Person, rules: Record<string, FieldConditions> | undefined, path: string, schemas?: SchemaLike[]): boolean {
  const person = checked(who)
  const steps = segments(path)
  // A path the grammar cannot read (an item key holding a quote) is no path to judge: refused.
  if ((path.match(/\[/g) ?? []).length !== steps.filter((x) => 'key' in x).length) return true
  // `here`: the fields the next name may be; `every`: all of them when the item's member narrowed it (the
  // fallback for a name that member does not declare); `members`: the array's, while the next step is an item.
  let here: Field[] = fields
  let every: Field[] | undefined
  let members: Field[] = []
  let value: unknown = doc
  let at = ''
  // The item the last step reached, while the next is its own `_type` or `_key`.
  let item: {at: string; value: unknown} | undefined
  // Inside a rich-text value: its field, the field's path and value, and what the next item is: a
  // block; in a text block's children an inline object, in its markDefs an annotation; `text`: a
  // text block itself, whose next step names children or markDefs; `any`: inside an object's
  // value the field does not declare (a table's rows and cells), walked for the objects in it.
  let pt: {f: Field; at: string; all: unknown; kind: PtKind | 'text' | 'any'} | undefined
  // Does `v` at `p` hold a value this person may not change, judged under the members the document has now?
  const holdsLocked = (p: string, v: unknown): boolean =>
    Array.isArray(v)
      ? v.some((i) => isObj(i) && typeof i._key === 'string' && holdsLocked(`${p}[_key=="${i._key}"]`, i))
      : isObj(v) && Object.keys(v).some((k) => !k.startsWith('_') && (pathReadOnly(type, fields, doc, person, rules, `${p}.${k}`, schemas) || holdsLocked(`${p}.${k}`, v[k])))
  for (const s of steps) {
    if ('key' in s) {
      const parent = isObj(value) ? value : {}
      at += `[_key=="${s.key}"]`
      value = Array.isArray(value) ? value.find((i) => isObj(i) && i._key === s.key) : undefined
      item = {at, value}
      if (pt && pt.kind !== 'text') {
        // A rich-text object, judged as its dialog shows it (pt-value.ts dialogFields), at the
        // dialog's path `<field>.<type>`, as paste judges it (paste-locked.ts).
        const t = isObj(value) ? value._type : undefined
        if (typeof t !== 'string') return false
        if (t === 'block') {
          pt = {...pt, kind: 'text'}
          continue
        }
        if (t === 'span') return false
        const kind: PtKind = pt.kind === 'any' ? 'block' : pt.kind
        // Inside an undeclared value, an object no declaration or schema names is walked, not judged.
        if (pt.kind === 'any' && !declaredEntry(pt.f, kind, t) && !schemas?.some((x) => x.name === t && x.kind === 'object')) continue
        // Its fields come from a named type and the schemas are not here: never a guess.
        if (!schemas && usesSchemas(pt.f, kind, t)) return true
        at = `${pt.at}.${t}`
        // The type itself: its declaration's `readOnly`, a rule at `<field>.<type>`.
        const entry = declaredEntry(pt.f, kind, t)
        const typeField = {name: t, type: 'composite', ...(entry && 'readOnly' in entry && {readOnly: entry.readOnly})} as Field
        if (fieldState(type, typeField, doc, person, rules, {path: at, value, parent}).readOnly) return true
        const {fields: own, whole} = dialogFields(pt.f, kind, t, pt.all, schemas ?? [])
        if (whole) {
          // The dialog's one editor holds the whole object (an image or code block): anything in it is that field,
          // and the fields its declaration names (an image's alt) are fields of that.
          const {_key, ...rest} = value as Record<string, unknown>
          if (fieldState(type, own[0]!, doc, person, rules, {path: `${at}.${whole}`, value: rest, parent: {type: t, [whole]: rest}}).readOnly) return true
          at = `${at}.${whole}`
          here = objectFields(pt.f, kind, t, pt.all, schemas ?? [])
        } else here = own
        members = []
        every = undefined
        pt = {...pt, kind: 'any'}
        continue
      }
      if (!members.length) continue
      const member = memberFor(members, value)
      const judged = member ? [member] : members
      if (judged.some((m) => isReadOnly(m, doc, parent))) return true
      const next = judged.map(inside)
      every = member && members.length > 1 ? here : undefined
      here = next.flatMap((n) => n.fields)
      members = next.flatMap((n) => n.members)
      continue
    }
    let named = here.filter((x) => x.name === s.name)
    if (!named.length && every) named = every.filter((x) => x.name === s.name)
    // Re-typing (or re-keying) an item changes which member judges it: refused while it holds a locked value.
    if (!named.length && item && (s.name === '_type' || s.name === '_key')) return holdsLocked(item.at, item.value)
    item = undefined
    if (pt?.kind === 'text') {
      // A text block: its inline objects and annotations are judged as objects; its own style, list and spans by the field.
      const kind = s.name === 'children' ? 'inline' : s.name === 'markDefs' ? 'annotation' : undefined
      if (!kind) return false
      pt = {...pt, kind}
      value = isObj(value) ? value[s.name] : undefined
      continue
    }
    if (!named.length && pt) {
      // A name a rich-text object does not declare (its dialog infers no field from an array: a
      // table's rows): a rule keyed on it still holds; past it, the objects in it are judged.
      const parent = isObj(value) ? value : {}
      at = `${at}.${s.name}`
      if (rules?.[conditionKey(type, at)] && fieldState(type, {name: s.name, type: 'unknown'} as Field, doc, person, rules, {path: at, value: parent[s.name], parent}).readOnly) return true
      value = parent[s.name]
      here = []
      members = []
      every = undefined
      pt = {...pt, kind: 'any'}
      continue
    }
    if (!named.length) return false
    const parent = isObj(value) ? value : {}
    at = at ? `${at}.${s.name}` : s.name
    if (named.some((f) => fieldState(type, f, doc, person, rules, {path: at, value: parent[s.name], parent}).readOnly)) return true
    value = parent[s.name]
    const next = named.map(inside)
    here = next.flatMap((n) => n.fields)
    members = next.flatMap((n) => n.members)
    every = undefined
    const rich = named.find((f) => f.type === 'richText')
    pt = rich && Array.isArray(value) ? {f: rich, at, all: value, kind: 'block'} : undefined
  }
  return false
}

/**
 * The member a document item is judged by (paste-locked.ts), as pathReadOnly judges a write into it:
 * its own (by `_type`) with the fields only other members declare, or every member when it names
 * none. 'whole' when that member is read-only: the item stays as the document has it.
 */
export function itemMember(members: Field[], was: Record<string, unknown>, doc: Record<string, unknown>): Field | 'whole' | undefined {
  const own = memberFor(members, was)
  const judged = own ? [own] : members
  if (judged.some((m) => isReadOnly(m, doc))) return 'whole'
  if (members.length < 2) return own
  const fields = judged.flatMap((m) => m.fields ?? [])
  const names = new Set(fields.map((f) => f.name))
  const rest = members.flatMap((m) => m.fields ?? []).filter((f) => !names.has(f.name))
  if (!fields.length && !rest.length) return own
  return {...(own ?? {name: 'item'}), type: 'composite', fields: [...fields, ...rest]} as Field
}

/** The member the item at `path` (ending in an item step) is judged by in `doc`, if one is told. */
function memberAt(fields: Field[], doc: Record<string, unknown>, path: string): Field | undefined {
  let here = fields
  let members: Field[] = []
  let value: unknown = doc
  let member: Field | undefined
  for (const s of segments(path)) {
    if ('key' in s) {
      value = Array.isArray(value) ? value.find((i) => isObj(i) && i._key === s.key) : undefined
      member = memberFor(members, value)
      ;({fields: here, members} = member ? inside(member) : {fields: [], members: []})
      continue
    }
    const f = here.find((x) => x.name === s.name)
    if (!f) return undefined
    value = isObj(value) ? value[s.name] : undefined
    member = undefined
    ;({fields: here, members} = inside(f))
  }
  return member
}

/**
 * A write of `next` to `path` this person may not make (#1650): the path is read-only
 * (pathReadOnly), or the write changes a value beneath it that is. The form, a replay of kept
 * edits, undo and the Presentation page write a whole array, item or object at once, so every
 * value under it is compared with the stored one (`doc`): an unchanged locked value passes, a
 * changed, added or removed one refuses the write. A value is locked when pathReadOnly says so,
 * as for a write by path: on the document as it is, or, inside an item the write adds, on the
 * document as the write leaves it (an item judged by its member, by `_type`, as there). Array
 * items are matched by `_key`, one to one: an item without one by its place, a repeated key by
 * its count. An item the write adds starts from its member's initialValue, as the form adds
 * one, so a locked field it holds there passes. As in Sanity, a lock protects a field's value,
 * not the item holding it: removing a whole item passes, and so does adding one that copies an
 * item the document holds (a duplicate, a copy and paste; keys aside). `zone`: the workspace's,
 * which "$today" in an added item's start reads, as the form's Add item resolves it (lib/today-start's memberStart).
 */
export function writeChangesLocked(type: string, fields: Field[], doc: Record<string, unknown>, who: Person, rules: Record<string, FieldConditions> | undefined, path: string, next: unknown, schemas?: SchemaLike[], zone?: string): boolean {
  const person = checked(who)
  if (pathReadOnly(type, fields, doc, person, rules, path, schemas)) return true
  // Every object item under the path gets a key of its own, on both sides alike: one without a
  // `_key` by its place, a second with the same `_key` by its count. So each is compared with
  // its own pair and judged as itself (its parent's values too), never hidden behind the first.
  const before = setPath(doc, path, ownKeys(getPath(doc, path)))
  const after = setPath(doc, path, ownKeys(next))
  // Judged as a write by path would be: on the document as it is, or, inside an item the write
  // adds, on the document as the write leaves it (the item's member by its `_type` there).
  const locked = (p: string, added: boolean) => pathReadOnly(type, fields, added ? after : before, person, rules, p, schemas)
  const fresh = (at: string, item: Record<string, unknown>) => {
    const member = memberAt(fields, after, at)
    // As newMemberItem adds one: an image member without its starting values; a list of objects in
    // them keyed afresh (template-resolve.ts keyedValue), so each takes the key the item gave it there;
    // "$today" in them resolved in the workspace zone (task-4a676e4c83835f8f).
    return keyedAs({...(member?.type !== 'image' && memberStart(member?.initialValue, zone)), ...('_type' in item && {_type: item._type}), _key: item._key}, item)
  }
  const changes = (p: string, a: unknown, b: unknown, added: boolean, top = false): boolean => {
    if (same(a, b)) return false
    if (!top && locked(p, added)) return true
    if (Array.isArray(a) || Array.isArray(b)) {
      const byKey = (list: unknown) => new Map<string, unknown>(Array.isArray(list) ? list.map((i, n) => [isObj(i) ? String(i._key) : `${OWN}${n}`, i]) : [])
      const was = byKey(a)
      const now = byKey(b)
      return [...new Set([...was.keys(), ...now.keys()])].some((k) => {
        const at = `${p}[_key=="${k}"]`
        const ia = was.get(k)
        const ib = now.get(k)
        // The whole item removed: its values go with it, as in Sanity; unless the item itself is locked (a read-only member).
        if (ia !== undefined && ib === undefined) return locked(at, false)
        // An item the write adds that copies one the document holds (a duplicate, a copy and paste) brings no new value.
        if (ia === undefined && isObj(ib) && [...was.values()].some((x) => same(keyless(x), keyless(ib)))) return locked(at, true)
        return ia === undefined && isObj(ib) ? changes(at, fresh(at, ib), ib, true) : changes(at, ia, ib, added)
      })
    }
    if (isObj(a) || isObj(b)) {
      const ao = isObj(a) ? a : {}
      const bo = isObj(b) ? b : {}
      // A text block's inline objects and annotations are judged below, by their own keys across the value.
      const text = ao._type === 'block' || bo._type === 'block'
      return [...new Set([...Object.keys(ao), ...Object.keys(bo)])].some((k) => k !== '_key' && !(text && (k === 'children' || k === 'markDefs')) && changes(`${p}.${k}`, ao[k], bo[k], added))
    }
    return false
  }
  const was = getPath(before, path)
  const now = getPath(after, path)
  if (changes(path, was, now, false, true)) return true
  // Rich text's inline objects and annotations follow their text (as paste has them): a split, a
  // merge, a copy or a move takes one along by its `_key`. Each is compared with the one of its key
  // the document holds, wherever either is; one the write adds is new unless it is a copy of one
  // the document holds; one it removes goes with its text.
  const held = textObjects(was, path)
  const all = [...held.values()].flat()
  const bare = ({_key, ...o}: Record<string, unknown>) => o
  for (const [k, list] of textObjects(now, path)) {
    for (const {p, o} of list) {
      // Two of one key (an import's, a split's): each is compared with the one where it stands, else the first.
      const old = held.get(k)?.find((x) => x.p === p) ?? held.get(k)?.[0]
      if (old ? changes(old.p, old.o, o, false) : !all.some((x) => same(bare(x.o), bare(o))) && changes(p, {...('_type' in o && {_type: o._type}), _key: o._key}, o, true)) return true
    }
  }
  return false
}

/** The inline objects and annotations of the text blocks in `v` (at `p`), by kind and `_key`, each with its path. */
function textObjects(v: unknown, p: string, out = new Map<string, {p: string; o: Record<string, unknown>}[]>()) {
  if (Array.isArray(v)) v.forEach((i) => isObj(i) && textObjects(i, `${p}[_key=="${String(i._key)}"]`, out))
  else if (isObj(v)) {
    for (const [k, x] of Object.entries(v)) {
      if (v._type === 'block' && (k === 'children' || k === 'markDefs') && Array.isArray(x))
        for (const o of x) if (isObj(o) && o._type !== 'span') out.set(`${k}:${String(o._key)}`, [...(out.get(`${k}:${String(o._key)}`) ?? []), {p: `${p}.${k}[_key=="${String(o._key)}"]`, o}])
      textObjects(x, `${p}.${k}`, out)
    }
  }
  return out
}

/** `start` with each list object that has no `_key` given the key of the object in its place in `like`. */
function keyedAs(start: unknown, like: unknown): unknown {
  if (Array.isArray(start))
    return start.map((x, n) => {
      const l = Array.isArray(like) ? like[n] : undefined
      const y = keyedAs(x, l)
      return isObj(y) && typeof y._key !== 'string' && isObj(l) && typeof l._key === 'string' ? {...y, _key: l._key} : y
    })
  return isObj(start) ? Object.fromEntries(Object.entries(start).map(([k, x]) => [k, keyedAs(x, isObj(like) ? like[k] : undefined)])) : start
}

/** `v` without its items' keys: a duplicate's keys are new, its values the same. */
const keyless = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(keyless) : isObj(v) ? Object.fromEntries(Object.entries(v).flatMap(([k, x]) => (k === '_key' ? [] : [[k, keyless(x)]]))) : v

/** A key mark no real `_key` holds (Sanity's are letters and digits). */
const OWN = '\u0001'
/** `v` with every object item in its arrays keyed uniquely: its `_key`, else its place; a repeat of a `_key`, that key and its count. */
function ownKeys(v: unknown): unknown {
  if (Array.isArray(v)) {
    const seen = new Map<string, number>()
    return v.map((i, n) => {
      if (!isObj(i)) return i
      const k = typeof i._key === 'string' && !i._key.includes(OWN) && !i._key.includes('"') ? i._key : undefined
      const count = k === undefined ? 0 : (seen.get(k) ?? 0)
      if (k !== undefined) seen.set(k, count + 1)
      return ownKeys({...i, _key: k === undefined ? `${OWN}${n}` : count ? `${k}${OWN}${count}` : k})
    })
  }
  return isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === '_key' ? x : ownKeys(x)])) : v
}

const KNOWN_ROLES = Object.keys(ROLE_TITLES)
/**
 * Hidden from this person by a config role rule: the `form.conditions` hidden for `type.path`
 * hides the field from them on this data and shows it to some other role on the same data
 * (asked once per role: administrator, editor, contributor, viewer, their own and each role the
 * workspace defines, `roles` here: Barkpark's names, under Sanity's by sanityRole). Without
 * `roles` (Barkpark did not say) the first five only. Hidden from every role on this data is
 * visibility from the data, no lock; so is anything with nobody signed in (shared sign-in). A
 * field shown only by email is no lock either. Only the person's own answer logs a callback's
 * error; a probe's never does.
 */
export function roleHidden(type: string, doc: Record<string, unknown>, who: Person, rules: Record<string, FieldConditions> | undefined, at: Where, roles: readonly string[] = []): boolean {
  const currentUser = checked(who)
  const key = conditionKey(type, at.path)
  const hidden = rules?.[key]?.hidden
  // Until the person is known, a hidden callback hides the field as fieldState does.
  if (awaitsPerson(hidden, currentUser)) return true
  if (!personKnown(currentUser) || isNobody(currentUser) || hidden === undefined) return false
  const ask = (user: CurrentUser, log = false) => resolveConditional(hidden, {currentUser: user, document: doc, parent: at.parent ?? doc, value: at.value, path: sanityPath(at.path)}, `form.conditions['${key}'].hidden`, log)
  if (!ask(sanityUser(currentUser)!, true)) return false
  const probes = new Set([...KNOWN_ROLES, ...currentUser.roles.map((r) => r.name), ...roles.flatMap((r) => sanityRole(r) ?? [])])
  return [...probes].some((name) => !ask({...currentUser, roles: [{name, title: roleTitle(name)}]}))
}

/**
 * What a paste keeps (lib/paste-locked.ts): a field read-only for this person (the schema's
 * `readOnly` or the config's, on the document as it is), or hidden from them by a role rule
 * (roleHidden) on the document as it is or as the paste leaves it (`after`). Visibility from
 * the data (`visibleWhen`, the schema's `hidden`, a rule hiding the field from every role) is
 * no lock: such a field pastes as on main. `roles`: the workspace's roles (roleHidden).
 */
export function fieldLock(type: string, f: Field, doc: Record<string, unknown>, who: Person, rules: Record<string, FieldConditions> | undefined, at: Where = {path: f.name, value: doc[f.name]}, after?: {doc: Record<string, unknown>; at: Where}, roles: readonly string[] = []) {
  const currentUser = checked(who)
  const readOnly = fieldState(type, f, doc, currentUser, rules, at).readOnly
  const hidden = roleHidden(type, doc, currentUser, rules, at, roles) || (!!after && roleHidden(type, after.doc, currentUser, rules, after.at, roles))
  return {readOnly, roleHidden: hidden}
}

/**
 * Paste document (J29) leaves a read-only field as it is and names it, as Sanity's paste
 * does, and a field a role rule hides as it is, unnamed (fieldLock). `after` is the document
 * as the paste leaves it; `roles`, the workspace's roles (roleHidden).
 */
export function pasteSkips(type: string, fields: Field[], doc: Record<string, unknown>, who: Person, rules: Record<string, FieldConditions> | undefined, after?: Record<string, unknown>, roles: readonly string[] = []) {
  const currentUser = checked(who)
  const skip = new Set<string>()
  const named: string[] = []
  for (const f of fields) {
    const l = fieldLock(type, f, doc, currentUser, rules, undefined, after && {doc: after, at: {path: f.name, value: after[f.name]}}, roles)
    if (l.readOnly || l.roleHidden) skip.add(f.name)
    if (l.readOnly && !l.roleHidden) named.push(f.title ?? f.name)
  }
  return {skip, named}
}

type Lock = Field['readOnly']
/** Either lock: true wins; two conditions lock while any of them holds. */
const eitherLock = (a: Lock, b: Lock): Lock => (a === true || b === true ? true : !a || typeof a !== 'object' ? b || a : !b || typeof b !== 'object' ? a : ({any: [a, b]} as unknown as Condition))
/**
 * Sanity's fieldset `readOnly`: every field in the fieldset is read-only with it (true, or the
 * condition shape a field's readOnly takes, read where the fields sit). Folded into each member
 * field when the schema is read (server/schemas.ts), so everything that asks fieldState or
 * pathReadOnly (the form, paste, the save) judges such a field as one read-only itself. Walks
 * composites' own fieldsets and array members, wherever a `fields` list sits.
 */
export function withFieldsetLocks(fields: Field[], fieldsets: Field['fieldsets'] = []): Field[] {
  const sets = Array.isArray(fieldsets) ? fieldsets : []
  return fields.map((f) => {
    if (!isObj(f)) return f
    const set = typeof f.fieldset === 'string' ? sets.find((s) => isObj(s) && s.name === f.fieldset) : undefined
    const readOnly = set ? eitherLock(f.readOnly, set.readOnly) : f.readOnly
    const of = f.of as unknown
    return {
      ...walkLocks(f),
      ...(readOnly !== f.readOnly && {readOnly}),
      ...(Array.isArray(f.fields) && {fields: withFieldsetLocks(f.fields, f.fieldsets)}),
      ...(Array.isArray(of) ? {of: of.map((m) => withFieldsetLocks([m as Field])[0]) as unknown as Field} : isObj(of) && {of: withFieldsetLocks([of as Field])[0]}),
    }
  })
}
/** Any other `fields` list a field declares (a rich-text value's block and inline types): folded with its own fieldsets. */
const walkLocks = (f: Field): Field => {
  const out: Record<string, unknown> = {...f}
  for (const [k, v] of Object.entries(f)) if (k !== 'fields' && k !== 'of' && (isObj(v) || Array.isArray(v))) out[k] = walkValue(v)
  return out as Field
}
const walkValue = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(walkValue) : isObj(v) ? (Array.isArray(v.fields) ? withFieldsetLocks([v as Field])[0] : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walkValue(x)]))) : v
