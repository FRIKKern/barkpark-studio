import {beforeEach, expect, test, vi} from 'vitest'
import {applyBlockOps, readBlocks} from '../src/lib/blocks'
import {bpFetch} from '../src/server/barkpark'

vi.mock('@tanstack/react-start', () => ({createServerFn: () => ({validator() { return this }, handler: (fn: unknown) => fn})}))
vi.mock('../src/server/barkpark', () => ({bpFetch: vi.fn(), dataset: () => 'stage', underPressure: () => false}))

const core = vi.mocked(bpFetch)
const ops = [{op: 'remove-block', id: 'a'}]
const doc = (rev: number, view?: string) => Response.json(
  {result: {_rev: 'doc-rev', rev, blocks: [{type: 'paragraph', id: 'a'}]}},
  {headers: view ? {'x-bpml-view': view} : {}},
)
beforeEach(() => { core.mockReset() })

test('the paper batch carries the exact fingerprint of its matching BPML read and returns the new one', async () => {
  const id = 'a/b'
  const view = '0123456789abcdef'.repeat(4)
  const next = 'c'.repeat(64)
  core.mockResolvedValueOnce(doc(7, view)).mockResolvedValueOnce(Response.json({rev: 8, bpmlView: next}))
  const read = await readBlocks('paper', id)
  expect(core.mock.calls[0]?.[0]).toBe('/v1/data/doc/stage/paper/a%2Fb?perspective=drafts&bpmlView=true')
  // Shared GETs only keep content-type. Proof must come from this read.
  expect(core.mock.calls[0]?.[3]?.fresh).toBe(true)
  expect(read).toMatchObject({rev: 7, docRev: 'doc-rev', bpmlView: view})
  const saved = await applyBlockOps({data: {type: 'paper', id, ifRev: read.rev, bpmlView: read.bpmlView, ops}})
  expect(core.mock.calls[1]?.[0]).toBe('/v1/papers/a%2Fb/ops?dataset=stage')
  expect(JSON.parse(String(core.mock.calls[1]?.[1]?.body))).toEqual({ifRev: 7, bpmlView: view, ops})
  expect(saved).toMatchObject({ok: true, rev: 8, bpmlView: next})
})

test('revealing a heading at the same revision cannot lend its proof to a redacted JSON read', async () => {
  const hidden = 'a'.repeat(64)
  const visible = 'b'.repeat(64)
  const heading = {type: 'heading', id: 'h', text: ''}
  const redacted = Response.json({result: {_rev: 'doc', rev: 7, blocks: [heading]}}, {headers: {'x-bpml-view': hidden}})
  core.mockResolvedValueOnce(redacted).mockResolvedValueOnce(new Response('<h2 id="h">Visible</h2>', {
    headers: {'x-paper-rev': '7', 'x-bpml-view': visible},
  }))
  const read = await readBlocks('paper', 'p')
  expect(read).toMatchObject({rev: 7, blocks: [heading], bpmlView: hidden})
  expect(core).toHaveBeenCalledTimes(1)
})

test.each([undefined, 'invalid'])('an absent or malformed JSON fingerprint (%s) cannot authorize removal', async (view) => {
  core.mockResolvedValueOnce(doc(7, view))
  const read = await readBlocks('paper', 'p')
  expect(read.bpmlView).toBeNull()
  const batch = {type: 'paper', id: 'p', ifRev: read.rev, ops}
  await expect(applyBlockOps({data: {...batch, bpmlView: read.bpmlView}})).resolves.toMatchObject({ok: false, status: 412})
  await expect(applyBlockOps({data: batch})).resolves.toMatchObject({ok: false, status: 412})
  expect(core).toHaveBeenCalledTimes(1)
})

