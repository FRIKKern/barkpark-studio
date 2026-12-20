import {afterEach, expect, test, vi} from 'vitest'
import {applyBlockOps, readBlocks} from '../src/lib/blocks'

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
function transport(headers: Record<string, string>, response: Response) {
  vi.stubEnv('BARKPARK_URL', 'https://core.example')
  vi.stubEnv('BARKPARK_WORKSPACE', 'default')
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({result: {_rev: 'doc', rev: 7, blocks: [{id: 'a', type: 'paragraph'}]}}, {headers}))
    .mockResolvedValueOnce(response)
  vi.stubGlobal('fetch', fetch)
  return fetch
}

// Core 08808e31 QueryController.show_doc! and the scoped PaperOpsController.
test('one scoped JSON read supplies the exact paper proof and the batch returns the next proof', async () => {
  const next = 'c'.repeat(64)
  const fetch = transport({'x-paper-rev': '7', 'x-bpml-view': view}, Response.json({rev: 8, bpmlView: next}))
  const read = await readBlocks('paper', 'brief')
  const result = await applyBlockOps({data: {type: 'paper', id: 'brief', ifRev: read.rev, bpmlView: read.bpmlView, ops}})
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    `${scope}/v1/data/doc/stage/paper/brief?perspective=drafts&bpmlView=true`,
    `${scope}/v1/papers/brief/ops?dataset=stage`,
  ])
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
