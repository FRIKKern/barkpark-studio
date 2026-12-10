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
const account = {...here, workspace: 'account-workspace'}
const off = {nouns: []}
const on = {nouns: [{name: 'barkifact', plugin: 'barkifact'}]}
const page = {barkifacts: [], nextCursor: null}
const apiToken = {permissions: ['read', 'write'], boundDataset: null}
const session = {...apiToken, session: true}

beforeEach(() => {
  vi.resetAllMocks()
  scope.mockReturnValue(here)
  describeToken.mockResolvedValue(apiToken)
})

it.each([
  ['an empty noun list', {nouns: []}],
  ['a disabled Barkifact noun', {nouns: [{name: 'barkifact', plugin: 'barkifact', enabled: false}]}],
  ['an unreadable manifest', null],
])('keeps Barkifacts hidden for an API token with %s', async (_label, manifest) => {
  bpRoot.mockResolvedValue(Response.json(manifest, {status: manifest ? 200 : 503}))
  bpFetch.mockResolvedValue(Response.json(page))
  await expect(barkifactsEnabled(other)).resolves.toBe(false)
  expect(bpRoot).toHaveBeenCalledExactlyOnceWith('/v1/capabilities', {signal: expect.any(AbortSignal)})
  expect(bpFetch).not.toHaveBeenCalled()
})

it.each([
  ['GET', '', undefined],
  ['POST', '', {entry: '<title>Guide</title>'}],
  ['GET', 'a', undefined],
  ['PUT', 'a', {ifRev: 'old'}],
  ['DELETE', 'a', undefined],
  ['GET', 'a/versions/old', undefined],
])('refuses %s %s from /d/staging with a production-bound token before contacting Barkifacts', async (method, tail, body) => {
  scope.mockReturnValue({...other, dataset: 'staging'})
  describeToken.mockResolvedValue({...apiToken, boundDataset: 'production'})
  bpFetch.mockImplementation(async () => Response.json(page))
  const response = await barkifactProxy(new Request('https://studio.example/api/barkifacts?dataset=production', {
    method,
    headers: {referer: 'https://studio.example/w/another/p/default/d/staging/barkifacts', 'content-type': 'application/json'},
    body: body && JSON.stringify(body),
  }), tail)
  expect(bpFetch).not.toHaveBeenCalled()
  expect(response.status).toBe(409)
  await expect(response.json()).resolves.toMatchObject({
    error: {code: 'dataset_mismatch', message: 'Studio is viewing staging, but Barkifacts only works in production with this sign-in. Switch to production to continue.'},
  })
})

it.each([
  ['an unbound API token', apiToken],
  ['a staging-bound API token', {...apiToken, boundDataset: 'staging'}],
  ['an account session', session],
])('forwards the selected dataset with %s', async (_label, self) => {
  const staging = {...account, dataset: 'staging'}
  scope.mockReturnValue(staging)
  describeToken.mockResolvedValue(self)
  bpFetch.mockImplementation(async () => Response.json(page))
  const request = new Request('https://studio.example/api/barkifacts?limit=2&dataset=production')
  expect((await barkifactProxy(request)).status).toBe(200)
  expect(bpFetch).toHaveBeenCalledExactlyOnceWith('/v1/barkifacts?limit=2&dataset=staging', {method: 'GET'}, 'synthetic-token', {at: staging})
})

