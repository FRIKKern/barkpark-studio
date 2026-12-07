// Where the studio gets its content model. Default: the Barkpark API (a member token
// may read it, barkpark #22080). BARKPARK_SCHEMA_SOURCE=fixtures reads the checked-in
// fixtures/barkpark-schema/ instead: CI does that for a PR that changes them.
import '@tanstack/react-start/server-only'
import {readdir, readFile} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {bpFetch, dataset, contentModelToken, serviceToken} from './barkpark'
import {loginSessionMode, signOut} from './auth'
import {ACCOUNT_SESSION_LOST} from '../lib/content-model-credential'
import ICONS from '../lib/desk-icons.json'
import {withIconBodies, withOptionIconBodies} from '../lib/desk-icon-bodies'
import {deskId, servesDesk, structurePath} from '../lib/desk-id'
import {withFieldsetLocks} from '../lib/conditions'
import type {Field} from '../lib/data'

/**
 * This deployment's desk document (STUDIO_DESK_ID, lib/desk-id.ts). Read per call, never at
 * import: an invalid id fails the desk read with its reason and leaves the schema reads working.
 */
const studioDeskId = () => deskId(process.env.STUDIO_DESK_ID)

async function readContentModel(path: string) {
  const response = await bpFetch(path, {}, await contentModelToken())
  if (response.status === 401 && loginSessionMode()) {
    await signOut()
    throw new Error(ACCOUNT_SESSION_LOST)
  }
  return response
}

export type RawSchema = {name: string; title: string; icon?: unknown; fields: unknown[]; listPreview?: unknown; list_preview?: unknown; groups?: unknown; fieldsets?: unknown; initialValues?: unknown; initial_values?: unknown; crossValidations?: unknown; cross_validations?: unknown; desk?: unknown; singleton?: unknown; fixedDocuments?: unknown; layout?: unknown; prefill?: unknown; kind?: unknown}

/**
 * The studio's own record types (lib/tasks.ts, lib/comments.ts; lib/translations.ts's
 * `translation.metadata`, which a Sanity dataset may declare): declared in each
 * dataset so Barkpark knows them, never content. Kept out of the desk, lists, new
 * documents and search, as Sanity keeps its own task and comment types.
 */
export const STUDIO_TYPES = ['studioTask', 'studioComment', 'studioVisionQuery', 'translation.metadata']

export async function readSchemas(): Promise<RawSchema[]> {
  return (await readAllSchemas()).filter((s) => !STUDIO_TYPES.includes(s.name))
}

/** The studio comment type's schema as the dataset holds it (J49: does it let viewers comment?). */
export async function readCommentSchema(): Promise<RawSchema | undefined> {
  return (await readAllSchemas()).find((s) => s.name === 'studioComment')
}

async function readAllSchemas(): Promise<RawSchema[]> {
  return (await readModel()).map(fieldsetLocks)
}

/** A fieldset's `readOnly` (Sanity's), folded into the fields it holds (conditions.ts withFieldsetLocks). */
const fieldsetLocks = (s: RawSchema): RawSchema => (Array.isArray(s.fields) ? {...s, fields: withFieldsetLocks(s.fields as Field[], s.fieldsets as Field['fieldsets'])} : s)

async function readModel(): Promise<RawSchema[]> {
  if (process.env.BARKPARK_SCHEMA_SOURCE === 'fixtures') {
    const dir = resolve(process.cwd(), '../fixtures/barkpark-schema')
    const files = (await readdir(dir)).filter((f) => f.endsWith('.json'))
    return Promise.all(files.map(async (f) => asBarkparkServes(JSON.parse(await readFile(join(dir, f), 'utf8')) as RawSchema)))
  }
  const res = await readContentModel(`/v1/schemas/${dataset()}`)
  if (!res.ok) throw new Error(`Barkpark /v1/schemas/${dataset()} → ${res.status}`)
  return ((await res.json()) as {schemas: RawSchema[]}).schemas
}

/**
 * A fixture file in the shape Barkpark's /v1/schemas answers: it spells `list_preview` and
 * `initial_values` as written, and serves them as `listPreview` and `initialValues`. Server
 * code reads the served names (the reference search's preview hits read `listPreview`), so a
 * PR that changed the fixtures, and so read them from the checkout, lost "lovelace" finding
 * Ada's posts (J08 on studio #824).
 */
function asBarkparkServes({list_preview, initial_values, cross_validations, ...schema}: RawSchema): RawSchema {
  return {...schema, ...(list_preview !== undefined && {listPreview: list_preview}), ...(initial_values !== undefined && {initialValues: initial_values}), ...(cross_validations !== undefined && {crossValidations: cross_validations})}
}

