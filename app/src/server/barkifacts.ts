import {advertisesBarkifacts, BARKIFACTS_PATH, readBarkifactSnapshot} from '../lib/barkifacts'
import {describeToken} from './auth'
import {bpFetch, bpRoot, requestToken, scope} from './barkpark'
import type {Scope} from '../lib/scope'

const jsonHeaders = {'content-type': 'application/json', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff'}

function errorResponse(status: number, code: string, message: string): Response {
  return Response.json({error: {code, message}}, {status, headers: jsonHeaders})
}

// P1/4 ignores the dataset query and chooses the bearer token's dataset or production.
async function datasetError(at: Scope, token: string): Promise<Response | undefined> {
  const self = await describeToken(token)
  if (self.refused) return errorResponse(401, 'unauthorized', 'Sign in to use Barkifacts.')
  if (self.unknown) return errorResponse(503, 'dataset_unavailable', 'Could not verify which dataset the token can use for Barkifacts.')
  const bound = self.boundDataset ?? 'production'
  if (at.dataset !== bound) {
    const message = 'Studio is viewing ' + at.dataset + '. With this token, Barkifacts currently uses ' + bound + '.'
    return errorResponse(409, 'dataset_mismatch', message)
  }
}

function withDataset(path: string, at: Scope, query = new URLSearchParams()): string {
  query.set('dataset', at.dataset)
  return path + '?' + query
}

/** The manifest must advertise Barkifact and the selected project must allow it. */
export async function barkifactsEnabled(at?: Scope): Promise<boolean> {
  const here = at ?? scope()
  const manifest = await bpRoot('/v1/capabilities', {signal: AbortSignal.timeout(2500)})
    .then(async (res) => res.ok && advertisesBarkifacts(await res.json()))
    .catch(() => false)
  if (!manifest) return false
  const token = requestToken()
  if (await datasetError(here, token)) return false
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
  const mismatch = await datasetError(at, token)
  if (mismatch) return mismatch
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
  // The Barkifact controller checks private visibility before the generic snapshot read.
  const readable = await bpFetch(withDataset(BARKIFACTS_PATH + '/' + id, at), {}, token, {at, fresh: true})
  if (!readable.ok) return new Response(readable.body, {status: readable.status, headers: jsonHeaders})
  const res = await bpFetch('/v1/data/revision/' + encodeURIComponent(at.dataset) + '/' + rev, {}, token, {at})
  if (!res.ok) return new Response(res.body, {status: res.status, headers: jsonHeaders})
  const snapshot = readBarkifactSnapshot(await res.json(), id, rev)
  return snapshot ? Response.json(snapshot, {headers: jsonHeaders}) : errorResponse(404, 'not_found', 'Not found')
}
