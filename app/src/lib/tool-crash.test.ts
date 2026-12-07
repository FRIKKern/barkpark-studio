import {test} from 'node:test'
import assert from 'node:assert/strict'
import {crashFor, toolCrashHeading} from './tool-crash.ts'

const t = (en: string, vars?: Record<string, string | number>) => en.replace(/\{(\w+)\}/g, (_, k: string) => String(vars?.[k]))

test('J65: the tool crash card names the tool by its navbar title, else its name', () => {
  assert.equal(toolCrashHeading(t, {name: 'stats', title: 'Stats'}), 'The Stats tool crashed')
  assert.equal(toolCrashHeading(t, {name: 'stats', title: ''}), 'The stats tool crashed')
})

test('J65: a crash stays on the tool that threw it; another tool starts clean', () => {
  const crashed = {tool: 'stats', crash: {error: new Error('boom')}}
  assert.equal(crashFor(crashed, 'stats'), crashed)
  assert.deepEqual(crashFor(crashed, 'vision'), {tool: 'vision', crash: null})
  assert.deepEqual(crashFor({tool: '', crash: null}, 'stats'), {tool: 'stats', crash: null})
})
