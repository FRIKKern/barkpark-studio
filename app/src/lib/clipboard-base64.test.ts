import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fromBase64, toBase64} from './clipboard-base64.ts'

// A large document's clipboard item encodes without RangeError and reads back the same.
test('a 500 KB item round-trips through toBase64 and fromBase64', () => {
  const s = JSON.stringify({body: 'Blåbær – ✓ rich text '.repeat(25_000)})
  assert.ok(new TextEncoder().encode(s).length > 500_000)
  assert.equal(fromBase64(toBase64(s)), s)
})

test('a short item encodes as btoa of its UTF-8 bytes', () => {
  assert.equal(toBase64('æ'), 'w6Y=')
  assert.equal(fromBase64('w6Y='), 'æ')
})
