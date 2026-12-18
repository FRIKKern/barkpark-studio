import assert from 'node:assert/strict'
import {test} from 'node:test'
import {armedUploadHolds, GRACE_MS, heldBody, MAX_HOLDS, setUploadHold, uploadHoldFor} from '../server/upload-hold.ts'
import {relayUpload} from './upload-relay.ts'

// e2e only (server/upload-hold.ts): upload-cancel.spec holds its own file's send to Barkpark after
// the first chunk, so its Cancel lands while the studio server still sends it on (on a loopback
// Barkpark 12 MB went in ~20 ms and the Cancel button was gone before the click).
const enc = new TextEncoder()
const multipart = (name: string) => enc.encode(`--b\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4\n`)
const withHooks = async (on: boolean, run: () => void | Promise<void>) => {
  const was = process.env.STUDIO_E2E_HOOKS
  if (on) process.env.STUDIO_E2E_HOOKS = '1'
  else delete process.env.STUDIO_E2E_HOOKS
  try {
    await run()
  } finally {
    if (was === undefined) delete process.env.STUDIO_E2E_HOOKS
    else process.env.STUDIO_E2E_HOOKS = was
  }
}
const chunks = (n: number) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < n; i++) c.enqueue(new Uint8Array([i]))
      c.close()
    },
  })
const readAll = async (body: ReadableStream<Uint8Array>) => {
  const out: number[] = []
  const r = body.getReader()
  for (let x = await r.read(); !x.done; x = await r.read()) out.push(x.value[0])
  return out
}

test('upload hold: off without STUDIO_E2E_HOOKS=1, even when armed; production never holds', () =>
  withHooks(false, () => {
    setUploadHold('a.pdf', 5000)
    assert.equal(uploadHoldFor(multipart('a.pdf')), 0)
    setUploadHold('a.pdf', 0)
  }))

test('upload hold: only for the named file, once; 0/null disarms; capped at 60 s', () =>
  withHooks(true, () => {
    assert.equal(uploadHoldFor(multipart('a.pdf')), 0, 'nothing armed')
    setUploadHold('a.pdf', 5000)
    assert.equal(uploadHoldFor(multipart('b.pdf')), 0, 'another file')
    assert.equal(uploadHoldFor(multipart('a.pdf')), 5000)
    assert.equal(uploadHoldFor(multipart('a.pdf')), 0, 'taken: fires once')
    setUploadHold('a.pdf', 5000)
    setUploadHold('a.pdf', 0)
    assert.equal(uploadHoldFor(multipart('a.pdf')), 0, 'disarmed with 0')
    setUploadHold('a.pdf', 5000)
    setUploadHold('a.pdf', null)
    assert.equal(uploadHoldFor(multipart('a.pdf')), 0, 'disarmed with null')
    setUploadHold('a.pdf', -1)
    assert.equal(uploadHoldFor(multipart('a.pdf')), 0, 'a negative hold arms nothing')
    setUploadHold('a.pdf', 10 * 60_000)
    assert.equal(uploadHoldFor(multipart('a.pdf')), 60_000)
  }))

test('heldBody: no hold is the same stream; a hold passes every chunk, in order, after its pause', async () => {
  const body = chunks(3)
  assert.equal(heldBody(body, 0, new AbortController().signal), body)
  const at = Date.now()
  assert.deepEqual(await readAll(heldBody(chunks(4), 120, new AbortController().signal)), [0, 1, 2, 3])
  assert.ok(Date.now() - at >= 100, 'held')
})

test('heldBody: the first chunk goes at once; the rest wait, and an abort ends the wait with no chunk after it', async () => {
  const stop = new AbortController()
  const r = heldBody(chunks(3), 30_000, stop.signal).getReader()
  assert.deepEqual((await r.read()).value, new Uint8Array([0]))
  const next = r.read()
  const raced = await Promise.race([next.then(() => 'went', () => 'went'), new Promise((go) => setTimeout(go, 80, 'held'))])
  assert.equal(raced, 'held')
  const at = Date.now()
  stop.abort()
  await assert.rejects(next, 'the read waiting on the hold ends in the abort, not in chunk 1')
  assert.ok(Date.now() - at < 1000, 'the abort ended the 30 s hold')
  await assert.rejects(r.read(), 'nor does any chunk come after')
})

