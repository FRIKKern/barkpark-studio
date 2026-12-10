export const BARKIFACTS_PATH = '/v1/barkifacts'
export const BARKIFACTS_TOOL = '/barkifacts'

type Json = string | number | boolean | null | Json[] | {[key: string]: Json}
type JsonObject = {[key: string]: Json}
type Visibility = 'private' | 'workspace'

export type BarkifactFileInfo = {path: string; contentType: string; size: number}
export type BarkifactTextFile = BarkifactFileInfo & {text: string}
export type BarkifactFile = BarkifactFileInfo & {text?: string}
export type BarkifactReceipt = {
  id: string
  rev: string
  title: string
  description: string | null
  icon: string | null
  visibility: Visibility
  files: BarkifactFileInfo[]
  createdAt: string
  updatedAt: string
}
export type Barkifact = Omit<BarkifactReceipt, 'files'> & {
  entry: string
  files: BarkifactFile[]
  capabilities: JsonObject | string[] | null
  contract: JsonObject | null
  typeRef: string | null
}
export type BarkifactVersion = {
  rev: string
  title: string
  inserted_at: string
  action: 'publish'
  actor: {kind: string | null; id: string | null; label: string | null}
}
export type BarkifactSnapshot = Pick<Barkifact, 'id' | 'rev' | 'title' | 'entry' | 'description' | 'icon' | 'files'>
type StoredFile = BarkifactFile & {assetRef?: string}
type StoredSnapshot = Omit<BarkifactSnapshot, 'entry' | 'files'> & {files: StoredFile[]} &
  ({entry: string} | {entryAssetRef: string})
type InlineFile = {path: string; contentType: string; text: string; assetRef?: never}
type FileChange = InlineFile | {path: string; text: null}
type Publish = {entry: string; title?: string; files?: InlineFile[]} &
  Partial<Pick<Barkifact, 'description' | 'icon' | 'visibility' | 'capabilities' | 'contract' | 'typeRef'>>
type Update = Omit<Partial<Publish>, 'files'> & {
  ifRev: string
  files?: FileChange[] | Record<string, Omit<InlineFile, 'path'> | null>
}
type ListPage = {barkifacts: BarkifactReceipt[]; nextCursor: string | null}
type Transport = (path: string, init?: RequestInit) => Promise<Response>

export class BarkifactError extends Error {
  readonly status: number
  readonly code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
    this.name = 'BarkifactError'
  }
}

export class BarkifactConflictError extends BarkifactError {
  readonly live: BarkifactReceipt

  constructor(live: BarkifactReceipt, message: string) {
    super(message, 409, 'rev_mismatch')
    this.live = live
    this.name = 'BarkifactConflictError'
  }
}

function inlineFile({text, contentType}: Omit<InlineFile, 'path'>) {
  if (typeof text !== 'string')
    throw new BarkifactError('Barkifact files need inline text.', 422, 'invalid_input')
  const size = new TextEncoder().encode(text).length
  if (size > 65_536)
    throw new BarkifactError('Barkifact files can contain up to 64 KB of text.', 422, 'invalid_input')
  return {contentType, text, size}
}

function fileChanges(files: NonNullable<Update['files']>) {
  if (Array.isArray(files)) {
    return files.map((file) => file.text === null ? {path: file.path, text: null} : {path: file.path, ...inlineFile(file)})
  }
  return Object.fromEntries(Object.entries(files).map(([path, file]) => [path, file === null ? null : inlineFile(file)]))
}

