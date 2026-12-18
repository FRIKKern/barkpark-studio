// Barkpark's coded validation findings (barkpark#22375) in the studio's words.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import barkpark from '../i18n/nb/barkpark.ts'
import fields from '../i18n/nb/fields.ts'
import {findingsOf, findingsReason, isFieldConflict, findingSentence, type Finding} from './findings.ts'

const en = (s: string, vars?: Record<string, string | number>) => (vars ? s.replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all)) : s)
// The two chunks these strings live in, merged as i18n/nb.ts does (barkpark's last).
const nb: Record<string, string> = {...fields, ...barkpark}
const no = (s: string, vars?: Record<string, string | number>) => en(nb[s] ?? s, vars)
const f = (path: string, code: string, params: Finding['params'] = {}, message = 'English from Barkpark'): Finding => ({path, code, params, message})

test('each code in the studio’s words, in English and Norwegian; an unknown code keeps Barkpark’s English', () => {
  assert.equal(findingSentence(f('rating', 'number_too_large', {max: 5}), en), 'Must be lower than or equal to 5')
  assert.equal(findingSentence(f('rating', 'number_too_large', {max: 5}), no), 'Må være mindre enn eller lik 5')
  assert.equal(findingSentence(f('stage', 'not_in_list', {allowed: ['idea', 'done']}), no), 'Må være en av idea, done')
  assert.equal(findingSentence(f('x', 'something_new'), no), 'English from Barkpark')
  assert.equal(findingSentence(f('x', 'custom', {}, 'Written by the schema author'), no), 'Written by the schema author')
  assert.equal(findingSentence(f('/seo/x', 'custom', {}, '/seo/x: Written by the schema author'), no), 'Written by the schema author')
})

test('a refusal names each field by its title', () => {
  const titles: Record<string, string> = {title: 'Title', 'seo/metaDescription': 'SEO › Meta description'}
  const reason = findingsReason([f('title', 'required'), f('seo/metaDescription', 'string_too_short', {min: 50})], (p) => titles[p], no)
  assert.equal(reason, 'Title: Påkrevd. SEO › Meta description: Må være minst 50 tegn lang.')
})

test('only a 422 validation_failed with findings is read as one', () => {
  const body = {error: {code: 'validation_failed', message: 'document failed validation', findings: [f('title', 'required')]}}
  assert.deepEqual(findingsOf(`mutate 422: ${JSON.stringify(body)}`), body.error.findings)
  assert.equal(findingsOf(`mutate 422: {"error":{"code":"validation_failed","details":{"doc_id":["has already been taken"]}}}`), undefined)
  assert.equal(findingsOf(`mutate 403: ${JSON.stringify(body)}`), undefined)
})

test('a save’s advisory warnings carry the findings (#22406)', async () => {
  const {advisoryFindings, formPath} = await import('./findings.ts')
  const body = {warnings: [{code: 'patch.forked_published', message: 'x'}, {code: 'schema_validation', message: 'tags — Must have at most 3 items', findings: [f('tags', 'list_too_long', {max: 3})]}]}
  assert.deepEqual(advisoryFindings(body), [f('tags', 'list_too_long', {max: 3})])
  assert.deepEqual(advisoryFindings({}), [])
  assert.equal(formPath('/seo/metaDescription'), 'seo.metaDescription')
  assert.equal(formPath('/rating'), 'rating')
})

// task-af038d8b0d769e82: Barkpark's unknown_desk_icon advisory, in the studio's words.
test('an unknown desk icon is said with its name', () => {
  assert.equal(findingSentence({path: '/items/1/icon', message: 'x', code: 'unknown_desk_icon', params: {icon: 'nope'}}, en), 'Unknown icon "nope": use a Sanity icon name. The item shows without an icon')
})

// task-dc9b751450c2c2c4: Barkpark's unknown_desk_preset advisory, in the studio's words.
test('a desk preset that does not fit its type is said with its field and type', () => {
  assert.equal(
    findingSentence({path: '/items/0/initialValues/ghost', message: 'x', code: 'unknown_desk_preset', params: {field: 'ghost', type: 'page'}}, en),
    "Preset \"ghost\" does not fit page: name a field of the type with a value of its kind. The list's + leaves it out",
  )
})

// Barkpark decision 0022: a fields-fenced patch whose own field changed is a 422 field_conflict,
// a conflict the save queue rebases (as a 412). No other 422 is one.
test('isFieldConflict: only a whole 422 whose code is field_conflict; a malformed one is not', () => {
  const conflict = {error: {code: 'field_conflict', message: 'field changed', details: {fields: ['title'], expected: 'r1', actual: 'r2', id: 'drafts.a', index: 0}}}
  assert.equal(isFieldConflict(`mutate 422: ${JSON.stringify(conflict)}`), true)
  assert.equal(isFieldConflict(`mutate 422: ${JSON.stringify(conflict)}`.slice(0, 60)), false, 'cut short: not read as a conflict')
  assert.equal(isFieldConflict('mutate 422: {"error":{"code":"field_conflict"'), false, 'malformed')
  assert.equal(isFieldConflict('mutate 422: {"error":{"code":"field_conflict"}} trailing'), false, 'malformed')
  assert.equal(isFieldConflict(`mutate 422: ${JSON.stringify({error: {code: 'validation_failed', message: 'bad', findings: [f('title', 'required')]}})}`), false)
  assert.equal(isFieldConflict(`mutate 422: ${JSON.stringify({error: {code: 'invalid_document', message: 'field_conflict'}})}`), false)
  assert.equal(isFieldConflict(`mutate 422: ${JSON.stringify({error: {message: 'no code'}})}`), false)
  assert.equal(isFieldConflict('mutate 422: {}'), false)
  assert.equal(isFieldConflict('mutate 422: not json'), false)
  assert.equal(isFieldConflict(`mutate 412: ${JSON.stringify(conflict)}`), false)
  assert.equal(isFieldConflict(`mutate 400: ${JSON.stringify(conflict)}`), false)
})