it.each([
  ['a refused token', {...apiToken, refused: true}, 401, 'unauthorized', 'Sign in to use Barkifacts.'],
  ['unknown access', {...apiToken, unknown: true}, 503, 'dataset_unavailable', 'Could not check dataset access for Barkifacts. Try again.'],
  ['a session without read access', {...session, permissions: []}, 403, 'forbidden', 'You have no access to this workspace.'],
  ['an API token for another workspace', {...apiToken, elsewhere: true}, 403, 'forbidden', 'You have no access to this workspace.'],
] as const)('refuses the proxy with %s before contacting Barkifacts', async (_label, self, status, code, message) => {
  describeToken.mockResolvedValue(self)
  bpFetch.mockResolvedValue(Response.json(page))
  const response = await barkifactProxy(new Request('https://studio.example/api/barkifacts'))
  expect(response.status).toBe(status)
  await expect(response.json()).resolves.toEqual({error: {code, message}})
  expect(bpFetch).not.toHaveBeenCalled()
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

it('probes the selected staging dataset with an unbound API token', async () => {
  const staging = {...other, dataset: 'staging'}
  bpRoot.mockResolvedValue(Response.json(on))
  bpFetch.mockResolvedValue(Response.json(page))
  await expect(barkifactsEnabled(staging)).resolves.toBe(true)
  expect(bpFetch).toHaveBeenCalledExactlyOnceWith('/v1/barkifacts?limit=1&dataset=staging',
    {signal: expect.any(AbortSignal)}, 'synthetic-token', {at: staging, retry: false})
})

it.each([
  ['a refused token', {...apiToken, refused: true}],
  ['unknown access', {...apiToken, unknown: true}],
  ['a token bound to production', {...apiToken, boundDataset: 'production'}],
  ['an API token for another workspace', {...apiToken, elsewhere: true}],
  ['a session without read access', {...session, permissions: []}],
])('skips both probes in staging with %s', async (_label, self) => {
  describeToken.mockResolvedValue(self)
  bpRoot.mockResolvedValue(Response.json(on))
  bpFetch.mockResolvedValue(Response.json(page))
  await expect(barkifactsEnabled({...account, dataset: 'staging'})).resolves.toBe(false)
  expect(describeToken).toHaveBeenCalledExactlyOnceWith('synthetic-token', account.workspace)
  expect(bpRoot).not.toHaveBeenCalled()
  expect(bpFetch).not.toHaveBeenCalled()
})

it.each(['production', 'staging'])('probes the account session’s selected workspace and %s dataset directly', async (dataset) => {
  const at = {...account, dataset}
  describeToken.mockResolvedValue(session)
  bpRoot.mockResolvedValue(Response.json(off))
  bpFetch.mockResolvedValue(Response.json(page))
  await expect(barkifactsEnabled(at)).resolves.toBe(true)
  expect(describeToken).toHaveBeenCalledExactlyOnceWith('synthetic-token', account.workspace)
  expect(bpRoot).not.toHaveBeenCalled()
  expect(bpFetch).toHaveBeenCalledExactlyOnceWith('/v1/barkifacts?limit=1&dataset=' + dataset,
    {signal: expect.any(AbortSignal)}, 'synthetic-token', {at, retry: false})
})

it('keeps Barkifacts hidden when the account workspace returns 404', async () => {
  describeToken.mockResolvedValue(session)
  bpRoot.mockResolvedValue(Response.json(off))
  bpFetch.mockResolvedValue(Response.json({}, {status: 404}))
  await expect(barkifactsEnabled(account)).resolves.toBe(false)
  expect(bpRoot).not.toHaveBeenCalled()
  expect(bpFetch).toHaveBeenCalledExactlyOnceWith('/v1/barkifacts?limit=1&dataset=production',
    {signal: expect.any(AbortSignal)}, 'synthetic-token', {at: account, retry: false})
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
  describeToken.mockResolvedValue(session)
  const content = {entry: '<p>Old</p>', files: []}
  bpFetch.mockResolvedValueOnce(Response.json({id: 'a'})).mockResolvedValueOnce(Response.json({revision: {
    doc_id: 'a', rev: 'old', type: 'barkifact', action: 'publish', title: 'First guide', content,
  }}))
  const response = await barkifactProxy(request, 'a/versions/old')
  expect(bpFetch).toHaveBeenNthCalledWith(2, '/v1/barkifacts/a?dataset=release', {}, 'synthetic-token', {at: release, fresh: true})
  expect(bpFetch).toHaveBeenNthCalledWith(3, '/v1/data/revision/release/old', {}, 'synthetic-token', {at: release})
  await expect(response.json()).resolves.toEqual({id: 'a', rev: 'old', title: 'First guide', description: null, icon: null, ...content})
})

const savedEntry = '<p>Saved HTML</p>'
const storedIndex = {path: 'index.html', contentType: 'text/html', size: savedEntry.length}
const storedPhoto = {path: 'photo.png', contentType: 'image/png', size: 100}
const inlineNotes = {path: 'notes.txt', contentType: 'text/plain', size: 3, text: 'old'}

function historyRevision(rev: string, index: {text: string} | {assetRef: string}) {
  return Response.json({revision: {
    doc_id: 'a', rev, type: 'barkifact', action: 'publish', title: 'First guide',
    content: {files: [{...storedIndex, ...index}, {...storedPhoto, assetRef: 'photo-asset'}, inlineNotes]},
  }})
}

it('omits asset references from the browser snapshot when the index is inline', async () => {
  bpFetch.mockResolvedValueOnce(Response.json({rev: 'live'}))
    .mockResolvedValueOnce(historyRevision('old', {text: savedEntry}))

  const response = await barkifactProxy(new Request('https://studio.example/api/barkifacts/a/versions/old'), 'a/versions/old')
  expect(response.status).toBe(200)
  await expect(response.json()).resolves.toEqual({
    id: 'a', rev: 'old', title: 'First guide', entry: savedEntry, description: null, icon: null, files: [storedPhoto, inlineNotes],
  })
})

it('returns the detail HTML and omits asset references when both revisions share the stored index', async () => {
  const release = {...other, dataset: 'release'}
  scope.mockReturnValue(release)
  bpFetch.mockResolvedValueOnce(Response.json({rev: 'live', entry: savedEntry}))
    .mockResolvedValueOnce(historyRevision('old', {assetRef: 'index-asset'}))
    .mockResolvedValueOnce(historyRevision('live', {assetRef: 'index-asset'}))

  const response = await barkifactProxy(new Request('https://studio.example/api/barkifacts/a/versions/old'), 'a/versions/old')
  expect(bpFetch).toHaveBeenNthCalledWith(3, '/v1/data/revision/release/live', {}, 'synthetic-token', {at: release})
  expect(bpFetch).toHaveBeenCalledTimes(3)
  expect(response.status).toBe(200)
  await expect(response.json()).resolves.toEqual({
    id: 'a', rev: 'old', title: 'First guide', entry: savedEntry, description: null, icon: null, files: [storedPhoto, inlineNotes],
  })
})

it.each([
  ['a different asset', {assetRef: 'new-index-asset'}],
  ['inline text', {text: savedEntry}],
] as const)('returns 404 when the stored historical index was replaced by %s', async (_case, liveIndex) => {
  bpFetch.mockResolvedValueOnce(Response.json({rev: 'live', entry: savedEntry}))
    .mockResolvedValueOnce(historyRevision('old', {assetRef: 'index-asset'}))
    .mockResolvedValueOnce(historyRevision('live', liveIndex))

  const response = await barkifactProxy(new Request('https://studio.example/api/barkifacts/a/versions/old'), 'a/versions/old')
  expect(response.status).toBe(404)
  expect(bpFetch).toHaveBeenCalledTimes(3)
})
