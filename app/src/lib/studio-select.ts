import {existsSync} from 'node:fs'
import path from 'node:path'
import type {Plugin} from 'vite'

// task-ce9678a57c464e2f: one build per customer, each with its own studio config (rules,
// templates, actions, inputs, structure items) and no fork of src/studio.config.tsx.
// STUDIO_CONFIG=<name> builds src/studios/<name>.tsx in its place: every import of
// '../studio.config' gets that module, so none of the demo config's items reach the
// customer's desk. Unset, the demo config is built as it is. A name with no such file stops
// the build: a customer never gets the demo config by a typo (docs/DEPLOY.md).

const NAME = /^[a-z0-9][a-z0-9_-]*$/

/** The customer config file STUDIO_CONFIG names, or null for the demo config. Throws on a bad or missing name. */
export function studioConfigFile(name: string | undefined, src: string): string | null {
  const n = name?.trim()
  if (!n) return null
  if (!NAME.test(n)) throw new Error(`STUDIO_CONFIG="${n}" is not a studio name: lowercase letters, digits, - and _ (src/studios/<name>.tsx)`)
  const file = path.join(src, 'studios', `${n}.tsx`)
  if (!existsSync(file)) throw new Error(`STUDIO_CONFIG="${n}": there is no ${path.relative(path.dirname(src), file)}. The demo config is not used in its place`)
  return file
}

/** Vite plugin: imports of src/studio.config.tsx resolve to the selected customer config. */
export function selectStudio(name: string | undefined, src: string): Plugin {
  const demo = path.join(src, 'studio.config.tsx')
  const file = studioConfigFile(name, src)
  return {
    name: 'select-studio-config',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!file || !/(^|\/)studio\.config(\.tsx)?$/.test(source)) return null
      const resolved = await this.resolve(source, importer, {...options, skipSelf: true})
      return resolved && resolved.id.split('?')[0] === demo ? file : resolved
    },
  }
}
