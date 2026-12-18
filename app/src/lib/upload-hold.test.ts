import assert from 'node:assert/strict'
import {test} from 'node:test'
import {heldBody, setUploadHold, uploadHoldFor} from '../server/upload-hold.ts'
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

test('heldBody: the first chunk goes at once; the rest wait, and an abort ends the wait', async () => {
  const stop = new AbortController()
  const r = heldBody(chunks(3), 30_000, stop.signal).getReader()
  assert.deepEqual((await r.read()).value, new Uint8Array([0]))
  const next = r.read()
  const raced = await Promise.race([next.then(() => 'went'), new Promise((go) => setTimeout(go, 80, 'held'))])
  assert.equal(raced, 'held')
  const at = Date.now()
  stop.abort()
  assert.deepEqual((await next).value, new Uint8Array([1]))
  assert.ok(Date.now() - at < 1000, 'the abort ended the 30 s hold')
})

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
      await r.read()
      assert.equal(signal.aborted, true, 'upstream aborted mid-body')
      throw new DOMException('aborted', 'AbortError')
    },
    async () => dropped++,
  )
  assert.deepEqual(sent, {res: null, cancelled: true})
  assert.equal(read, 1)
  assert.equal(dropped, 0)
})
