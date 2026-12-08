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
  describeToken.mockResolvedValue({boundDataset: null})
})

it.each([
  ['an empty noun list', {nouns: []}],
  ['a disabled Barkifact noun', {nouns: [{name: 'barkifact', plugin: 'barkifact', enabled: false}]}],
  ['an unreadable manifest', null],
])('keeps Barkifacts hidden in a selected workspace with %s', async (_label, manifest) => {
  bpRoot.mockResolvedValue(Response.json(manifest, {status: manifest ? 200 : 503}))
  bpFetch.mockResolvedValue(Response.json(page))
  await expect(barkifactsEnabled(other)).resolves.toBe(false)
  expect(bpFetch).not.toHaveBeenCalled()
})

it.each([
  ['GET', '', undefined],
  ['POST', '', {entry: '<title>Guide</title>'}],
  ['GET', 'a', undefined],
  ['PUT', 'a', {ifRev: 'old'}],
  ['DELETE', 'a', undefined],
  ['GET', 'a/versions/old', undefined],
])('refuses %s %s from /d/staging with an unbound token before contacting Barkifacts', async (method, tail, body) => {
  scope.mockReturnValue({...other, dataset: 'staging'})
  bpFetch.mockImplementation(async () => Response.json(page))
  const response = await barkifactProxy(new Request('https://studio.example/api/barkifacts?dataset=production', {
    method,
    headers: {referer: 'https://studio.example/w/another/p/default/d/staging/barkifacts', 'content-type': 'application/json'},
    body: body && JSON.stringify(body),
  }), tail)
  expect(bpFetch).not.toHaveBeenCalled()
  expect(response.status).toBe(409)
  await expect(response.json()).resolves.toMatchObject({
    error: {code: 'dataset_mismatch', message: expect.stringMatching(/staging.*production/)},
  })
})

it('forwards the selected dataset and rejects a token bound to another dataset', async () => {
  const staging = {...other, dataset: 'staging'}
  scope.mockReturnValue(staging)
  describeToken.mockResolvedValueOnce({boundDataset: 'release'}).mockResolvedValueOnce({boundDataset: 'staging'})
  bpFetch.mockImplementation(async () => Response.json(page))
  const request = new Request('https://studio.example/api/barkifacts?limit=2&dataset=production')
  expect((await barkifactProxy(request)).status).toBe(409)
  expect(bpFetch).not.toHaveBeenCalled()
  expect((await barkifactProxy(request)).status).toBe(200)
  expect(bpFetch).toHaveBeenCalledExactlyOnceWith('/v1/barkifacts?limit=2&dataset=staging', {method: 'GET'}, 'synthetic-token', {at: staging})
})

it('reads the full capabilities manifest and keeps a disabled default workspace hidden', async () => {
  bpRoot.mockResolvedValue(Response.json(off))
  await expect(barkifactsEnabled()).resolves.toBe(false)
  expect(bpRoot).toHaveBeenCalledWith('/v1/capabilities', expect.objectContaining({signal: expect.any(AbortSignal)}))
  expect(bpFetch).not.toHaveBeenCalled()
})

it('checks the selected project only after the manifest enables Barkifact', async () => {
  bpRoot.mockImplementation(async () => Response.json(on))
  bpFetch.mockResolvedValueOnce(Response.json(page)).mockResolvedValueOnce(Response.json(page)).mockResolvedValueOnce(Response.json({}, {status: 404}))
  await expect(barkifactsEnabled(here)).resolves.toBe(true)
  await expect(barkifactsEnabled(other)).resolves.toBe(true)
  await expect(barkifactsEnabled(other)).resolves.toBe(false)
  expect(bpFetch.mock.calls.map(([path, , , opts]) => [path, opts.at])).toEqual([
    ['/v1/barkifacts?limit=1&dataset=production', here],
    ['/v1/barkifacts?limit=1&dataset=production', other],
    ['/v1/barkifacts?limit=1&dataset=production', other],
  ])
})

it('keeps Barkifacts hidden in staging until the token is explicitly bound to staging', async () => {
  const staging = {...other, dataset: 'staging'}
  bpRoot.mockImplementation(async () => Response.json(on))
  await expect(barkifactsEnabled(staging)).resolves.toBe(false)
  expect(bpFetch).not.toHaveBeenCalled()
  describeToken.mockResolvedValue({boundDataset: 'staging'})
  bpFetch.mockResolvedValue(Response.json(page))
  await expect(barkifactsEnabled(staging)).resolves.toBe(true)
  expect(bpFetch).toHaveBeenCalledExactlyOnceWith('/v1/barkifacts?limit=1&dataset=staging',
    {signal: expect.any(AbortSignal)}, 'synthetic-token', {at: staging, retry: false})
})

it('keeps the upstream conflict status and receipt through the JSON proxy', async () => {
  const conflict = {id: 'a', rev: 'live', error: {code: 'rev_mismatch', message: 'changed'}}
  bpFetch.mockResolvedValue(Response.json(conflict, {status: 409}))
  const body = JSON.stringify({ifRev: 'old'})
  const response = await barkifactProxy(new Request('https://studio.example/api/barkifacts/a', {
    method: 'PUT', headers: {'content-type': 'application/json'}, body,
  }), 'a')
  expect(bpFetch).toHaveBeenCalledWith('/v1/barkifacts/a?dataset=production',
    {method: 'PUT', headers: {'content-type': 'application/json'}, body}, 'synthetic-token', {at: here})
  expect(response.status).toBe(409)
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  await expect(response.json()).resolves.toEqual(conflict)
})

it('returns snapshots only after checking that the current Barkifact is readable', async () => {
  const request = new Request('https://studio.example/api/barkifacts/a/versions/old')
  bpFetch.mockResolvedValueOnce(Response.json({}, {status: 404}))
  expect((await barkifactProxy(request, 'a/versions/old')).status).toBe(404)
  expect(bpFetch).toHaveBeenCalledTimes(1)

  const release = {...other, dataset: 'release'}
  scope.mockReturnValue(release)
  describeToken.mockResolvedValue({boundDataset: 'release'})
  const content = {entry: '<p>Old</p>', files: []}
  bpFetch.mockResolvedValueOnce(Response.json({id: 'a'})).mockResolvedValueOnce(Response.json({revision: {
    doc_id: 'a', rev: 'old', type: 'barkifact', action: 'publish', title: 'First guide', content,
  }}))
  const response = await barkifactProxy(request, 'a/versions/old')
  expect(bpFetch).toHaveBeenNthCalledWith(2, '/v1/barkifacts/a?dataset=release', {}, 'synthetic-token', {at: release, fresh: true})
  expect(bpFetch).toHaveBeenNthCalledWith(3, '/v1/data/revision/release/old', {}, 'synthetic-token', {at: release})
  await expect(response.json()).resolves.toEqual({id: 'a', rev: 'old', title: 'First guide', description: null, icon: null, ...content})
})
