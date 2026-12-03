import {test} from 'node:test'
import assert from 'node:assert/strict'
import {assetIdOf, batchToast, uploadBatch} from './media-drop.ts'

// B08: files dropped on the Media tool (or picked) go up one by one, into the open collection.
const t = (en: string, vars?: Record<string, unknown>) => en.replace(/\{(\w+)\}/g, (_, k: string) => String(vars?.[k]))
const files = (...names: string[]) => names.map((name) => ({name}))
type Member = {data: {collection: string; asset: string; member: boolean}}

test('B08: with a collection open, each new asset is added to it, by its id without the asset- prefix', async () => {
  const members: Member[] = []
  const progress: number[] = []
  const r = await uploadBatch(files('a.png', 'b.png'), {
    collection: 'col-1',
    uploadFile: async (f) => `asset-${f.name}-id`,
    setMember: async (d) => void members.push(d),
    onProgress: (done, of) => progress.push(done / of),
  })
  assert.deepEqual(r.uploaded, ['a.png-id', 'b.png-id'])
  assert.deepEqual(members, [
    {data: {collection: 'col-1', asset: 'a.png-id', member: true}},
    {data: {collection: 'col-1', asset: 'b.png-id', member: true}},
  ])
  assert.deepEqual(progress, [0.5, 1])
  assert.deepEqual(batchToast(r, t, 'Trips'), {title: 'Uploaded 2 files to Trips'})
})

test('B08: with no collection open, nothing is added to one', async () => {
  let added = 0
  const r = await uploadBatch(files('a.png'), {uploadFile: async () => 'asset-x', setMember: async () => void added++})
  assert.equal(added, 0)
  assert.deepEqual(r, {of: 1, uploaded: ['x'], failed: [], unfiled: []})
  assert.deepEqual(batchToast(r, t), {title: 'Uploaded 1 file'})
})

test('B08: one failed file is told in the one toast while the rest go on', async () => {
  const members: string[] = []
  const r = await uploadBatch(files('a.png', 'bad.png', 'c.png'), {
    collection: 'col-1',
    uploadFile: async (f) => (f.name === 'bad.png' ? Promise.reject(new Error('The file is too large to upload.')) : `asset-${f.name}`),
    setMember: async (d) => void members.push(d.data.asset),
  })
  assert.deepEqual(members, ['a.png', 'c.png'])
  assert.deepEqual(r.failed, [{name: 'bad.png', reason: 'The file is too large to upload.'}])
  assert.deepEqual(batchToast(r, t, 'Trips'), {tone: 'critical', title: 'Uploaded 2 of 3 files', description: 'Could not upload bad.png: The file is too large to upload.'})
})

test('B08: an upload the collection refuses stays in the library and is named', async () => {
  const r = await uploadBatch(files('a.png'), {collection: 'col-1', uploadFile: async () => 'asset-a', setMember: () => Promise.reject(new Error('forbidden')), reason: (e) => `said: ${(e as Error).message}`})
  assert.deepEqual(r.uploaded, ['a'])
  assert.deepEqual(batchToast(r, t, 'Trips'), {tone: 'critical', title: 'Uploaded 1 file to Trips', description: 'Could not add a.png to Trips: said: forbidden'})
})

test('B08: only the leading asset- is stripped from a ref', () => {
  assert.equal(assetIdOf('asset-abc-asset-1'), 'abc-asset-1')
  assert.equal(assetIdOf('plain'), 'plain')
})
