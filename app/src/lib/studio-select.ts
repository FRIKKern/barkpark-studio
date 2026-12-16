import {existsSync} from 'node:fs'
import path from 'node:path'
import {normalizePath, type Plugin} from 'vite'

// task-ce9678a57c464e2f: one build per customer, each with its own studio config (rules,
// templates, actions, inputs, structure items) and no fork of src/studio.config.tsx.
// STUDIO_CONFIG=<name> builds src/studios/<name>.tsx in its place: every import of
// '../studio.config' gets that module, so none of the demo config's items reach the
// customer's desk. Unset, the demo config is built as it is. A name with no such file stops
// the build: a customer never gets the demo config by a typo (docs/DEPLOY.md).

const NAME = /^[a-z0-9][a-z0-9_-]*$/

/** The customer config file STUDIO_CONFIG names, or null (unset) for the demo config. Throws on a bad, empty or missing name. */
export function studioConfigFile(name: string | undefined, src: string): string | null {
  if (name === undefined) return null
  const n = name.trim()
  // Set but empty (`STUDIO_CONFIG=` in a deploy's env) is a mistake, not a choice of the demo.
  if (!n) throw new Error('STUDIO_CONFIG is set but empty: name a src/studios/<name>.tsx, or unset it for the demo config')
  if (!NAME.test(n)) throw new Error(`STUDIO_CONFIG="${n}" is not a studio name: lowercase letters, digits, - and _ (src/studios/<name>.tsx)`)
  const file = path.join(src, 'studios', `${n}.tsx`)
  if (!existsSync(file)) throw new Error(`STUDIO_CONFIG="${n}": there is no ${path.relative(path.dirname(src), file)}. The demo config is not used in its place`)
  return file
}

/** Vite plugin: imports of src/studio.config.tsx resolve to the selected customer config. */
export function selectStudio(name: string | undefined, src: string): Plugin {
  // Vite's ids are forward-slashed on every OS.
  const demo = normalizePath(path.join(src, 'studio.config.tsx'))
  const chosen = studioConfigFile(name, src)
  const file = chosen && normalizePath(chosen)
  return {
    name: 'select-studio-config',
    enforce: 'pre',
    // Every import is resolved first, so an alias, a `?raw` / `?url` import or a `#fragment` of
    // the demo config is caught too; its suffix goes with it.
    async resolveId(source, importer, options) {
      if (!file) return null
      const resolved = await this.resolve(source, importer, {...options, skipSelf: true})
      if (!resolved || resolved.external) return resolved
      const at = resolved.id.search(/[?#]/)
      const [id, suffix] = at < 0 ? [resolved.id, ''] : [resolved.id.slice(0, at), resolved.id.slice(at)]
      return normalizePath(id) === demo ? {...resolved, id: file + suffix} : resolved
    },
  }
}