// B12: the declared desk, when the workspace has one. Barkpark resolves a
// `deskStructure` document (DESK_ID) into its structure tree; without that document the
// tree is the LiveView Studio's default, not Sanity's type list, so this studio
// keeps its own type list then (null). Other failures use the route's visible
// error and Retry; an unavailable desk must not silently change navigation.
// Fixtures mode (CI) has no desk.
export async function readDesk(): Promise<unknown | null> {
  if (process.env.BARKPARK_SCHEMA_SOURCE === 'fixtures') return null
  const DESK_ID = studioDeskId()
  const declared = await readContentModel(`/v1/data/doc/${dataset()}/deskStructure/${DESK_ID}?perspective=published`)
  if (declared.status === 404) return null
  if (!declared.ok) throw new Error(`Could not read the desk configuration (${declared.status})`)
  const title = ((await declared.json()) as {result?: {title?: unknown}}).result?.title
  const res = await bpFetch(structurePath(dataset(), DESK_ID), {}, await serviceToken())
  if (!res.ok) throw new Error(`Could not read the desk navigation (${res.status})`)
  const body = (await res.json()) as {structure?: {title?: string}; desk?: unknown}
  if (!servesDesk(DESK_ID, body)) throw new Error(`Barkpark did not serve the desk ${DESK_ID} (its /v1/structure needs ?desk=)`)
  const tree = body.structure
  if (!tree) throw new Error('The desk navigation response was empty')
  // The deskStructure document's title names the root (Sanity's S.list().title('Innhold')).
  // Barkpark keeps a doc's title in a row column while its resolver reads content.title,
  // so the tree answers "Structure" (task-b40b41f8d21992ae); the declared title wins here.
  return withIconBodies(typeof title === 'string' && title.trim() ? {...tree, title: title.trim()} : tree, ICONS)
}

/**
 * Barkpark's "…Rest": the doc types in this dataset that no desk row places (its own
 * tree's last group), so no type is silently out of reach. A type with a schema opens
 * as a list; one without (orphaned) is a count only, as in LiveView. Never fatal: a
 * failed read just leaves the group out.
 */
export async function readRest(): Promise<unknown[]> {
  if (process.env.BARKPARK_SCHEMA_SOURCE === 'fixtures') return []
  // An invalid STUDIO_DESK_ID (readDesk shows its reason), a failed fetch, a 200 that is not
  // JSON (a proxy's HTML page) or a tree of an odd shape is a failed read too.
  try {
    const DESK_ID = studioDeskId()
    const res = await bpFetch(structurePath(dataset(), DESK_ID), {}, await serviceToken())
    if (!res.ok) return []
    const body = (await res.json()) as {structure?: {items?: {id?: string; items?: unknown[]}[]}; desk?: unknown}
    if (!servesDesk(DESK_ID, body)) return []
    const tree = body.structure
    const rest = tree?.items?.find((i) => i?.id === 'rest')?.items
    if (!Array.isArray(rest)) return []
    // The studio's own records are never "…Rest" content, even in a dataset whose schema list lacks them.
    return withIconBodies((rest as {typeName?: string}[]).filter((i) => !STUDIO_TYPES.includes(i?.typeName ?? '')), ICONS)
  } catch {
    return []
  }
}

/**
 * A schema's icon name with its SVG body as `iconSvg` ('' for a name the table lacks), as the
 * desk's icons come (lib/desk-icon-bodies.ts). A row with no media draws it, as Sanity draws
 * the type's icon (components/Preview.tsx). No icon, no keys.
 */
export const schemaIcon = (icon: unknown): {icon?: string; iconSvg?: string} => (typeof icon === 'string' && icon ? (withIconBodies({icon}, ICONS) as {icon: string; iconSvg?: string}) : {})

/** A schema's fields with their select options' icons drawn the same way (an insert menu's member types). */
export const fieldIcons = <T,>(fields: T): T => withOptionIconBodies(fields, ICONS)

/**
 * The content model as one short string (each type's name and Barkpark's schemaHash):
 * when it differs from what a tab loaded, a schema was changed under it (lib/version.ts).
 */
export async function schemaFingerprint(): Promise<string> {
  if (process.env.BARKPARK_SCHEMA_SOURCE === 'fixtures') return 'fixtures'
  const schemas = (await readSchemas()) as (RawSchema & {schemaHash?: string})[]
  return schemas
    .map((s) => `${s.name}:${s.schemaHash ?? JSON.stringify(s.fields).length}`)
    .sort()
    .join(',')
}