export function createBarkifactsClient(fetch: Transport, base = BARKIFACTS_PATH) {
  const item = (id: string) => `${base}/${encodeURIComponent(id)}`
  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(path, init)
    if (res.ok) return (await res.json()) as T
    const body = await res.json().catch(() => ({})) as Partial<BarkifactReceipt> & {error?: {code?: string; message?: string}}
    const {error, ...live} = body ?? {}
    if (res.status === 409 && error?.code === 'rev_mismatch' && typeof live.id === 'string' && typeof live.rev === 'string')
      throw new BarkifactConflictError(live as BarkifactReceipt, error.message ?? 'The revision changed')
    throw new BarkifactError(error?.message ?? `Barkifact request failed (${res.status})`, res.status, error?.code)
  }
  const json = (method: 'POST' | 'PUT', body: object): RequestInit => ({
    method, headers: {'content-type': 'application/json'}, body: JSON.stringify(body),
  })
  const update = async (id: string, {files, ...input}: Update) =>
    request<BarkifactReceipt>(item(id), json('PUT', {...input, ...(files && {files: fileChanges(files)})}))
  return {
    list({limit, cursor}: {limit?: number; cursor?: string} = {}) {
      const query = new URLSearchParams()
      if (limit !== undefined) query.set('limit', String(limit))
      if (cursor !== undefined) query.set('cursor', cursor)
      return request<ListPage>(query.size ? `${base}?${query}` : base)
    },
    get: (id: string) => request<Barkifact>(item(id)),
    getFile: (id: string, path: string) => request<BarkifactTextFile>(`${item(id)}?${new URLSearchParams({path})}`),
    async publish({files, ...input}: Publish) {
      return request<BarkifactReceipt>(base, json('POST', {
        ...input, ...(files && {files: files.map((file) => ({path: file.path, ...inlineFile(file)}))}),
      }))
    },
    update,
    versions: (id: string) => request<{versions: BarkifactVersion[]}>(`${item(id)}/versions`),
    files: (id: string) => request<{files: BarkifactFileInfo[]}>(`${item(id)}/files`),
    remove: (id: string) => request<{id: string; rev: string; deleted: true}>(item(id), {method: 'DELETE'}),
    async rollback(live: Barkifact, snapshot: BarkifactSnapshot) {
      if (snapshot.id !== live.id || snapshot.rev === live.rev)
        throw new BarkifactError('Choose a previous revision of this Barkifact', 422, 'invalid_input')
      const savedFiles = snapshot.files.filter(({path}) => path !== 'index.html')
      const historical = new Set(savedFiles.map(({path}) => path))
      const removed = live.files.filter(({path}) => path !== 'index.html' && !historical.has(path))
      const saved = savedFiles.map((file) => {
        if (typeof file.text !== 'string')
          throw new BarkifactError('A saved file uses an asset reference. Barkpark currently restores inline files only.', 422, 'invalid_input')
        return {path: file.path, contentType: file.contentType, text: file.text}
      })
      return update(live.id, {
        ifRev: live.rev,
        entry: snapshot.entry,
        title: snapshot.title,
        description: snapshot.description,
        icon: snapshot.icon,
        files: [...removed.map(({path}) => ({path, text: null})), ...saved],
      })
    },
  }
}

type ToolLink = readonly [path: string, label: string]
export const visibleBarkifactTools = (tools: readonly ToolLink[], enabled: boolean) =>
  enabled ? tools : tools.filter(([path]) => path !== BARKIFACTS_TOOL)

const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

export function advertisesBarkifacts(manifest: unknown): boolean {
  return object(manifest) && Array.isArray(manifest.nouns) &&
    manifest.nouns.some((noun: unknown) => object(noun) && noun.name === 'barkifact' && noun.plugin === 'barkifact' &&
      (noun.enabled === undefined || noun.enabled === true))
}

const isIndexFile = (value: unknown): value is Record<string, unknown> => object(value) && value.path === 'index.html'

const snapshotFile = (value: unknown): value is StoredFile =>
  object(value) && typeof value.path === 'string' &&
  typeof value.contentType === 'string' && typeof value.size === 'number' &&
  (typeof value.text === 'string' || typeof value.assetRef === 'string')

/** The general history API wraps revision content and keeps the title beside it. */
export function readBarkifactSnapshot(body: unknown, id: string, rev: string): StoredSnapshot | null {
  if (!object(body) || !object(body.revision)) return null
  const row = body.revision
  if (row.doc_id !== id || row.rev !== rev || row.type !== 'barkifact' || row.action !== 'publish' || typeof row.title !== 'string') return null
  const content = row.content
  if (!object(content)) return null
  const storedFiles = content.files ?? []
  if (!Array.isArray(storedFiles)) return null
  const files = storedFiles.filter((file) => !isIndexFile(file))
  if (!files.every(snapshotFile)) return null
  const snapshot = {
    id, rev, title: row.title, files,
    description: typeof content.description === 'string' ? content.description : null,
    icon: typeof content.icon === 'string' ? content.icon : null,
  }
  if (typeof content.entry === 'string') return {...snapshot, entry: content.entry}
  const index = storedFiles.find(isIndexFile)
  if (typeof index?.text === 'string') return {...snapshot, entry: index.text}
  if (typeof index?.assetRef === 'string') return {...snapshot, entryAssetRef: index.assetRef}
  return null
}
