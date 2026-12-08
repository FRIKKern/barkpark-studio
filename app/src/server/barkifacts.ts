import {advertisesBarkifacts, BARKIFACTS_PATH, readBarkifactSnapshot} from '../lib/barkifacts'
import {describeToken} from './auth'
import {bpFetch, bpRoot, requestToken, scope} from './barkpark'
import type {Scope} from '../lib/scope'

const jsonHeaders = {'content-type': 'application/json', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff'}
const notFound = () => Response.json({error: {code: 'not_found', message: 'Not found'}}, {status: 404, headers: jsonHeaders})

/** The flat manifest knows the token's workspace. Check the project route as well because
 * a Studio scope switch can select another workspace and login sessions use the flat default. */
export async function barkifactsEnabled(at?: Scope): Promise<boolean> {
  const here = at ?? scope()
  const manifest = await bpRoot('/v1/capabilities', {signal: AbortSignal.timeout(2500)})
    .then(async (res) => res.ok ? advertisesBarkifacts(await res.json()) : undefined)
    .catch(() => undefined)
  if (here.workspace === 'default' && manifest === false) return false
  const response = await bpFetch(`${BARKIFACTS_PATH}?limit=1`, {signal: AbortSignal.timeout(2500)}, undefined, {at: here, retry: false})
  return response.ok
}

const segment = /^[\w-]+$/
export function barkifactProxy(request: Request, tail = ''): Promise<Response> {
  const [id, resource, rev, ...extra] = tail.split('/')
  const method = request.method
  if (extra.length || (tail && (!id || !segment.test(id)))) return Promise.resolve(notFound())
  if (rev && id && segment.test(rev) && resource === 'versions' && method === 'GET') return historical(id, rev)
  if (rev !== undefined || (resource !== undefined && (method !== 'GET' || !['versions', 'files'].includes(resource))))
    return Promise.resolve(notFound())
  if ((!id && !['GET', 'POST'].includes(method)) || (id && !['GET', 'PUT', 'DELETE'].includes(method)))
    return Promise.resolve(notFound())
  const suffix = id ? `/${id}${resource ? `/${resource}` : ''}` : ''
  return relay(request, BARKIFACTS_PATH + suffix + new URL(request.url).search)
}

async function relay(request: Request, path: string): Promise<Response> {
  const method = request.method
  const writing = method === 'POST' || method === 'PUT'
  if (writing && request.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json')
    return Response.json({error: {code: 'invalid_input', message: 'Expected JSON'}}, {status: 422, headers: jsonHeaders})
  const res = await bpFetch(path, writing ? {method, headers: {'content-type': 'application/json'}, body: await request.text()} : {method})
  return new Response(res.body, {status: res.status, headers: jsonHeaders})
}

async function historical(id: string, rev: string): Promise<Response> {
  // The Barkifact controller checks private visibility before the generic snapshot read.
  const readable = await bpFetch(`${BARKIFACTS_PATH}/${id}`, {}, undefined, {fresh: true})
  if (!readable.ok) return new Response(readable.body, {status: readable.status, headers: jsonHeaders})
  const {boundDataset} = await describeToken(requestToken())
  const res = await bpFetch(`/v1/data/revision/${encodeURIComponent(boundDataset ?? 'production')}/${rev}`)
  if (!res.ok) return new Response(res.body, {status: res.status, headers: jsonHeaders})
  const snapshot = readBarkifactSnapshot(await res.json(), id, rev)
  return snapshot ? Response.json(snapshot, {headers: jsonHeaders}) : notFound()
}
