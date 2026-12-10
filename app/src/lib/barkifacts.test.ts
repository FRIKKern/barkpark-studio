import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BarkifactConflictError, BarkifactError, advertisesBarkifacts, createBarkifactsClient, readBarkifactSnapshot, visibleBarkifactTools} from './barkifacts.ts'

const receipt = {
  id: 'a', rev: 'live', title: 'Guide', description: null, icon: null, visibility: 'private' as const,
  files: [{path: 'index.html', contentType: 'text/html', size: 3}], createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z',
}
const version = {rev: 'old', title: 'First guide', action: 'publish', inserted_at: '2026-12-01T00:00:00Z', actor: {kind: 'user', id: 'a', label: null}}
const historicalFile = {path: 'notes/å.txt', contentType: 'text/plain', size: 2, text: 'å'}
const snapshot = {id: 'a', rev: 'old', title: 'First guide', entry: '<p>Old</p>', description: null, icon: null, files: [historicalFile]}
const index = {path: 'index.html', contentType: 'text/html', size: snapshot.entry.length, text: snapshot.entry}
const revision = {doc_id: 'a', type: 'barkifact', rev: 'old', action: 'publish', title: snapshot.title}
const detail = {...receipt, files: [], entry: '<p>Now</p>', capabilities: null, contract: null, typeRef: null}

function rig(...replies: Response[]) {
  const requests: {path: string; method: string; body?: unknown}[] = []
  const api = createBarkifactsClient(async (path, init) => {
    requests.push({path, method: init?.method ?? 'GET', ...(init?.body && {body: JSON.parse(String(init.body))})})
    const response = replies.shift()
    assert.ok(response, 'unexpected request')
    return response
  })
  return {api, requests}
}

test('Barkifact client uses project API routes, encoded IDs, query parameters and JSON bodies', async () => {
  const page = {barkifacts: [receipt], nextCursor: 'cursor+'}
  const file = {...historicalFile}
  const deleted = {id: 'a', rev: 'live', deleted: true}
  const {api, requests} = rig(
    Response.json(page), Response.json(detail), Response.json(file), Response.json(receipt, {status: 201}),
    Response.json(receipt), Response.json({versions: [version]}), Response.json({files: receipt.files}), Response.json(deleted),
  )
  const id = 'art+#'
  const path = '/v1/barkifacts/art%2B%23'
  assert.deepEqual(await api.list({limit: 25, cursor: 'a+/='}), page)
  assert.deepEqual(await api.get(id), detail)
  assert.deepEqual(await api.getFile(id, file.path), file)
  assert.deepEqual(await api.publish({entry: detail.entry, files: [file]}), receipt)
  assert.deepEqual(await api.update(id, {ifRev: 'live', files: {[file.path]: null}}), receipt)
  assert.deepEqual(await api.versions(id), {versions: [version]})
  assert.deepEqual(await api.files(id), {files: receipt.files})
  assert.deepEqual(await api.remove(id), deleted)
  assert.deepEqual(requests, [
    {path: '/v1/barkifacts?limit=25&cursor=a%2B%2F%3D', method: 'GET'},
    {path, method: 'GET'},
    {path: path + '?path=notes%2F%C3%A5.txt', method: 'GET'},
    {path: '/v1/barkifacts', method: 'POST', body: {entry: detail.entry, files: [file]}},
    {path, method: 'PUT', body: {ifRev: 'live', files: {[file.path]: null}}},
    {path: path + '/versions', method: 'GET'},
    {path: path + '/files', method: 'GET'},
    {path, method: 'DELETE'},
  ])
})

test('revision conflicts carry the live receipt and other errors keep their envelope', async () => {
  const live = {...receipt, rev: 'different'}
  const {api} = rig(
    Response.json({...live, error: {code: 'rev_mismatch', message: 'Current revision changed'}}, {status: 409}),
    Response.json({error: {code: 'not_found', message: 'Not found'}}, {status: 404}),
    Response.json({error: {code: 'invalid_input', message: 'entry must contain HTML text'}}, {status: 422}),
  )
  await assert.rejects(api.update('a', {ifRev: 'stale', title: 'Other'}), (error) => {
    assert.ok(error instanceof BarkifactConflictError)
    assert.deepEqual(error.live, live)
    assert.equal(error.message, 'Current revision changed')
    return true
  })
  await assert.rejects(api.get('a'), (error) => error instanceof BarkifactError && error.status === 404 && error.code === 'not_found')
  await assert.rejects(api.publish({entry: ''}), (error) => error instanceof BarkifactError && error.status === 422 && error.code === 'invalid_input')
})

test('only inline files can be published or updated, with size measured in UTF-8', async () => {
  const {api, requests} = rig(Response.json(receipt), Response.json(receipt))
  const inline = {path: 'notes.txt', contentType: 'text/plain', text: 'å 🌱'}
  const asset = {path: 'photo.png', contentType: 'image/png', size: 100, assetRef: 'asset-1'}
  await assert.rejects(async () => {
    // @ts-expect-error Asset references are valid on reads only.
    await api.publish({entry: detail.entry, files: [asset]})
  }, (error) => error instanceof BarkifactError && error.code === 'invalid_input')
  await assert.rejects(async () => {
    // @ts-expect-error The update array also requires inline text or a deletion.
    await api.update('a', {ifRev: 'live', files: [asset]})
  }, (error) => error instanceof BarkifactError && error.code === 'invalid_input')
  await assert.rejects(async () => {
    // @ts-expect-error The update map requires inline text or a deletion.
    await api.update('a', {ifRev: 'live', files: {[asset.path]: asset}})
  }, (error) => error instanceof BarkifactError && error.code === 'invalid_input')
  await assert.rejects(async () => {
    await api.publish({entry: detail.entry, files: [{...inline, text: 'å'.repeat(32769)}]})
  }, (error) => error instanceof BarkifactError && error.code === 'invalid_input')
  assert.deepEqual(requests, [])
  await api.publish({entry: detail.entry, files: [inline]})
  await api.update('a', {ifRev: 'live', files: {[inline.path]: {contentType: inline.contentType, text: inline.text}}})
  assert.deepEqual(requests.map(({body}) => body), [
    {entry: detail.entry, files: [{...inline, size: 7}]},
    {ifRev: 'live', files: {[inline.path]: {contentType: inline.contentType, text: inline.text, size: 7}}},
  ])
})

