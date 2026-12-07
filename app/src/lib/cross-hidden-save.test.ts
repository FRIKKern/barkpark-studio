import assert from 'node:assert/strict'
import {register} from 'node:module'
import {after, test} from 'node:test'
import {QueryClient} from '@tanstack/react-query'
import type {Doc, Field, Schema} from './data.ts'
import {advisoryProblems} from './findings.ts'
import {known} from './persons.fixture.ts'
import {formCheck} from './publish-check.ts'

register('./save-flow.hooks.mjs', import.meta.url)
const edits = await import('./edits.ts')
Object.defineProperty(globalThis.navigator, 'onLine', {value: true, configurable: true})
after(() => edits.forgetEdits())

const rule = {
  name: 'needs_excerpt',
  title: 'A featured post needs an excerpt',
  rule: {any: [{field: 'featured', operator: 'neq', value: true}, {field: 'excerpt', operator: 'non_empty'}]},
  fields: ['excerpt'],
}
const finding = {path: '/excerpt', message: rule.title, code: 'cross_validation', params: {name: rule.name, fields: rule.fields, level: 'error'}}
const fieldVisibility: Record<string, Partial<Field>> = {
  'hidden: true': {hidden: true},
  visibleWhen: {visibleWhen: {field: 'featured', operator: 'eq', value: false}},
}

for (const [visibility, options] of Object.entries(fieldVisibility)) {
  test(`a broken cross rule on a field hidden by ${visibility} shows once before and after saving`, {timeout: 3000}, async () => {
    const id = `cross-${visibility}`
    const schema: Schema = {
      name: 'post', title: 'Post', crossValidations: [rule],
      fields: [{name: 'featured', type: 'boolean'}, {name: 'excerpt', title: 'Excerpt', type: 'string', group: 'content', ...options}],
    }
    const original: Doc = {_id: `drafts.${id}`, _publishedId: id, _type: 'post', _rev: 'r1', _draft: true, _hasPublished: false, _updatedAt: '', featured: false}
    const qc = new QueryClient()
    qc.setQueryData(['doc', id], original)
    ;(globalThis as Record<string, unknown>).saveFlowServer = {
      read: async () => null,
      fetch: async (_page: string, _url: string, init: {body: string}) => {
        const [{patch}] = JSON.parse(init.body).mutations as [{patch: {set: {featured: boolean}}}]
        const document = {...original, ...patch.set, _rev: 'r2'}
        return {ok: true, status: 200, json: async () => ({
          results: [{id, operation: 'update', document}], warnings: [{code: 'schema_validation', findings: [finding]}],
        })}
      },
    }
    const editor = known('editor')
    const held = () => qc.getQueryData<Doc>(['doc', id])!
    const problems = () => {
      const own = formCheck(held(), schema, editor, undefined)
      return [...own, ...advisoryProblems(edits.advisoriesOf(id), schema, own, (en) => en)]
    }
    assert.deepEqual(problems(), [])
    edits.edit(qc, original, 'featured', true)
    const beforeSave = problems()
    edits.flush(qc, id)
    await edits.whenSaved(id)
    assert.equal(held()._rev, 'r2')
    assert.deepEqual(edits.advisoriesOf(id), [finding])
    const expected = [{path: '', title: '', message: rule.title, level: 'error'}]
    assert.deepEqual({beforeSave, afterSave: problems()}, {beforeSave: expected, afterSave: expected})
  })
}
