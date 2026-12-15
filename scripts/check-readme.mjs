// Offline, including on a fresh checkout before the app is installed.
import {spawnSync} from 'node:child_process'
import {readFileSync, realpathSync} from 'node:fs'
import {relative, resolve, sep} from 'node:path'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const readme = readFileSync(resolve(root, 'README.md'), 'utf8')
const images = new Set()
const fail = (message) => {
  console.error('README.md: ' + message)
  process.exitCode = 1
}

function run(command, args) {
  const result = spawnSync(command, args, {cwd: root, stdio: 'inherit'})
  if (result.error) throw result.error
  if (result.status !== 0) process.exitCode = 1
}

run(process.execPath, ['scripts/generate-hero.mjs', '--check'])

const forbidden = /\b(?:TBD|TODO|FIXME|Claude|GPT\d*|Gemini|Astra|Opus|Fable|Neon)\b|\/Users\//i
for (const [i, line] of readme.split('\n').entries()) {
  const match = forbidden.exec(line)
  if (match) fail(`line ${i + 1} contains ${match[0]}`)
}

function link(value) {
  if (/^(?:https?:\/\/|mailto:|#)/i.test(value)) return
  try {
    const path = decodeURIComponent(value.split(/[?#]/, 1)[0]).replace(/\\([()])/g, '$1')
    const name = relative(root, realpathSync(resolve(root, path)))
    if (!name || name === '..' || name.startsWith('..' + sep)) return fail(`outside repository: ${value}`)
    if (/\.svg$/i.test(name)) images.add(name)
  } catch {
    fail(`missing or invalid path: ${value}`)
  }
}

// Inline links and images (including titles and one level of parentheses),
// plus reference definitions. Ignore examples in fenced code blocks.
const prose = readme.replace(/^```[^\n]*\n[\s\S]*?^```\s*$/gm, '').replace(/<!--[\s\S]*?-->/g, '')
for (const m of prose.matchAll(/\]\(\s*(?:<([^>]+)>|((?:\\[()]|[^\s()]|\([^()]*\))+))/g)) link(m[1] ?? m[2])
for (const m of prose.matchAll(/^ {0,3}\[[^\]]+\]:\s*(?:<([^>]+)>|(\S+))/gm)) link(m[1] ?? m[2])

// Read each srcset candidate, including any high-resolution variants.
let picture
for (const [tag] of prose.matchAll(/<\/?(?:picture|source|img|a)\b[^>]*>/gi)) {
  const kind = tag.match(/^<([/\w]+)/)[1].toLowerCase()
  const attrs = {}
  for (const [, key, dq, sq, bare] of tag.matchAll(/\s([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    attrs[key.toLowerCase()] = (dq ?? sq ?? bare).trim()
  }
  if (kind === 'picture') {
    if (picture) fail('nested picture')
    picture = {}
  } else if (kind === '/picture') {
    if (!picture?.light || !picture.dark || picture.dark === picture.light || !picture.fallback) {
      fail('each picture needs distinct dark and light sources and a fallback image')
    }
    picture = undefined
  } else if (kind === 'img') {
    if (!attrs.alt || !attrs.src) fail('image needs alt text and src')
    if (picture) picture.fallback = attrs.src
  } else if (kind === 'source' && picture) {
    const mode = attrs.media?.match(/prefers-color-scheme\s*:\s*(dark|light)/i)?.[1]
    if (mode) picture[mode.toLowerCase()] = attrs.srcset
  }
  for (const key of ['href', 'src']) if (key in attrs) link(attrs[key])
  if (attrs.srcset) for (const candidate of attrs.srcset.split(',')) link(candidate.trim().split(/\s+/)[0])
}
if (picture) fail('unclosed picture')
for (const path of ['docs/images/hero.svg', 'docs/images/brand/hero-light.svg', 'docs/images/brand/hero-dark.svg']) {
  if (!images.has(path)) fail(`missing hero link: ${path}`)
}
run('python3', ['-I', 'scripts/lib/readme-svg.py', ...images])
if (!process.exitCode) console.log(`README ok (${images.size} local SVGs, generated hero current)`)
