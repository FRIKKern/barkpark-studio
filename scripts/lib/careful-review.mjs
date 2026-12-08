// The careful-review list in docs/decisions/0010: every file a keyed job runs, and every module that guards
// them. A change to a listed file gets a careful review before it merges. scripts/lib/careful-review.test.mjs
// holds the list to the repo both ways: a pinned file or guard missing from it is red, and so is a listed
// file that is gone, or neither pinned nor a guard.
import {execFileSync} from 'node:child_process'
import {existsSync, lstatSync, readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {dirname, isAbsolute, join, relative} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'

import {PINS} from './workflow-keys.mjs'

const require = createRequire(new URL('../../app/package.json', import.meta.url))
const {parse} = require('@babel/parser')
const {default: traverse} = require('@babel/traverse')
const checkout = fileURLToPath(new URL('../..', import.meta.url))

export const DOC = 'docs/decisions/0010-deploy-key-one-helper.md'
const BULLET = '- **Careful review**'
/** The modules that check pins and key handling. A file that loads a guard is a guard too. */
export const GUARD_ROOTS = ['scripts/lib/workflow-keys.mjs', 'scripts/lib/key-shims.mjs']

/** The paths the doc's careful-review bullet names, in backticks; a `folder/` holds the names after it. */
export function listed(doc) {
  const at = doc.indexOf(BULLET)
  if (at < 0) return []
  const bullet = doc.slice(at).split(/\n(?! )/)[0]
  let folder = ''
  const out = []
  for (const [, name] of bullet.matchAll(/`([^`]+)`/g)) {
    if (name.endsWith('/')) folder = name
    else out.push(folder + name)
  }
  return out
}

/** Every repo file a pinned job is: its workflow, the pins themselves, and each file it runs. */
export const pinned = (pins) => [PINS, ...pins.jobs.flatMap((p) => [`.github/workflows/${p.job.split(' ')[0]}`, ...Object.keys(p.runs)])]

const isGlobal = (expr, name) => expr.isIdentifier({name}) && !expr.scope.getBinding(name)
const strings = (values) => values.every((value) => typeof value === 'string')

function constInitializer(expr) {
  if (!expr.isIdentifier()) return
  const binding = expr.scope.getBinding(expr.node.name)
  if (binding?.kind === 'const' && binding.constant && binding.path.isVariableDeclarator() && binding.path.get('id').isIdentifier()) {
    return binding.path.get('init')
  }
}

function nodeFunction(expr, module, name) {
  return [module, `node:${module}`].some((id) => expr.referencesImport(id, name) ||
    (expr.isMemberExpression() && !expr.node.computed && expr.get('property').isIdentifier({name}) &&
      expr.get('object').referencesImport(id, 'default')))
}

function absoluteFileURL(value) {
  if (value instanceof URL) return value
  if (typeof value !== 'string') return
  if (isAbsolute(value)) return pathToFileURL(value)
  if (value.startsWith('file:')) return URL.parse(value)
}

/** Resolve the path expressions we can read statically, without running any source code. */
function pathValue(expr, sourceURL, seen = new Set()) {
  if (!expr?.node) return
  if (expr.isStringLiteral()) return expr.node.value

  const read = (part) => pathValue(part, sourceURL, seen)
  const init = constInitializer(expr)
  if (init?.node && !seen.has(init.node)) {
    seen.add(init.node)
    const value = read(init)
    seen.delete(init.node)
    return value
  }
  if (expr.isBinaryExpression({operator: '+'})) {
    const parts = [read(expr.get('left')), read(expr.get('right'))]
    if (strings(parts)) return parts.join('')
  }
  if (expr.isTemplateLiteral()) {
    const parts = expr.get('expressions').map(read)
    if (strings(parts)) return expr.node.quasis.map((part, i) => part.value.cooked + (parts[i] ?? '')).join('')
  }
  if (expr.isMemberExpression() && !expr.node.computed) {
    const object = expr.get('object')
    const property = expr.node.property.name
    if (object.isMetaProperty() && object.node.meta.name === 'import' && object.node.property.name === 'meta') {
      if (property === 'url') return sourceURL.href
      if (property === 'filename') return fileURLToPath(sourceURL)
      if (property === 'dirname') return dirname(fileURLToPath(sourceURL))
    }
    if (property === 'href') {
      const url = read(object)
      if (url instanceof URL) return url.href
    }
  }
  if (expr.isNewExpression() && isGlobal(expr.get('callee'), 'URL')) {
    const [path, base] = expr.get('arguments')
    const value = read(path)
    const from = read(base)
    if (typeof value === 'string' && (from === undefined || typeof from === 'string' || from instanceof URL)) {
      return URL.parse(value, from)
    }
  }
  if (expr.isCallExpression() && nodeFunction(expr.get('callee'), 'path', 'join')) {
    const parts = expr.get('arguments').map(read)
    if (strings(parts)) return join(...parts)
  }
}

function requireBase(callee, sourceURL) {
  if (isGlobal(callee, 'require')) return sourceURL
  const factory = constInitializer(callee) ?? callee
  if (factory.isCallExpression() && nodeFunction(factory.get('callee'), 'module', 'createRequire')) {
    return absoluteFileURL(pathValue(factory.get('arguments')[0], sourceURL))
  }
}

function dependencies(path, text, root) {
  const plugins = []
  if (/\.[cm]?tsx?$/.test(path)) plugins.push(['typescript', {dts: /\.d\.[cm]?ts$/.test(path)}])
  if (/\.[jt]sx$/.test(path)) plugins.push('jsx')
  let syntax
  try {
    syntax = parse(text, {sourceType: 'unambiguous', sourceFilename: path, createImportExpressions: true, plugins})
  } catch (error) {
    throw new Error(`Cannot scan ${path}: ${error.message}`, {cause: error})
  }
  const sourceURL = pathToFileURL(join(root, path))
  const deps = new Set()
  function add(value, base) {
    const url = typeof value === 'string' && /^\.{1,2}\//.test(value) ? URL.parse(value, base) : absoluteFileURL(value)
    if (url?.protocol === 'file:' && !url.hostname) deps.add(relative(root, fileURLToPath(url)))
  }
  traverse(syntax, {
    'ImportDeclaration|ExportNamedDeclaration|ExportAllDeclaration'({node}) {
      if (node.importKind !== 'type' && node.exportKind !== 'type') add(node.source?.value, sourceURL)
    },
    ImportExpression(expr) {
      add(pathValue(expr.get('source'), sourceURL), sourceURL)
    },
    CallExpression(expr) {
      const base = requireBase(expr.get('callee'), sourceURL)
      if (base) add(pathValue(expr.get('arguments')[0], sourceURL), base)
    },
    NewExpression(expr) {
      if (isGlobal(expr.get('callee'), 'URL')) add(pathValue(expr, sourceURL), sourceURL)
    },
  })
  return [...deps]
}

/** The guards among `sources` (path → text): the roots, then every file loading a guard, transitively. */
export function guards(sources, root = checkout) {
  const found = new Set(GUARD_ROOTS)
  const imports = Object.entries(sources).map(([path, text]) => [path, dependencies(path, text, root)])
  for (let grew = true; grew;) {
    grew = false
    for (const [path, deps] of imports) {
      if (found.has(path) || !deps.some((dep) => found.has(dep))) continue
      found.add(path)
      grew = true
    }
  }
  return [...found]
}

/** What is wrong with the list: a pinned file or guard missing from it, or a listed file gone or neither. */
export function carefulGaps({list, pinnedFiles, guardFiles, exists}) {
  const want = new Set([...pinnedFiles, ...guardFiles])
  const out = []
  for (const p of [...want].sort()) if (!list.includes(p)) out.push(`${p}: ${pinnedFiles.includes(p) ? 'pinned' : 'a guard'}, but not on the careful-review list in ${DOC}`)
  for (const p of list) {
    if (!exists(p)) out.push(`${p}: on the careful-review list, but gone`)
    else if (!want.has(p)) out.push(`${p}: on the careful-review list, but neither pinned nor a guard`)
  }
  return out
}

/** The list, the pinned files and the guards, as the repo holds them. */
export function repoCareful(root = checkout) {
  const read = (p) => readFileSync(join(root, p), 'utf8')
  // Include new files before staging while leaving ignored dependencies and build output out of the scan.
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {cwd: root, encoding: 'utf8'})
    .split('\0').filter((p) => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(p) && lstatSync(join(root, p), {throwIfNoEntry: false})?.isFile())
  return {
    list: listed(read(DOC)),
    pinnedFiles: pinned(JSON.parse(read(PINS))),
    guardFiles: guards(Object.fromEntries(files.map((p) => [p, read(p)])), root),
    exists: (p) => existsSync(join(root, p)),
  }
}
