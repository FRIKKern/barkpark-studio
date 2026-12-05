import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {Schema} from './data'
import {referencePreset} from './incoming-refs.ts'
import {refStrength} from './refs.ts'

// "Add item" through a single weak reference field stores Sanity's weak shape, so the new
// document never blocks deleting the one it points to.

const schema = (weak?: boolean) => ({fields: [{name: 'parent', type: 'reference', to: ['page'], ...(weak ? {weak} : {})}]}) as unknown as Pick<Schema, 'fields'>

test('a weak reference field gets the weak reference object, as Sanity writes it', () => {
  const preset = referencePreset(schema(true), 'parent', 'page-1')
  assert.deepEqual(preset, {parent: {_type: 'reference', _ref: 'page-1', _weak: true}})
  assert.equal(refStrength(preset!.parent), 'weak')
})

test('a field that is not weak still gets the bare id', () => {
  assert.deepEqual(referencePreset(schema(), 'parent', 'page-1'), {parent: 'page-1'})
  assert.deepEqual(referencePreset(schema(false), 'parent', 'page-1'), {parent: 'page-1'})
})
