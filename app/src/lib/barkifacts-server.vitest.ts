import {beforeEach, expect, it, vi} from 'vitest'
import {barkifactProxy, barkifactsEnabled} from '../server/barkifacts'

const {bpFetch, bpRoot, scope, describeToken} = vi.hoisted(() => ({
  bpFetch: vi.fn(),
  bpRoot: vi.fn(),
  scope: vi.fn(),
  describeToken: vi.fn(),
}))
vi.mock('../server/barkpark', () => ({bpFetch, bpRoot, scope, requestToken: () => 'synthetic-token'}))
vi.mock('../server/auth', () => ({describeToken}))

const here = {workspace: 'default', project: 'default', dataset: 'production'}
const other = {...here, workspace: 'another'}
const off = {nouns: []}
const on = {nouns: [{name: 'barkifact', plugin: 'barkifact'}]}
const page = {barkifacts: [], nextCursor: null}

beforeEach(() => {
  vi.resetAllMocks()
  scope.mockReturnValue(here)
})

it('reads the full capabilities manifest and keeps a disabled default workspace hidden', async () => {
  bpRoot.mockResolvedValue(Response.json(off))
  await expect(barkifactsEnabled()).resolves.toBe(false)
  expect(bpRoot).toHaveBeenCalledWith('/v1/capabilities', expect.objectContaining({signal: expect.any(AbortSignal)}))
  expect(bpFetch).not.toHaveBeenCalled()
})

it('checks the selected project when the manifest is enabled or belongs to another workspace', async () => {
  bpRoot.mockResolvedValueOnce(Response.json(on)).mockResolvedValueOnce(Response.json(off)).mockResolvedValueOnce(Response.json(on))
  bpFetch.mockResolvedValueOnce(Response.json(page)).mockResolvedValueOnce(Response.json(page)).mockResolvedValueOnce(Response.json({}, {status: 404}))
  await expect(barkifactsEnabled(here)).resolves.toBe(true)
  await expect(barkifactsEnabled(other)).resolves.toBe(true)
  await expect(barkifactsEnabled(other)).resolves.toBe(false)
  expect(bpFetch.mock.calls.map(([path, , , opts]) => [path, opts.at])).toEqual([
    ['/v1/barkifacts?limit=1', here], ['/v1/barkifacts?limit=1', other], ['/v1/barkifacts?limit=1', other],
  ])
})

it('keeps the upstream conflict status and receipt through the JSON proxy', async () => {
  const conflict = {id: 'a', rev: 'live', error: {code: 'rev_mismatch', message: 'changed'}}
  bpFetch.mockResolvedValue(Response.json(conflict, {status: 409}))
  const body = JSON.stringify({ifRev: 'old'})
  const response = await barkifactProxy(new Request('https://studio.example/api/barkifacts/a', {
    method: 'PUT', headers: {'content-type': 'application/json'}, body,
  }), 'a')
  expect(bpFetch).toHaveBeenCalledWith('/v1/barkifacts/a', {method: 'PUT', headers: {'content-type': 'application/json'}, body})
  expect(response.status).toBe(409)
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  await expect(response.json()).resolves.toEqual(conflict)
})

it('returns snapshots only after checking that the current Barkifact is readable', async () => {
  const request = new Request('https://studio.example/api/barkifacts/a/versions/old')
  bpFetch.mockResolvedValueOnce(Response.json({}, {status: 404}))
  expect((await barkifactProxy(request, 'a/versions/old')).status).toBe(404)
  expect(bpFetch).toHaveBeenCalledTimes(1)

  describeToken.mockResolvedValue({boundDataset: 'release'})
  const content = {entry: '<p>Old</p>', files: []}
  bpFetch.mockResolvedValueOnce(Response.json({id: 'a'})).mockResolvedValueOnce(Response.json({revision: {
    doc_id: 'a', rev: 'old', type: 'barkifact', action: 'publish', title: 'First guide', content,
  }}))
  const response = await barkifactProxy(request, 'a/versions/old')
  expect(bpFetch).toHaveBeenNthCalledWith(2, '/v1/barkifacts/a', {}, undefined, {fresh: true})
  expect(bpFetch).toHaveBeenNthCalledWith(3, '/v1/data/revision/release/old')
  await expect(response.json()).resolves.toEqual({id: 'a', rev: 'old', title: 'First guide', description: null, icon: null, ...content})
})
