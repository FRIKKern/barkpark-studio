// The seed's publishes (scripts/seed-barkpark.mjs reset): each stored draft's review, then a
// publish with that review confirmed. Never an identity-only publish (Barkpark Core #37156: 428).
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {reviewedPublishes} from './publish-review.mjs'

const docs = [
  {_id: 'a', _type: 'post'},
  {_id: 'b', _type: 'author'},
  {_id: 'c', _type: 'task'},
]

test('each stored draft is reviewed, and its publish carries that review confirmed, in order', async () => {
  const asked = []
  const publishes = await reviewedPublishes(docs, async (id, type) => (asked.push(`${type}:${id}`), {id, type, review: `signed:${id}`}))
  assert.deepEqual(asked.sort(), ['author:b', 'post:a', 'task:c'])
  assert.deepEqual(publishes, [
    {publish: {id: 'a', type: 'post', publishApproval: {review: 'signed:a', confirm: true}}},
    {publish: {id: 'b', type: 'author', publishApproval: {review: 'signed:b', confirm: true}}},
    {publish: {id: 'c', type: 'task', publishApproval: {review: 'signed:c', confirm: true}}},
  ])
})

test('an answer with no signed review (or JSON null) throws: nothing is published unreviewed', async () => {
  for (const answer of [null, {}, {review: ''}, {review: 7}, 'signed']) {
    await assert.rejects(reviewedPublishes(docs.slice(0, 1), async () => answer), /publish-review a: no signed review/)
  }
})

test('a refused review stops the seed before any publish', async () => {
  await assert.rejects(
    reviewedPublishes(docs, async (id) => {
      if (id === 'b') throw new Error('POST /v1/data/publish-review/x → 404')
      return {review: `signed:${id}`}
    }),
    /404/,
  )
})

test('at most `concurrency` reviews are asked at once', async () => {
  let open = 0
  let most = 0
  const many = Array.from({length: 20}, (_, i) => ({_id: `d${i}`, _type: 'post'}))
  await reviewedPublishes(
    many,
    async (id) => {
      most = Math.max(most, ++open)
      await new Promise((r) => setTimeout(r, 2))
      open--
      return {review: `signed:${id}`}
    },
    {concurrency: 3},
  )
  assert.equal(most, 3)
})

test('seed-barkpark.mjs publishes only reviewed drafts: no identity-only publish mutation', () => {
  const seed = readFileSync(new URL('../seed-barkpark.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(seed, /\{publish: \{id: d\._id, type: d\._type\}\}/)
  assert.match(seed, /await mutate\(await reviewedPublishes\(docs, /)
  assert.match(seed, /\/v1\/data\/publish-review\/\$\{DATASET\}/)
})
