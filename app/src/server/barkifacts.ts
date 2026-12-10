import {advertisesBarkifacts, BARKIFACTS_PATH, readBarkifactSnapshot} from '../lib/barkifacts'
import {describeToken} from './auth'
import {bpFetch, bpRoot, requestToken, scope} from './barkpark'
import type {Scope} from '../lib/scope'
import type {TokenSelf} from '../lib/token-self'

const jsonHeaders = {'content-type': 'application/json', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff'}

function errorResponse(status: number, code: string, message: string): Response {
  return Response.json({error: {code, message}}, {status, headers: jsonHeaders})
}

function datasetError(at: Scope, self: TokenSelf): Response | undefined {
  if (self.refused) return errorResponse(401, 'unauthorized', 'Sign in to use Barkifacts.')
  if (self.unknown) return errorResponse(503, 'dataset_unavailable', 'Could not check dataset access for Barkifacts. Try again.')
  const bound = self.boundDataset
  if (bound && at.dataset !== bound) {
    const message = `Studio is viewing ${at.dataset}, but Barkifacts only works in ${bound} with this sign-in. Switch to ${bound} to continue.`
    return errorResponse(409, 'dataset_mismatch', message)
  }
}

function workspaceDenied(self: TokenSelf): boolean {
  return self.elsewhere === true || (self.session === true && !self.permissions.includes('read'))
}

function withDataset(path: string, at: Scope, query = new URLSearchParams()): string {
  query.set('dataset', at.dataset)
  return path + '?' + query
}

/** The selected project must allow Barkifacts. API tokens also require a manifest entry. */
export async function barkifactsEnabled(at?: Scope): Promise<boolean> {
  const here = at ?? scope()
  const token = requestToken()
  const self = await describeToken(token, here.workspace)
  if (datasetError(here, self) || workspaceDenied(self)) return false
  // With a login session the flat manifest resolves the default workspace.
  if (!self.session) {
    const manifest = await bpRoot('/v1/capabilities', {signal: AbortSignal.timeout(2500)})
      .then(async (res) => res.ok && advertisesBarkifacts(await res.json()))
      .catch(() => false)
    if (!manifest) return false
  }
  const response = await bpFetch(withDataset(BARKIFACTS_PATH, here, new URLSearchParams({limit: '1'})),
    {signal: AbortSignal.timeout(2500)}, token, {at: here, retry: false})
  return response.ok
}

const segment = /^[\w-]+$/
export async function barkifactProxy(request: Request, tail = ''): Promise<Response> {
  const [id, resource, rev, ...extra] = tail.split('/')
  const method = request.method
  const notFound = () => errorResponse(404, 'not_found', 'Not found')
  if (extra.length || (tail && (!id || !segment.test(id)))) return notFound()
  const snapshot = !!rev && segment.test(rev) && resource === 'versions' && method === 'GET'
  if (!snapshot && (rev !== undefined || (resource !== undefined && (method !== 'GET' || !['versions', 'files'].includes(resource)))))
    return notFound()
  if ((!id && !['GET', 'POST'].includes(method)) || (id && !['GET', 'PUT', 'DELETE'].includes(method))) return notFound()
  const at = scope()
  const token = requestToken()
  const self = await describeToken(token, at.workspace)
  const error = datasetError(at, self)
  if (error) return error
  if (workspaceDenied(self)) return errorResponse(403, 'forbidden', 'You have no access to this workspace.')
  if (snapshot && id) return historical(id, rev, at, token)
  const path = [BARKIFACTS_PATH, id, resource].filter(Boolean).join('/')
  return relay(request, withDataset(path, at, new URL(request.url).searchParams), at, token)
}

async function relay(request: Request, path: string, at: Scope, token: string): Promise<Response> {
  const method = request.method
  const writing = method === 'POST' || method === 'PUT'
  if (writing && request.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json')
    return errorResponse(422, 'invalid_input', 'Expected JSON')
  const init = writing ? {method, headers: {'content-type': 'application/json'}, body: await request.text()} : {method}
  const res = await bpFetch(path, init, token, {at})
  return new Response(res.body, {status: res.status, headers: jsonHeaders})
}

async function historical(id: string, rev: string, at: Scope, token: string): Promise<Response> {
  const item = BARKIFACTS_PATH + '/' + id
  const revision = (hash: string) => bpFetch('/v1/data/revision/' + encodeURIComponent(at.dataset) + '/' + encodeURIComponent(hash), {}, token, {at})
  const notFound = () => errorResponse(404, 'not_found', 'Not found')
  // The Barkifact controller checks private visibility before the generic snapshot read.
  const readable = await bpFetch(withDataset(item, at), {}, token, {at, fresh: true})
  if (!readable.ok) return new Response(readable.body, {status: readable.status, headers: jsonHeaders})
  const res = await revision(rev)
  if (!res.ok) return new Response(res.body, {status: res.status, headers: jsonHeaders})
  const snapshot = readBarkifactSnapshot(await res.json(), id, rev)
  if (!snapshot) return notFound()
  if ('entry' in snapshot) return Response.json(snapshot, {headers: jsonHeaders})

  const {entryAssetRef, ...saved} = snapshot
  const live = await readable.json()
  if (typeof live?.rev !== 'string' || typeof live.entry !== 'string') return notFound()

  // Path reads serve the current revision. Its immutable history row must name the same blob.
  if (live.rev !== rev) {
    const current = await revision(live.rev)
    if (!current.ok) return new Response(current.body, {status: current.status, headers: jsonHeaders})
    const liveSnapshot = readBarkifactSnapshot(await current.json(), id, live.rev)
    if (!liveSnapshot || !('entryAssetRef' in liveSnapshot) || liveSnapshot.entryAssetRef !== entryAssetRef) return notFound()
  }

  const file = await bpFetch(withDataset(item, at, new URLSearchParams({path: 'index.html'})), {}, token, {at, fresh: true})
  if (!file.ok) return new Response(file.body, {status: file.status, headers: jsonHeaders})
  const index = await file.json()
  // The detail response contains the HTML from the same read as live.rev. Check for a racing publish.
  if (index?.path !== 'index.html' || index.text !== live.entry) return notFound()
  return Response.json({...saved, entry: index.text}, {headers: jsonHeaders})
}
