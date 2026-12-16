import {afterAll, beforeEach, expect, it, vi} from 'vitest'
import {askForAccess} from '../server/access-requests'

// barkpark #27028: Barkpark keeps a note of at most 500 characters (AccessRequest.note_max,
// Ecto's validate_length: graphemes, untrimmed). The studio server refuses a longer one
// itself, before calling Barkpark, with the answer Barkpark would give.
vi.mock('@tanstack/react-start/server-only', () => ({}))
vi.mock('../server/auth', () => ({loginSessionMode: () => true, currentEditor: () => ({token: 'synthetic-token'}), forgetToken: vi.fn()}))
vi.mock('../server/barkpark', () => ({scope: () => ({workspace: 'acme', project: 'default', dataset: 'production'})}))
vi.mock('../server/access-stub', () => ({accessStub: () => null, stubAnswer: vi.fn()}))

const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)
afterAll(() => vi.unstubAllGlobals())

beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockResolvedValue(Response.json({access_request: {id: 'r1'}}, {status: 202}))
})

const sent = () => JSON.parse(String(fetchMock.mock.calls[0]![1].body))

it('refuses a 501-character note without calling Barkpark, as Barkpark would', async () => {
  await expect(askForAccess('a'.repeat(501))).resolves.toEqual({
    ok: false,
    answer: {status: 422, code: 'unprocessable', message: 'note must be text of at most 500 characters'},
  })
  expect(fetchMock).not.toHaveBeenCalled()
})

it('counts characters as Barkpark does: untrimmed, one per emoji', async () => {
  await expect(askForAccess(` ${'a'.repeat(500)}`)).resolves.toMatchObject({ok: false})
  await expect(askForAccess('👩‍💻'.repeat(500))).resolves.toEqual({ok: true})
  expect(fetchMock).toHaveBeenCalledOnce()
})

it.each([
  ['a 500-character note', 'a'.repeat(500), {note: 'a'.repeat(500)}],
  ['an empty note', '', {}],
  ['no note', undefined, {}],
])('sends %s on to Barkpark', async (_label, note, body) => {
  await expect(askForAccess(note)).resolves.toEqual({ok: true})
  expect(fetchMock).toHaveBeenCalledOnce()
  expect(sent()).toEqual({workspace: 'acme', ...body})
})
