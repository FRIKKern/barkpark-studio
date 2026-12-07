import {test} from 'node:test'
import assert from 'node:assert/strict'
import {choiceOptions} from './array-members.ts'

// Sanity's legacy {value, label} pair reads its label beside a checkbox, as it does in a dropdown.
test('a checkbox titles a {value, label} choice by its label, then title, then the value', () => {
  const opts = choiceOptions([{value: 'nb', label: 'Norsk'}, {value: 'en', title: 'English'}, 3])
  assert.deepEqual(opts.map((o) => o.title), ['Norsk', 'English', '3'])
  assert.deepEqual(opts.map((o) => o.value), ['nb', 'en', 3])
})

test('a title wins over a label when a choice has both', () => {
  assert.equal(choiceOptions([{value: 'x', title: 'Title', label: 'Label'}])[0].title, 'Title')
})
