import {afterEach, expect, test, vi} from 'vitest'
import {applyBlockOps, readBlocks, type OpsResult} from '../src/lib/blocks'

vi.mock('@tanstack/react-start', () => ({createServerFn: () => ({validator() { return this }, handler: (fn: unknown) => fn})}))
vi.mock('@tanstack/react-start/server-only', () => ({}))
vi.mock('@tanstack/react-start/server', () => ({
  getRequestUrl: () => new URL('https://studio.example/_serverFn/blocks'),
  getRequestHeader: (name: string) => name === 'referer' ? 'https://studio.example/w/news/p/desk/d/stage/structure/paper;brief' : undefined,
}))
vi.mock('../src/server/auth', () => ({currentEditor: () => ({token: 'synthetic-token'}), signInRequired: () => true}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const scope = 'https://core.example/w/news/p/desk'
const ops = [{op: 'remove-block', id: 'a'}]
const view = 'ab'.repeat(32)
function stubFetch() {
  vi.stubEnv('BARKPARK_URL', 'https://core.example')
  vi.stubEnv('BARKPARK_WORKSPACE', 'default')
  const fetch = vi.fn<typeof globalThis.fetch>()
  vi.stubGlobal('fetch', fetch)
  return fetch
}

function transport(headers: Record<string, string>, response: Response) {
  return stubFetch()
    .mockResolvedValueOnce(Response.json({result: {_rev: 'doc', rev: 7, blocks: [{id: 'a', type: 'paragraph'}]}}, {headers}))
    .mockResolvedValueOnce(response)
}

// Core a5d4e853: BulldocsNativeBlockViewTest and the scoped PaperOpsController.
const paperRead = `${scope}/v1/data/doc/stage/paper/brief?perspective=raw&bpmlView=blocks`
const paperOps = `${scope}/v1/papers/brief/ops?dataset=stage`
const heading = {id: 'h', type: 'heading', level: 2, text: 'Original'}
const image = {id: 'pic', type: 'image', src: 'https://example.com/x.png', alt: 'An image'}

test.each([{...heading, text: 'Revised'}, {...image, alt: 'A described image'}])(
  'an image paper can replace its $type and remove it with the receipt proof',
  async (block) => {
    const blocks = [heading, image]
    const next = 'c'.repeat(64)
    // BPML cannot print this paper. Only the native read issues a proof.
    const fetch = stubFetch().mockImplementationOnce(async (url) => {
      const headers = new Headers()
      if (url === paperRead) {
        headers.set('x-paper-rev', '7')
        headers.set('x-bpml-view', view)
      }
      return Response.json({result: {_rev: 'doc', rev: 7, blocks}}, {headers})
    })
    const replace = {op: 'replace-block', id: block.id, block}
    const remove = {op: 'remove-block', id: block.id}
    for (const [ifRev, bpmlView, op] of [[7, view, replace], [8, next, remove]] as const) {
      fetch.mockImplementationOnce(async (_, init) => {
        const batch = JSON.parse(String(init?.body))
        if (batch.ifRev !== ifRev || batch.bpmlView !== bpmlView) return Response.json({}, {status: 412})
        expect(batch).toEqual({ifRev, bpmlView, ops: [op]})
        return Response.json({rev: ifRev + 1, bpmlView: ifRev === 7 ? next : 'd'.repeat(64)})
      })
    }
    const paper = {type: 'paper', id: 'brief'}
    const read = await readBlocks(paper.type, paper.id)
    expect(read.blocks).toEqual(blocks)
    const receipt = await applyBlockOps({data: {...paper, ifRev: read.rev, bpmlView: read.bpmlView, ops: [replace]}}) as OpsResult
    expect(receipt).toMatchObject({ok: true, rev: 8, bpmlView: next})
    if (!receipt.ok) throw new Error(receipt.message)
    const result = await applyBlockOps({data: {...paper, ifRev: receipt.rev, bpmlView: receipt.bpmlView, ops: [remove]}})
    expect(result).toMatchObject({ok: true, rev: 9})
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([paperRead, paperOps, paperOps])
  },
)

test('one scoped JSON read supplies the exact paper proof and the batch returns the next proof', async () => {
  const next = 'c'.repeat(64)
  const fetch = transport({'x-paper-rev': '7', 'x-bpml-view': view}, Response.json({rev: 8, bpmlView: next}))
  const read = await readBlocks('paper', 'brief')
  const result = await applyBlockOps({data: {type: 'paper', id: 'brief', ifRev: read.rev, bpmlView: read.bpmlView, ops}})
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([paperRead, paperOps])
  expect(fetch.mock.calls[1]?.[1]?.method).toBe('POST')
  expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toEqual({ifRev: 7, bpmlView: view, ops})
  expect(result).toMatchObject({ok: true, rev: 8, bpmlView: next})
})

test.each([200, 412, 422, 429])('without a header Core decides (%i), and Studio omits bpmlView', async (status) => {
  const fetch = transport({}, Response.json(status === 200 ? {rev: 8} : {error: {message: 'from Core'}}, {status}))
  const read = await readBlocks('paper', 'brief')
  const result = await applyBlockOps({data: {type: 'paper', id: 'brief', ifRev: read.rev, bpmlView: read.bpmlView, ops}})
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toEqual({ifRev: 7, ops})
  expect(result).toMatchObject(status === 200 ? {ok: true, rev: 8} : {ok: false, status, message: 'from Core'})
})

test.each([['article', undefined], ['paper', 'body']])('%s / %s keeps the document route and body', async (type, field) => {
  const fetch = transport({}, Response.json({result: {rev: 'next'}}))
  const read = await readBlocks(type, 'brief', field)
  const result = await applyBlockOps({data: {type, id: 'brief', field, ifRev: read.rev, ops}})
  const path = `${scope}/v1/data/doc/stage/${type}/brief`
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([`${path}?perspective=drafts`, `${path}${field ? '/fields/body' : ''}/ops`])
  expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toEqual({ifRev: 'doc', ops, ...(field && {fence: 'blocks'})})
  expect(result).toMatchObject({ok: true, rev: 'next'})
})
