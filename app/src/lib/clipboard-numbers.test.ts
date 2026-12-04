import {test} from 'node:test'
import assert from 'node:assert/strict'
import {register} from 'node:module'
// Sanity has one number type: a number copied from an integer, float or number field pastes into
// any of the three (lib/clipboard.ts transfer), and an integer field refuses only a value that is not whole.
// clipboard.ts reaches components/Toasts, so it loads through save-flow.hooks.mjs.
register('./save-flow.hooks.mjs', import.meta.url)
const {transfer} = await import('./clipboard.ts')

test('an integer pastes into a number field', () => {
  assert.deepEqual(transfer({name: 'n', sig: 'integer', value: 3}, {name: 'p', type: 'number'} as never, undefined), {value: 3})
})

test('a number that is not whole is refused in an integer field', () => {
  assert.ok('why' in transfer({name: 'n', sig: 'number', value: 2.5}, {name: 'p', type: 'integer'} as never, undefined))
})

test('a whole number pastes into an integer field, and a number into a float field', () => {
  assert.deepEqual(transfer({name: 'n', sig: 'number', value: 4}, {name: 'p', type: 'integer'} as never, undefined), {value: 4})
  assert.deepEqual(transfer({name: 'n', sig: 'number', value: 4}, {name: 'p', type: 'float'} as never, undefined), {value: 4})
})