test('rollback restores HTML through entry and sends only changes to other files', async () => {
  const liveIndex = {...index, text: detail.entry}
  const live = {...detail, files: [liveIndex, {path: 'later.txt', contentType: 'text/plain', size: 1, text: 'x'}]}
  const {api, requests} = rig(Response.json({...receipt, rev: 'restored'}))
  await assert.rejects(api.rollback(live, {...snapshot, id: 'other'}), BarkifactError)
  const saved = {...snapshot, files: [liveIndex, ...snapshot.files]}
  assert.equal((await api.rollback(live, saved)).rev, 'restored')
  assert.deepEqual(requests, [{path: '/v1/barkifacts/a', method: 'PUT', body: {
    ifRev: 'live', title: snapshot.title, entry: snapshot.entry, description: null, icon: null,
    files: [{path: 'later.txt', text: null}, historicalFile],
  }}])
})

test('rollback rejects saved files without inline text even when the proxy omits asset references', async () => {
  const {api, requests} = rig()
  const storedFile = {path: 'photo.png', contentType: 'image/png', size: 100}
  await assert.rejects(api.rollback(detail, {...snapshot, files: [storedFile]}),
    (error) => error instanceof BarkifactError && error.status === 422 && error.code === 'invalid_input')
  assert.deepEqual(requests, [])
})

test('history reads legacy entry-only revisions and prefers entry to index.html', () => {
  const body = (content: unknown) => ({revision: {...revision, content}})
  assert.deepEqual(readBarkifactSnapshot(body({entry: snapshot.entry}), 'a', 'old'), {...snapshot, files: []})
  assert.deepEqual(readBarkifactSnapshot(body({entry: '', files: [index, historicalFile]}), 'a', 'old'), {...snapshot, entry: ''})
})

test('history reads inline index.html and lists only the other files', () => {
  const body = (files: unknown[]) => ({revision: {...revision, content: {files}}})
  assert.deepEqual(readBarkifactSnapshot(body([index, historicalFile]), 'a', 'old'), snapshot)
  assert.deepEqual(readBarkifactSnapshot(body([index]), 'a', 'old'), {...snapshot, files: []})
  assert.deepEqual(readBarkifactSnapshot(body([historicalFile, index]), 'a', 'old'), snapshot)
})

test('history returns the entry asset reference for a stored index.html', () => {
  const {entry: _entry, ...saved} = snapshot
  const storedIndex = {path: index.path, contentType: index.contentType, size: index.size, assetRef: 'index-asset'}
  const body = {revision: {...revision, content: {files: [storedIndex, historicalFile]}}}
  assert.deepEqual(readBarkifactSnapshot(body, 'a', 'old'), {...saved, entryAssetRef: 'index-asset'})
})

test('history accepts only complete snapshots of that published Barkifact revision', () => {
  const saved = {...revision, content: {
    entry: snapshot.entry, files: snapshot.files,
  }}
  assert.deepEqual(readBarkifactSnapshot({revision: saved}, 'a', 'old'), snapshot)
  assert.equal(readBarkifactSnapshot({revision: saved}, 'b', 'old'), null)
  assert.equal(readBarkifactSnapshot({revision: saved}, 'a', 'other'), null)
  assert.equal(readBarkifactSnapshot({revision: {...saved, type: 'post'}}, 'a', 'old'), null)
  assert.equal(readBarkifactSnapshot({revision: {...saved, action: 'delete'}}, 'a', 'old'), null)
  assert.equal(readBarkifactSnapshot({revision: {...saved, content: {files: receipt.files}}}, 'a', 'old'), null)
  assert.equal(readBarkifactSnapshot({revision: {...saved, content: {entry: snapshot.entry, files: [{path: 'missing.txt'}]}}}, 'a', 'old'), null)
})

test('capability discovery only shows the tool for the Barkifact plugin noun', () => {
  const tools = [['/structure', 'Structure'], ['/barkifacts', 'Barkifacts'], ['/media', 'Media']] as const
  const off = advertisesBarkifacts({nouns: [{name: 'barkifact', plugin: 'something-else'}]})
  assert.equal(off, false)
  assert.equal(advertisesBarkifacts({}), false)
  assert.equal(advertisesBarkifacts({nouns: []}), false)
  assert.equal(advertisesBarkifacts({nouns: [{name: 'barkifact', plugin: 'barkifact', enabled: false}]}), false)
  assert.deepEqual(visibleBarkifactTools(tools, off), [tools[0], tools[2]])
  const on = advertisesBarkifacts({nouns: [{name: 'barkifact', plugin: 'barkifact'}]})
  assert.equal(on, true)
  assert.equal(visibleBarkifactTools(tools, on), tools)
})
