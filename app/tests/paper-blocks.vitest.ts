import {beforeEach, expect, test, vi} from 'vitest'
import {applyBlockOps, readBlocks} from '../src/lib/blocks'
import {bpFetch} from '../src/server/barkpark'

vi.mock('@tanstack/react-start', () => ({createServerFn: () => ({validator() { return this }, handler: (fn: unknown) => fn})}))
vi.mock('../src/server/barkpark', () => ({bpFetch: vi.fn(), dataset: () => 'stage', underPressure: () => false}))

const core = vi.mocked(bpFetch)
const ops = [{op: 'remove-block', id: 'a'}]
const doc = (rev: number) => Response.json({result: {_rev: 'doc-rev', rev, blocks: [{type: 'paragraph', id: 'a'}]}})
const source = (rev: number, view: string) => new Response('BPML', {headers: {'x-paper-rev': String(rev), 'x-bpml-view': view}})
beforeEach(() => { core.mockReset() })

test('the paper batch carries the exact fingerprint of its matching BPML read and returns the new one', async () => {
  const id = 'a/b'
  const view = '0123456789abcdef'.repeat(4)
  const next = 'c'.repeat(64)
  core.mockResolvedValueOnce(doc(7)).mockResolvedValueOnce(source(7, view)).mockResolvedValueOnce(Response.json({rev: 8, bpmlView: next}))
  const read = await readBlocks('paper', id)
  expect(core.mock.calls[0]?.[0]).toBe('/v1/data/doc/stage/paper/a%2Fb?perspective=drafts')
  expect(core.mock.calls[1]?.[0]).toBe('/v1/papers/a%2Fb/source?format=bpml&dataset=stage&perspective=drafts')
  // Shared GETs only keep content-type. Proof must come from this read.
  expect(core.mock.calls[1]?.[3]?.fresh).toBe(true)
  expect(read).toMatchObject({rev: 7, docRev: 'doc-rev', bpmlView: view})
  const saved = await applyBlockOps({data: {type: 'paper', id, ifRev: read.rev, bpmlView: read.bpmlView, ops}})
  expect(core.mock.calls[2]?.[0]).toBe('/v1/papers/a%2Fb/ops?dataset=stage')
  expect(JSON.parse(String(core.mock.calls[2]?.[1]?.body))).toEqual({ifRev: 7, bpmlView: view, ops})
  expect(saved).toMatchObject({ok: true, rev: 8, bpmlView: next})
})

test('a write between JSON and BPML reads cannot pair old blocks with a newer fingerprint', async () => {
  core.mockResolvedValueOnce(doc(7)).mockResolvedValueOnce(source(8, 'b'.repeat(64)))
    .mockResolvedValueOnce(doc(8)).mockResolvedValueOnce(source(8, 'c'.repeat(64)))
  await expect(readBlocks('paper', 'p')).resolves.toMatchObject({rev: 8, bpmlView: 'c'.repeat(64)})
})

test('missing proof never becomes a paper write', async () => {
  core.mockResolvedValueOnce(doc(7)).mockResolvedValueOnce(source(7, ''))
  await expect(readBlocks('paper', 'p')).rejects.toThrow(/BPML/)
  await expect(applyBlockOps({data: {type: 'paper', id: 'p', ifRev: 7, ops}})).resolves.toMatchObject({ok: false, status: 412})
  expect(core).toHaveBeenCalledTimes(2)
})

test.each([['article', undefined], ['paper', 'body']])('%s / %s keeps the document route and batch', async (type, field) => {
  core.mockResolvedValueOnce(doc(7)).mockResolvedValueOnce(Response.json({result: {rev: 'next'}}))
  const read = await readBlocks(type, 'p', field)
  expect(read.rev).toBe('doc-rev')
  const saved = await applyBlockOps({data: {type, id: 'p', field, ifRev: read.rev, ops}})
  expect(core).toHaveBeenCalledTimes(2)
  expect(core.mock.calls[1]?.[0]).toBe(`/v1/data/doc/stage/${type}/p${field ? '/fields/body' : ''}/ops`)
  expect(JSON.parse(String(core.mock.calls[1]?.[1]?.body))).toEqual({ifRev: 'doc-rev', ops, ...(field && {fence: 'blocks'})})
  expect(saved).toEqual({ok: true, rev: 'next', throttled: false})
})

test('an echo reuses a receipt only at its own rev, then pulls again if another writer got there first', async () => {
  const receipt = {rev: 7, bpmlView: 'a'.repeat(64)}
  core.mockResolvedValueOnce(doc(7)).mockResolvedValueOnce(doc(8)).mockResolvedValueOnce(source(8, 'b'.repeat(64)))
  const echo = () => readBlocks('paper', 'p', undefined, undefined, receipt)
  await expect(echo()).resolves.toMatchObject(receipt)
  expect(core).toHaveBeenCalledTimes(1)
  await expect(echo()).resolves.toMatchObject({rev: 8, bpmlView: 'b'.repeat(64)})
})

test('a paper with no printable view stays readable and accepts only additions and moves without proof', async () => {
  core.mockResolvedValueOnce(doc(7)).mockResolvedValueOnce(Response.json({error: {code: 'bpml_unprintable'}}, {status: 422}))
    .mockResolvedValueOnce(Response.json({rev: 8}))
  const read = await readBlocks('paper', 'p')
  expect(read.blocks[0]?.id).toBe('a')
  const batch = {type: 'paper', id: 'p', ifRev: read.rev, bpmlView: read.bpmlView}
  await expect(applyBlockOps({data: {...batch, ops}})).resolves.toMatchObject({ok: false, status: 412})
  const additions: Parameters<typeof applyBlockOps>[0]['data']['ops'] = [{op: 'append-block', block: {id: 'b', type: 'paragraph'}}, {op: 'move-block', id: 'a', after: 'b'}]
  await expect(applyBlockOps({data: {...batch, ops: additions}})).resolves.toMatchObject({ok: true, rev: 8})
  expect(core).toHaveBeenCalledTimes(3)
})

test('a 412 with an actual rev comes back to the editor without another write', async () => {
  core.mockResolvedValueOnce(Response.json({error: {code: 'precondition_failed', details: {actual: 8}}}, {status: 412}))
  const refused = await applyBlockOps({data: {type: 'paper', id: 'p', ifRev: 7, bpmlView: 'a'.repeat(64), ops}})
  expect(refused).toMatchObject({ok: false, status: 412, code: 'precondition_failed', actual: 8})
  expect(core).toHaveBeenCalledTimes(1)
})

test.each([{rev: 8}, {rev: 8, bpmlView: null}])('scoped receipt %j requires the saved BPML source before another write', async (receipt) => {
  const next = 'b'.repeat(64)
  core.mockResolvedValueOnce(Response.json(receipt)).mockResolvedValueOnce(doc(8))
    .mockResolvedValueOnce(source(8, next)).mockResolvedValueOnce(Response.json({rev: 9}))
  const batch = {type: 'paper', id: 'p', ops}
  const saved = await applyBlockOps({data: {...batch, ifRev: 7, bpmlView: 'a'.repeat(64)}})
  const echo = await readBlocks('paper', 'p', undefined, undefined, saved as typeof receipt)
  await applyBlockOps({data: {...batch, ifRev: echo.rev, bpmlView: echo.bpmlView}})
  expect(core.mock.calls[2]?.[0]).toBe('/v1/papers/p/source?format=bpml&dataset=stage&perspective=drafts')
  expect(JSON.parse(String(core.mock.calls[3]?.[1]?.body))).toEqual({ifRev: 8, bpmlView: next, ops})
})
