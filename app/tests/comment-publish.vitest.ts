import {expect, test, vi} from 'vitest'
import {editComment, moveCommentSelections} from '../src/lib/comments'
import {rangeMoves, threadsOf, type Comment} from '../src/lib/comment-threads'
import {bpFetch, bpReview} from '../src/server/barkpark'
import {currentEditor} from '../src/server/auth'

// Run the server handlers directly, with Core's draft and published versions kept separately.
vi.mock('@tanstack/react-start', () => ({createServerFn: () => ({validator() { return this }, handler: (fn: unknown) => fn})}))
vi.mock('../src/server/auth', () => ({currentEditor: vi.fn()}))
vi.mock('../src/server/barkpark', () => ({bpFetch: vi.fn(), bpReview: vi.fn(), dataset: () => 'test'}))
vi.mock('../src/server/listen', () => ({mutatedIds: () => []}))
vi.mock('../src/server/write-faults', () => ({writeFaultFor: () => undefined}))
vi.mock('../src/server/schemas', () => ({}))

test('a publisher moving an inline range after a body edit never publishes the viewer’s comment draft', async () => {
  const span = (offset: number) => ({anchor: {blockId: 'b', offset}, head: {blockId: 'b', offset: offset + 4}})
  const id = 'c1'
  const original: Comment = {
    _id: id, threadId: id, documentId: 'post', documentType: 'post', fieldPath: 'body', selection: span(0),
    authorEmail: 'viewer@example.org', message: 'Original', createdAt: '2026-12-18T12:00:00Z',
  }
  let draft = original
  let actor = original.authorEmail
  const publishes: unknown[] = []
  vi.mocked(currentEditor).mockImplementation(() => ({email: actor}) as ReturnType<typeof currentEditor>)
  vi.mocked(bpReview).mockImplementation(async () =>
    actor === original.authorEmail
      ? Response.json({error: {code: 'forbidden'}}, {status: 403})
      : Response.json({before: {content: original}, result: {content: draft}, review: 'publisher-review'}),
  )
  vi.mocked(bpFetch).mockImplementation(async (path, init) => {
    if (path.includes('/data/doc/')) return Response.json({result: draft})
    expect(path).toBe('/v1/data/mutate/test')
    for (const {patch, publish} of JSON.parse(String(init?.body)).mutations) {
      if (patch) draft = {...draft, ...patch.set}
      if (publish) publishes.push({actor, message: draft.message, publish})
    }
    return Response.json({results: []})
  })

  await editComment({data: {id, message: 'Viewer edit'}})
  expect(draft.message).toBe('Viewer edit')
  expect(publishes).toEqual([])

  actor = 'publisher@example.org'
  // The publisher inserted a prefix in the body. The canvas moved the existing highlight.
  const moves = rangeMoves(threadsOf([draft]), 'body', [{id, ...span(7)}], new Set([id]))
  await moveCommentSelections({data: {moves}})
  expect(draft).toMatchObject({message: 'Viewer edit', selection: span(7)})
  expect(publishes).toEqual([])
  expect(bpReview).not.toHaveBeenCalled()
})
