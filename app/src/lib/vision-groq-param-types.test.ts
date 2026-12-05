import {test} from 'node:test'
import assert from 'node:assert/strict'
import {groqTypes} from './vision-groq.ts'

test('Listen follows a type that comes from a param, or is written on the left, as Sanity\'s Vision does', () => {
  assert.deepEqual(groqTypes('*[_type == $t]', {t: 'post'}), ['post'])
  assert.deepEqual(groqTypes('*[$t == _type]', {t: 'post'}), ['post'])
  assert.deepEqual(groqTypes('*[_type in $ts]', {ts: ['a', 'b']}), ['a', 'b'])
  assert.deepEqual(groqTypes('*["post" == _type]'), ['post'])
  assert.deepEqual(groqTypes('*[_type == $t]', {}), [])
  assert.deepEqual(groqTypes('*[_type == $t || _type in $ts]', {t: 3, ts: 'post'}), []) // not a string, not an array
  assert.deepEqual(groqTypes('*[_type in $ts]', {ts: ['a', 2, null]}), ['a'])
  assert.deepEqual(groqTypes('*[_type == $toString]'), []) // a name on Object.prototype is no param
})
