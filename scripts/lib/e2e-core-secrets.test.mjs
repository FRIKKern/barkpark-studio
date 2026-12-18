// e2e.yml's shard boots its own Barkpark Core with fresh secrets per run. Every one of them is
// masked before anything could print it: each generated value is read into a variable, masked
// (::add-mask::), and only then written to core.env. A value generated inline in core.env's
// lines would reach the log unmasked the first time a later step echoed it.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import test from 'node:test'
import {fileURLToPath} from 'node:url'

const yaml = createRequire(new URL('../../app/package.json', import.meta.url))('js-yaml')

const root = fileURLToPath(new URL('../..', import.meta.url))
const workflow = yaml.load(readFileSync(join(root, '.github/workflows/e2e.yml'), 'utf8'), {schema: yaml.CORE_SCHEMA})
const boot = Object.values(workflow.jobs)
  .flatMap((j) => j.steps ?? [])
  .find((s) => /Boot this shard's Barkpark Core/.test(s.name ?? ''))
const KEYS = ['SECRET_KEY_BASE', 'BARKPARK_CLOAK_KEY', 'BARKPARK_KEK', 'PREVIEW_JWT_SECRET', 'BARKPARK_RELEASE_CAPTURE_HMAC_SECRET', 'BARKPARK_SEED_ADMIN_TOKEN']

test('the boot step masks every generated runtime key before core.env is written', () => {
  assert.ok(boot, "e2e.yml has no 'Boot this shard's Barkpark Core' step")
  const lines = String(boot.run).split('\n').map((l) => l.trim())
  const written = lines.findIndex((l) => l === '{')
  assert.ok(written > 0, 'core.env is written in one { … } > core.env block')
  for (const key of KEYS) {
    const line = lines.find((l) => l.startsWith(`echo "${key}=`))
    assert.ok(line, `${key} is written to core.env`)
    const v = line.match(new RegExp(`^echo "${key}=\\$([a-z_]+)"$`))?.[1]
    assert.ok(v, `${key} is written from a variable, never generated inline: ${line}`)
    const made = lines.findIndex((l) => l.startsWith(`${v}=`) && /openssl rand/.test(l))
    const masked = lines.indexOf(`echo "::add-mask::$${v}"`)
    assert.ok(made >= 0 && made < written, `${key}: $${v} is generated before core.env`)
    assert.ok(masked > made && masked < written, `${key}: $${v} is masked right after it is generated, before core.env`)
  }
  // No other secret is generated inline anywhere in the step.
  assert.deepEqual(lines.filter((l) => l.startsWith('echo ') && /\$\(openssl/.test(l)), [])
})
