// The image picker lists only what the field's options.accept takes (lib/image-picker.ts).
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {imagePickerPath, pickerShows} from './image-picker.ts'

test('a list of image types goes to Barkpark as its mime list, with type=image', () => {
  const path = imagePickerPath('production', 'image/png,image/webp', 0)
  assert.ok(path.startsWith('/v1/media/production?'))
  const q = new URL(path, 'http://x').searchParams
  assert.equal(q.get('type'), 'image')
  assert.equal(q.get('offset'), '0')
  assert.ok(path.includes('mime=image%2Fpng%2Cimage%2Fwebp'))
})

test("'image/*', no accept, or an extension rule adds no mime", () => {
  for (const accept of ['image/*', undefined, '', '.png', 'image/png,.webp', 'image/png, image/*']) {
    assert.ok(!imagePickerPath('production', accept, 100).includes('mime='), String(accept))
  }
  assert.ok(imagePickerPath('production', 'image/*', 100).includes('offset=100'))
})

test("'.png' keeps a.png and drops b.jpg", () => {
  assert.equal(pickerShows('.png', {name: 'a.png', mimeType: 'image/png'}), true)
  assert.equal(pickerShows('.png', {name: 'b.jpg', mimeType: 'image/jpeg'}), false)
})

test("'image/png' drops a JPEG, by its type or, with none, by its name", () => {
  assert.equal(pickerShows('image/png', {name: 'photo', mimeType: 'image/jpeg'}), false)
  assert.equal(pickerShows('image/png', {name: 'b.jpg'}), false)
  assert.equal(pickerShows('image/png', {name: 'a.png'}), true)
})

test("'image/*' and no accept keep every image, with or without a type", () => {
  for (const accept of ['image/*', undefined]) {
    assert.equal(pickerShows(accept, {name: 'b.jpg', mimeType: 'image/jpeg'}), true)
    assert.equal(pickerShows(accept, {name: 'untitled'}), true)
  }
})
