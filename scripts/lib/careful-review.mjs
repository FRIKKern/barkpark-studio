// The careful-review list in docs/decisions/0010: every file a keyed job runs, and every module that guards
// them. A change to a listed file gets a careful review before it merges. scripts/lib/careful-review.test.mjs
// holds the list to the repo both ways: a pinned file or guard missing from it is red, and so is a listed
// file that is gone, or neither pinned nor a guard.
import {execFileSync} from 'node:child_process'
import {existsSync, lstatSync, readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {dirname, extname, isAbsolute, join, relative, resolve} from 'node:path'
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

const isGlobal = (expr, name) => expr?.isIdentifier({name}) && !expr.scope.getBinding(name)
const strings = (values) => values.every((value) => typeof value === 'string')
const posix = (path) => path.replaceAll('\\', '/')

function unwrap(expr) {
  while (expr?.isTSAsExpression() || expr?.isTSSatisfiesExpression() || expr?.isTSNonNullExpression() || expr?.isParenthesizedExpression()) {
    expr = expr.get('expression')
  }
  return expr
}

function initializer(binding) {
  if (!binding?.constant || !binding.path.isVariableDeclarator()) return
  const init = unwrap(binding.path.get('init'))
  if (init.node) return init
}

function identifierInitializer(expr) {
  if (!expr.isIdentifier()) return
  const binding = expr.scope.getBinding(expr.node.name)
  const init = initializer(binding)
  if (init && binding.path.get('id').isIdentifier()) return init
}

function followAliases(expr) {
  const seen = new Set()
  expr = unwrap(expr)
  for (let init; (init = identifierInitializer(expr)); expr = init) {
    if (seen.has(init.node)) return
    seen.add(init.node)
  }
  return expr
}

function propertyName(property, computed) {
  if (property.isStringLiteral()) return property.node.value
  if (!computed && property.isIdentifier()) return property.node.name
}

function memberName(expr) {
  if (expr.isMemberExpression()) return propertyName(expr.get('property'), expr.node.computed)
}

function requiredModule(expr) {
  if (!expr?.isCallExpression() || !isGlobal(unwrap(expr.get('callee')), 'require')) return
  const [id] = expr.get('arguments')
  if (id?.isStringLiteral()) return id.node.value
}

function nodeFunction(expr, module, name) {
  const ids = [module, `node:${module}`]
  if (ids.some((id) => expr.referencesImport(id, name))) return true
  if (memberName(expr) === name) {
    const object = followAliases(expr.get('object'))
    return object && (ids.includes(requiredModule(object)) ||
      ids.some((id) => object.referencesImport(id, 'default') || object.referencesImport(id, '*')))
  }
  if (!expr.isIdentifier()) return false
  const binding = expr.scope.getBinding(expr.node.name)
  if (!ids.includes(requiredModule(initializer(binding)))) return false
  const pattern = binding.path.get('id')
  return pattern.isObjectPattern() && pattern.get('properties').some((prop) =>
    prop.isObjectProperty() && propertyName(prop.get('key'), prop.node.computed) === name &&
    prop.get('value').isIdentifier({name: expr.node.name}))
}

function localFileURL(value, base) {
  if (value instanceof URL) return value
  if (typeof value !== 'string') return
  const path = posix(value)
  if (isAbsolute(path)) return pathToFileURL(path)
  if (path.startsWith('file:') || (base && /^\.{1,2}(?:\/|$)/.test(path))) return URL.parse(path, base)
}

function filePath(value) {
  if (!(value instanceof URL) && typeof value !== 'string') return
  try {
    return fileURLToPath(value)
  } catch {
    return undefined
  }
}

function isImportMeta(expr) {
  return expr.isMetaProperty() && expr.node.meta.name === 'import' && expr.node.property.name === 'meta'
}

const pathFunctions = {join, resolve, dirname}

/** Resolve the path expressions we can read statically, without running any source code. */
function pathValue(expr, sourceURL, root, seen = new Set()) {
  expr = unwrap(expr)
  if (!expr?.node) return
  if (expr.isStringLiteral()) return expr.node.value
  if (isGlobal(expr, '__filename')) return fileURLToPath(sourceURL)
  if (isGlobal(expr, '__dirname')) return dirname(fileURLToPath(sourceURL))

  const read = (part) => pathValue(part, sourceURL, root, seen)
  const init = identifierInitializer(expr)
  if (init && !seen.has(init.node)) {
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
  if (expr.isMemberExpression()) {
    const object = unwrap(expr.get('object'))
    const property = memberName(expr)
    if (isImportMeta(object)) {
      if (property === 'url') return sourceURL.href
      if (property === 'filename') return fileURLToPath(sourceURL)
      if (property === 'dirname') return dirname(fileURLToPath(sourceURL))
    }
    if (property === 'href') {
      const url = read(object)
      if (url instanceof URL) return url.href
    }
  }
  if (expr.isNewExpression() && isGlobal(unwrap(expr.get('callee')), 'URL')) {
    const [path, base] = expr.get('arguments')
    const value = read(path)
    const from = read(base)
    if (typeof value === 'string' && (from === undefined || typeof from === 'string' || from instanceof URL)) {
      return URL.parse(value, from)
    }
  }
  if (!expr.isCallExpression()) return
  const callee = followAliases(expr.get('callee'))
  if (!callee) return
  const args = expr.get('arguments')
  if (memberName(callee) === 'resolve' && isImportMeta(unwrap(callee.get('object')))) {
    return localFileURL(read(args[0]), sourceURL)?.href
  }
  if (nodeFunction(callee, 'url', 'fileURLToPath')) return filePath(read(args[0]))
  if (nodeFunction(callee, 'url', 'pathToFileURL')) {
    const path = read(args[0])
    if (typeof path === 'string') return pathToFileURL(isAbsolute(path) ? path : join(root, path))
  }
  for (const [name, fn] of Object.entries(pathFunctions)) {
    if (!nodeFunction(callee, 'path', name)) continue
    const parts = args.map(read)
    if (!strings(parts) || (name === 'dirname' && !parts.length)) return
    // Use the checkout root for relative paths, including when the check runs from app/.
    if (name === 'resolve') parts.unshift(root)
    return fn(...parts)
  }
}

function requireBase(callee, sourceURL, root) {
  const factory = followAliases(callee)
  if (isGlobal(factory, 'require')) return sourceURL
  if (!factory?.isCallExpression()) return
  const create = followAliases(factory.get('callee'))
  if (create && nodeFunction(create, 'module', 'createRequire')) {
    return localFileURL(pathValue(factory.get('arguments')[0], sourceURL, root))
  }
}

function dependencies(path, text, root) {
  const plugins = []
  if (/\.[cm]?tsx?$/.test(path)) plugins.push(['typescript', {dts: /\.d\.[cm]?ts$/.test(path)}])
  if (/\.[jt]sx$/.test(path)) plugins.push('jsx')
  let syntax
  try {
    syntax = parse(text, {sourceType: 'unambiguous', sourceFilename: path, createImportExpressions: true, createParenthesizedExpressions: true, plugins})
  } catch (error) {
    throw new Error(`Cannot scan ${path}: ${error.message}`, {cause: error})
  }
  const sourceURL = pathToFileURL(join(root, path))
  const read = (expr) => pathValue(expr, sourceURL, root)
  const deps = new Set()
  function add(value, base) {
    const url = localFileURL(value, base)
    if (url?.protocol !== 'file:' || url.hostname) return
    const target = filePath(url)
    if (target !== undefined) deps.add(posix(relative(root, target)))
  }
  traverse(syntax, {
    'ImportDeclaration|ExportNamedDeclaration|ExportAllDeclaration'({node}) {
      if (node.importKind !== 'type' && node.exportKind !== 'type') add(node.source?.value, sourceURL)
    },
    TSImportEqualsDeclaration({node}) {
      if (node.importKind !== 'type' && node.moduleReference.type === 'TSExternalModuleReference') {
        add(node.moduleReference.expression.value, sourceURL)
      }
    },
    ImportExpression(expr) {
      add(read(expr.get('source')), sourceURL)
    },
    CallExpression(expr) {
      const base = requireBase(expr.get('callee'), sourceURL, root)
      if (base) add(read(expr.get('arguments')[0]), base)
    },
    NewExpression(expr) {
      if (isGlobal(unwrap(expr.get('callee')), 'URL')) add(read(expr), sourceURL)
    },
  })
  return [...deps]
}

const sourceExtensions = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']
const mappedExtensions = new Map([
  ['.js', ['.ts', '.tsx', '.mts', '.cts', '.jsx']],
  ['.jsx', ['.tsx']],
  ['.mjs', ['.mts']],
  ['.cjs', ['.cts']],
])

function resolveDependency(path, files) {
  if (files.has(path)) return path
  const ext = extname(path)
  const mapped = mappedExtensions.get(ext)
  const stem = mapped ? path.slice(0, -ext.length) : path
  const fileExt = (mapped ?? sourceExtensions).find((suffix) => files.has(stem + suffix))
  if (fileExt) return stem + fileExt
  const index = path ? path + '/index' : 'index'
  const indexExt = sourceExtensions.find((suffix) => files.has(index + suffix))
  if (indexExt) return index + indexExt
}

/** The guards among `sources` (path → text): the roots, then every file loading a guard, transitively. */
export function guards(sources, root = checkout) {
  const found = new Set(GUARD_ROOTS)
  const files = new Set([...Object.keys(sources), ...GUARD_ROOTS])
  const imports = Object.entries(sources).map(([path, text]) => [
    path, dependencies(path, text, root).map((dep) => resolveDependency(dep, files)),
  ])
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
