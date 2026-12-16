import path from 'node:path'
import {createServer, normalizePath, type ViteDevServer} from 'vite'
import {afterAll, describe, expect, test} from 'vitest'
import {selectStudio, studioConfigFile} from '../src/lib/studio-select'
import type {DeskNode} from '../src/lib/desk'
import type {StudioConfig} from '../src/lib/plugins'

// task-ce9678a57c464e2f: STUDIO_CONFIG picks a customer's studio config at build time. The app's
// own modules are loaded through Vite with the plugin, as the build loads them.

const src = path.resolve(import.meta.dirname, '../src')
const servers: ViteDevServer[] = []
afterAll(() => Promise.all(servers.map((s) => s.close())))

async function load(name: string | undefined) {
  const server = await createServer({configFile: false, root: path.dirname(src), logLevel: 'silent', appType: 'custom', server: {middlewareMode: true, hmr: false, ws: false}, plugins: [selectStudio(name, src)]})
  servers.push(server)
  const {rulesFor} = (await server.ssrLoadModule('/src/lib/use-custom-rules.ts')) as {rulesFor: (type: string) => {path?: string; validate: (v: unknown, ctx: unknown) => unknown}[]}
  const {studioDesk} = (await server.ssrLoadModule('/src/lib/structure-config.ts')) as {studioDesk: () => DeskNode | null}
  const {default: studio} = (await server.ssrLoadModule('/src/studio.config.tsx')) as {default: StudioConfig}
  return {rulesFor, studioDesk, studio}
}

const titles = (node: DeskNode | null): string[] => (node?.items ?? []).flatMap((i) => [i.title ?? '', ...titles(i)])

describe('STUDIO_CONFIG', () => {
  test('a customer config: its own rule for arrangement, none of the demo desk', async () => {
    const {rulesFor, studioDesk, studio} = await load('example')
    const rules = rulesFor('arrangement')
    expect(rules).toHaveLength(1)
    expect(rules[0]!.path).toBe('title')
    expect(rules[0]!.validate('', {})).toBe('An arrangement needs a title')
    expect(rulesFor('post')).toEqual([])
    const desk = titles(studioDesk())
    expect(desk).not.toContain('Posts by author')
    expect(desk).not.toContain('Editorial')
    expect(studio.title).toBe('Example Studio')
    expect(studio.templates?.map((t) => t.id)).toEqual(['arrangement-today'])
    expect(studio.form?.inputs).toBeUndefined()
    expect(studio.document?.actions).toBeUndefined()
  })

  test('unset: the shipped demo config, unchanged', async () => {
    const {rulesFor, studioDesk, studio} = await load(undefined)
    expect(rulesFor('arrangement')).toEqual([])
    expect(rulesFor('post').length).toBe(3)
    expect(titles(studioDesk())).toEqual(expect.arrayContaining(['Posts by author', 'Editorial']))
    expect(studio.templates?.map((t) => t.id)).toEqual(['post-by-alan', 'post-by-author'])
    expect(Object.keys(studio.form?.inputs ?? {})).toEqual(['post.excerpt', 'post.links.title'])
    expect(studio.document?.actions).toBeTypeOf('function')
  })

  test('a name with no config stops the build, never the demo config in its place', () => {
    expect(() => studioConfigFile('nobody', src)).toThrow(/STUDIO_CONFIG="nobody": there is no src\/studios\/nobody\.tsx/)
    expect(() => selectStudio('nobody', src)).toThrow(/there is no/)
    expect(() => studioConfigFile('../studio.config', src)).toThrow(/is not a studio name/)
    expect(studioConfigFile(undefined, src)).toBeNull()
    expect(normalizePath(studioConfigFile('example', src)!)).toBe(normalizePath(path.join(src, 'studios', 'example.tsx')))
  })

  test('set but empty or blank (STUDIO_CONFIG= in a deploy env) stops the build too', () => {
    for (const blank of ['', '   ']) {
      expect(() => studioConfigFile(blank, src)).toThrow(/STUDIO_CONFIG is set but empty/)
      expect(() => selectStudio(blank, src)).toThrow(/set but empty/)
    }
  })

  test('an alias, a query or a fragment on an import of the demo config gets the customer config, suffix kept', async () => {
    const demo = path.join(src, 'studio.config.tsx')
    // Compared forward-slashed, as Vite's ids are on every OS.
    const customer = normalizePath(path.join(src, 'studios', 'example.tsx'))
    const server = await createServer({configFile: false, root: path.dirname(src), logLevel: 'silent', appType: 'custom', server: {middlewareMode: true, hmr: false, ws: false}, resolve: {alias: {'@studio-cfg': demo}}, plugins: [selectStudio('example', src)]})
    servers.push(server)
    const importer = path.join(src, 'lib', 'structure-config.ts')
    const resolve = async (id: string) => {
      const out = (await server.environments.ssr.pluginContainer.resolveId(id, importer))?.id
      return out && normalizePath(out)
    }
    expect(await resolve('@studio-cfg')).toBe(customer)
    expect(await resolve('../studio.config')).toBe(customer)
    expect(await resolve('../studio.config.tsx?raw')).toBe(`${customer}?raw`)
    expect(await resolve('/src/studio.config.tsx?url')).toBe(`${customer}?url`)
    expect(await resolve('../studio.config.tsx#demo')).toBe(`${customer}#demo`)
    expect(await resolve('../studio.config.tsx?raw#demo')).toBe(`${customer}?raw#demo`)
    // Anything else resolves as it would without the plugin.
    expect(await resolve('./desk')).toBe(normalizePath(path.join(src, 'lib', 'desk.ts')))
  })
})