test.each([['article', undefined], ['paper', 'body']])('%s / %s keeps the document route and batch', async (type, field) => {
  core.mockResolvedValueOnce(doc(7)).mockResolvedValueOnce(Response.json({result: {rev: 'next'}}))
  const read = await readBlocks(type, 'p', field)
  expect(read.rev).toBe('doc-rev')
  expect(core.mock.calls[0]?.[0]).toBe(`/v1/data/doc/stage/${type}/p?perspective=drafts`)
  const saved = await applyBlockOps({data: {type, id: 'p', field, ifRev: read.rev, ops}})
  expect(core).toHaveBeenCalledTimes(2)
  expect(core.mock.calls[1]?.[0]).toBe(`/v1/data/doc/stage/${type}/p${field ? '/fields/body' : ''}/ops`)
  expect(JSON.parse(String(core.mock.calls[1]?.[1]?.body))).toEqual({ifRev: 'doc-rev', ops, ...(field && {fence: 'blocks'})})
  expect(saved).toEqual({ok: true, rev: 'next', throttled: false})
})

test('a JSON echo carries its own proof even at the receipt revision', async () => {
  const receipt = {rev: 7, bpmlView: 'a'.repeat(64)}
  const current = 'b'.repeat(64)
  core.mockResolvedValueOnce(Response.json(receipt)).mockResolvedValueOnce(doc(7, current))
  await expect(applyBlockOps({data: {type: 'paper', id: 'p', ifRev: 6, bpmlView: 'c'.repeat(64), ops}})).resolves.toMatchObject(receipt)
  await expect(readBlocks('paper', 'p')).resolves.toMatchObject({rev: 7, bpmlView: current})
})

test('a paper with no printable view stays readable and accepts only additions and moves without proof', async () => {
  core.mockResolvedValueOnce(doc(7))
    .mockResolvedValueOnce(Response.json({rev: 8}))
  const read = await readBlocks('paper', 'p')
  expect(read.blocks[0]?.id).toBe('a')
  const batch = {type: 'paper', id: 'p', ifRev: read.rev, bpmlView: read.bpmlView}
  await expect(applyBlockOps({data: {...batch, ops}})).resolves.toMatchObject({ok: false, status: 412})
  const additions: Parameters<typeof applyBlockOps>[0]['data']['ops'] = [{op: 'append-block', block: {id: 'b', type: 'paragraph'}}, {op: 'move-block', id: 'a', after: 'b'}]
  await expect(applyBlockOps({data: {...batch, ops: additions}})).resolves.toMatchObject({ok: true, rev: 8})
  expect(core).toHaveBeenCalledTimes(2)
})

test('a 412 with an actual rev comes back to the editor without another write', async () => {
  core.mockResolvedValueOnce(Response.json({error: {code: 'precondition_failed', details: {actual: 8}}}, {status: 412}))
  const refused = await applyBlockOps({data: {type: 'paper', id: 'p', ifRev: 7, bpmlView: 'a'.repeat(64), ops}})
  expect(refused).toMatchObject({ok: false, status: 412, code: 'precondition_failed', actual: 8})
  expect(core).toHaveBeenCalledTimes(1)
})

test.each([{rev: 8}, {rev: 8, bpmlView: null}])('scoped receipt %j requires the saved JSON projection before another write', async (receipt) => {
  const next = 'b'.repeat(64)
  core.mockResolvedValueOnce(Response.json(receipt)).mockResolvedValueOnce(doc(8, next)).mockResolvedValueOnce(Response.json({rev: 9}))
  const batch = {type: 'paper', id: 'p', ops}
  const saved = await applyBlockOps({data: {...batch, ifRev: 7, bpmlView: 'a'.repeat(64)}})
  expect(saved).toMatchObject({ok: true, rev: 8})
  const echo = await readBlocks('paper', 'p')
  await applyBlockOps({data: {...batch, ifRev: echo.rev, bpmlView: echo.bpmlView}})
  expect(core.mock.calls[1]?.[0]).toBe('/v1/data/doc/stage/paper/p?perspective=drafts&bpmlView=true')
  expect(JSON.parse(String(core.mock.calls[2]?.[1]?.body))).toEqual({ifRev: 8, bpmlView: next, ops})
})
