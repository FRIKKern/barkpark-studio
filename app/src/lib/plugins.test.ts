import assert from 'node:assert/strict'
import {test} from 'node:test'
import {studioBrand} from './plugins.ts'

test('studio brand: initials skip words that start with a dash or punctuation', () => {
  assert.equal(studioBrand('Gyldendal - Pensum Studio').initials, 'GP')
  assert.equal(studioBrand('Gyldendal Agency Studio').initials, 'GA')
  assert.equal(studioBrand('(Beta) Studio').initials, 'B')
  assert.equal(studioBrand('Øya 2 Studio').initials, 'Ø2')
  assert.equal(studioBrand(undefined).initials, 'B')
})
