import {test} from 'node:test'
import assert from 'node:assert/strict'
import {reviewText} from './review-value.ts'

test('review changes: a list choice reads as the form titles it', () => {
  assert.equal(reviewText({type: 'select', options: {list: ['idea', 'review']}}, 'review'), 'Review')
  assert.equal(reviewText({type: 'select', options: [{value: 'x', label: 'X'}]}, 'x'), 'X')
  assert.equal(reviewText({type: 'integer', options: {list: [{value: 3, title: 'Three'}]}}, 3), 'Three')
  assert.equal(reviewText({type: 'float', options: {list: [1.5, 2]}}, 1.5), '1.5')
  assert.equal(reviewText({type: 'select', options: {list: ['idea', 'review']}}, 'done'), 'done')
})
