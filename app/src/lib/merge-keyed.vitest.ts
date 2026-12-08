import {describe, expect, test} from 'vitest'
import {mergeList3} from './merge.ts'

const members = [
  {
    name: 'reference',
    item: (_key: string, value: string) => ({_key, _type: 'reference', _ref: `entry-${value}`}),
  },
  {
    name: 'image',
    item: (_key: string, value: string) => ({_key, _type: 'image', asset: {_type: 'reference', _ref: `image-${_key}-640x480-png`}, alt: value}),
  },
  {
    name: 'custom object',
    item: (_key: string, value: string) => ({_key, _type: 'credit', name: value, role: 'illustrator'}),
  },
]

interface Scenario {
  name: string
  base: string[]
  a: string[]
  b: string[]
  aOnB: string[]
  bOnA: string[]
}

// Each letter denotes a key. An asterisk changes that item's value under the same key.
const scenarios: Scenario[] = [
  {name: 'both append', base: ['a', 'b', 'c'], a: ['a', 'b', 'c', 'x'], b: ['a', 'b', 'c', 'y'], aOnB: ['a', 'b', 'c', 'x', 'y'], bOnA: ['a', 'b', 'c', 'y', 'x']},
  {name: 'both prepend', base: ['a', 'b', 'c'], a: ['x', 'a', 'b', 'c'], b: ['y', 'a', 'b', 'c'], aOnB: ['x', 'y', 'a', 'b', 'c'], bOnA: ['y', 'x', 'a', 'b', 'c']},
  {
    name: 'both insert a run in the same gap',
    base: ['a', 'b', 'c'],
    a: ['a', 'x', 'u', 'b', 'c'],
    b: ['a', 'y', 'v', 'b', 'c'],
    aOnB: ['a', 'x', 'u', 'y', 'v', 'b', 'c'],
    bOnA: ['a', 'y', 'v', 'x', 'u', 'b', 'c'],
  },
  {name: 'insert in different gaps', base: ['a', 'b', 'c'], a: ['a', 'x', 'b', 'c'], b: ['a', 'b', 'y', 'c'], aOnB: ['a', 'x', 'b', 'y', 'c'], bOnA: ['a', 'x', 'b', 'y', 'c']},
  {name: 'both add to an empty array', base: [], a: ['x', 'u'], b: ['y', 'v'], aOnB: ['x', 'u', 'y', 'v'], bOnA: ['y', 'v', 'x', 'u']},
  {
    name: 'edit different items while inserting',
    base: ['a', 'b', 'c'],
    a: ['a*', 'x', 'b', 'c'],
    b: ['a', 'b', 'y', 'c*'],
    aOnB: ['a*', 'x', 'b', 'y', 'c*'],
    bOnA: ['a*', 'x', 'b', 'y', 'c*'],
  },
  {
    name: 'one editor removes an item outside both insertion anchors',
    base: ['a', 'b', 'c'],
    a: ['a', 'x', 'c'],
    b: ['a', 'y', 'b', 'c'],
    aOnB: ['a', 'x', 'y', 'c'],
    bOnA: ['a', 'y', 'x', 'c'],
  },
  {
    name: 'an insertion follows its surviving predecessor through a reorder',
    base: ['a', 'b', 'c'],
    a: ['a', 'b', 'x', 'c'],
    b: ['c', 'a', 'y', 'b'],
    aOnB: ['c', 'a', 'y', 'b', 'x'],
    bOnA: ['a', 'y', 'b', 'x', 'c'],
  },
  {
    name: 'the immediate predecessor was removed',
    base: ['a', 'b', 'c'],
    a: ['a', 'b', 'x', 'c'],
    b: ['a', 'y', 'c'],
    aOnB: ['a', 'x', 'y', 'c'],
    bOnA: ['a', 'y', 'x', 'c'],
  },
  {
    name: 'several predecessors were removed',
    base: ['a', 'b', 'c', 'd'],
    a: ['a', 'b', 'c', 'x', 'd'],
    b: ['a', 'y', 'd'],
    aOnB: ['a', 'x', 'y', 'd'],
    bOnA: ['a', 'y', 'x', 'd'],
  },
  {
    name: 'the only predecessor was removed but the following item survives',
    base: ['a', 'b', 'c'],
    a: ['a', 'x', 'b', 'c'],
    b: ['b', 'y', 'c'],
    aOnB: ['x', 'b', 'y', 'c'],
    bOnA: ['x', 'b', 'y', 'c'],
  },
  {
    name: 'all base items were removed while both editors added a run',
    base: ['a', 'b'],
    a: ['a', 'b', 'x', 'u'],
    b: ['y', 'v'],
    aOnB: ['x', 'u', 'y', 'v'],
    bOnA: ['y', 'v', 'x', 'u'],
  },
]

describe.each(members)('keyed $name arrays', ({item}) => {
  const list = (keys: string[]) => keys.map((token) => {
    const edited = token.endsWith('*')
    const key = edited ? token.slice(0, -1) : token
    return item(key, edited ? `${key}-edited` : key)
  })

  test.each(scenarios)('$name', ({base, a, b, aOnB, bOnA}) => {
    expect(mergeList3(list(base), list(a), list(b)), 'A rebased onto B').toEqual(list(aOnB))
    expect(mergeList3(list(base), list(b), list(a)), 'B rebased onto A').toEqual(list(bOnA))
  })
})
