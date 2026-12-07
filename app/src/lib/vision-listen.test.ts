import {test} from 'node:test'
import assert from 'node:assert/strict'
import {listen, type ListenEvent} from './vision-listen.ts'

// Listen reads CRLF-framed events (valid SSE) and skips a frame whose data is not JSON,
// so one garbled event does not stop the list.
test('vision listen: CRLF frames are read and a bad frame is skipped', async () => {
  const chunks = [
    'event: welcome\r\ndata: {}\r\n\r\n',
    'event: mutation\r\ndata: {"documentId":"a"}\r',
    '\n\r\n',
    'event: mutation\r\ndata: {oops\r\n\r\n',
    'event: mutation\ndata: {"documentId":"b"}\n\n',
  ]
  const realFetch = globalThis.fetch
  globalThis.fetch = (async () => {
    const enc = new TextEncoder()
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (const s of chunks) c.enqueue(enc.encode(s))
        c.close()
      },
    })
    return new Response(body, {status: 200, headers: {'content-type': 'text/event-stream'}})
  }) as typeof fetch
  try {
    const seen: ListenEvent[] = []
    let opened = false
    const q = {query: '*', perspective: 'drafts', dataset: 'ci', params: '{}', version: 'vX'}
    const out = await listen(q, new AbortController().signal, (e) => seen.push(e), () => (opened = true))
    assert.equal(out, undefined)
    assert.equal(opened, true)
    assert.deepEqual(seen, [{documentId: 'a'}, {documentId: 'b'}])
  } finally {
    globalThis.fetch = realFetch
  }
})
