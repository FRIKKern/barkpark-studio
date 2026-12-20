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

test('bpFetch reaches the scoped Bulldocs reader and the member-token ops route for the same dataset', async () => {
  vi.stubEnv('BARKPARK_URL', 'https://core.example')
  vi.stubEnv('BARKPARK_WORKSPACE', 'default')
  const view = 'b'.repeat(64)
  // Core 9d76c462, router.ex:3699–3706 + plugins/bulldocs.ex:421–424
  // (shared_root) and router.ex:4019–4049 (scoped_mutate). Only ops has /v1.
  const scope = 'https://core.example/w/news/p/desk'
  const routes = new Map([
    [`GET ${scope}/v1/data/doc/stage/paper/brief?perspective=drafts`, Response.json({result: {_rev: 'doc', rev: 7, blocks: [{id: 'a', type: 'paragraph', text: 'Hello'}]}})],
    [`GET ${scope}/papers/brief/source?format=bpml&dataset=stage&perspective=drafts`, new Response('BPML', {headers: {'x-paper-rev': '7', 'x-bpml-view': view}})],
    [`POST ${scope}/v1/papers/brief/ops?dataset=stage`, Response.json({rev: 8})],
  ])
  const fetch = vi.fn(async (url: string, init: RequestInit) =>
    routes.get(`${init.method ?? 'GET'} ${url}`) ?? new Response(null, {status: 404}))
  vi.stubGlobal('fetch', fetch)

  const read = await readBlocks('paper', 'brief')
  expect(read).toMatchObject({rev: 7, bpmlView: view})
  const ops = [{op: 'remove-block', id: 'a'}]
  const saved = await applyBlockOps({data: {type: 'paper', id: 'brief', ifRev: read.rev, bpmlView: read.bpmlView, ops}})
  expect(saved).toMatchObject({ok: true, rev: 8})
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(JSON.parse(String(fetch.mock.calls[2]?.[1].body))).toEqual({ifRev: 7, bpmlView: view, ops})
})
