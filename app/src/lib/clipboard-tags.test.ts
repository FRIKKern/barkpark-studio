import {test} from 'node:test'
import assert from 'node:assert/strict'
import {register} from 'node:module'
// A tags field stores a list of strings and a markdown field a string (lib/broken.ts), so a paste
// takes them as such (lib/clipboard.ts signature), as in Sanity.
// clipboard.ts reaches components/Toasts, so it loads through save-flow.hooks.mjs.
register('./save-flow.hooks.mjs', import.meta.url)
const {transfer} = await import('./clipboard.ts')

test('a list of strings pastes into a tags field', () => {
  assert.deepEqual(transfer({name: 'n', sig: 'array:string', value: ['a', 'b']}, {name: 'p', type: 'tags'} as never, undefined), {value: ['a', 'b']})
})

test('a string pastes into a tags field as one more tag', () => {
  assert.deepEqual(transfer({name: 'n', sig: 'string', value: 'c'}, {name: 'p', type: 'tags'} as never, ['x']), {value: ['x', 'c']})
})

test('text pastes into a markdown field', () => {
  assert.deepEqual(transfer({name: 'n', sig: 'string', value: '# Hi'}, {name: 'p', type: 'markdown'} as never, undefined), {value: '# Hi'})
})