test('heldBody: a cancel ends the wait at once, its timer and abort listener gone, no chunk after', async () => {
  const stop = new AbortController()
  let added = 0
  let removed = 0
  const add = stop.signal.addEventListener.bind(stop.signal)
  const remove = stop.signal.removeEventListener.bind(stop.signal)
  stop.signal.addEventListener = ((...a: Parameters<typeof add>) => (a[0] === 'abort' && added++, add(...a))) as typeof add
  stop.signal.removeEventListener = ((...a: Parameters<typeof remove>) => (a[0] === 'abort' && removed++, remove(...a))) as typeof remove
  let pulled = 0
  const source = new ReadableStream<Uint8Array>({pull: (c) => void c.enqueue(new Uint8Array([pulled++]))}, {highWaterMark: 0})
  const r = heldBody(source, 30_000, stop.signal).getReader()
  assert.deepEqual((await r.read()).value, new Uint8Array([0]))
  const next = r.read()
  await new Promise((go) => setTimeout(go, 30))
  assert.equal(added, 1, 'waiting on the abort')
  const at = Date.now()
  await r.cancel('gone')
  const got = await next
  assert.equal(got.done, true, 'no chunk after the cancel')
  assert.ok(Date.now() - at < 1000, 'the cancel ended the 30 s hold')
  assert.equal(removed, 1, 'its abort listener gone at the cancel, not at a later abort')
  assert.equal(pulled, 1, 'nothing more read from the source')
})

test('heldBody: an abort while the source read is out: that chunk never goes, nor any after', async () => {
  const stop = new AbortController()
  let push: ((n: number) => void) | undefined
  let reads = 0
  const source = new ReadableStream<Uint8Array>(
    {
      pull: (c) => {
        reads++
        if (reads === 1) return void c.enqueue(new Uint8Array([0]))
        return new Promise<void>((go) => (push = (n) => (c.enqueue(new Uint8Array([n])), go())))
      },
    },
    {highWaterMark: 0},
  )
  const r = heldBody(source, 1, stop.signal).getReader()
  assert.deepEqual((await r.read()).value, new Uint8Array([0]))
  const next = r.read()
  for (let i = 0; i < 100 && !push; i++) await new Promise((go) => setTimeout(go, 5))
  assert.ok(push, 'the source read is out, past the hold')
  stop.abort()
  push!(1)
  const got = await next.then((x) => x, (e: unknown) => ({error: e}))
  assert.ok('error' in got, `no chunk after the abort, got ${JSON.stringify(got)}`)
  await assert.rejects(r.read(), 'nor any after it')
})

test('upload hold: at most MAX_HOLDS armed, the oldest dropped first', () =>
  withHooks(true, () => {
    for (let i = 0; i < MAX_HOLDS + 5; i++) setUploadHold(`cap-${i}.pdf`, 5000)
    assert.equal(armedUploadHolds(), MAX_HOLDS)
    for (let i = 0; i < 5; i++) assert.equal(uploadHoldFor(multipart(`cap-${i}.pdf`)), 0, `cap-${i} dropped`)
    assert.equal(uploadHoldFor(multipart(`cap-${MAX_HOLDS + 4}.pdf`)), 5000, 'the newest kept')
    for (let i = 0; i < MAX_HOLDS + 5; i++) setUploadHold(`cap-${i}.pdf`, 0)
    assert.equal(armedUploadHolds(), 0)
  }))

test('upload hold: an armed hold no upload took expires after its time and a grace', () =>
  withHooks(true, () => {
    const real = Date.now
    let now = real()
    Date.now = () => now
    try {
      setUploadHold('old.pdf', 5000)
      setUploadHold('long.pdf', 10 * 60_000)
      now += 5000 + GRACE_MS - 1
      assert.equal(armedUploadHolds(), 2, 'still armed just before')
      now += 1
      assert.equal(armedUploadHolds(), 1, 'the 5 s hold gone')
      assert.equal(uploadHoldFor(multipart('old.pdf')), 0)
      now += 60_000 - 5000
      assert.equal(armedUploadHolds(), 0, 'a long hold expires on its 60 s cap plus grace')
      assert.equal(uploadHoldFor(multipart('long.pdf')), 0)
    } finally {
      Date.now = real
    }
  }))

test('upload relay with a hold: a cancel during it aborts upstream mid-body, nothing made or dropped', async () => {
  const gone = new AbortController()
  let dropped = 0
  let read = 0
  const sent = await relayUpload(
    new Uint8Array(300 * 1024),
    gone.signal,
    async (body, signal) => {
      const r = heldBody(body, 30_000, signal).getReader()
      await r.read()
      read++
      // Held after the first chunk: the browser's Cancel comes now.
      setTimeout(() => gone.abort(), 20)
      await assert.rejects(r.read(), 'no chunk after the abort')
      assert.equal(signal.aborted, true, 'upstream aborted mid-body')
      throw new DOMException('aborted', 'AbortError')
    },
    async () => dropped++,
  )
  assert.deepEqual(sent, {res: null, cancelled: true})
  assert.equal(read, 1)
  assert.equal(dropped, 0)
})
