import assert from 'node:assert/strict'
import {spawn, type ChildProcess} from 'node:child_process'
import {once} from 'node:events'
import {createServer as createHttpServer} from 'node:http'
import {test} from 'node:test'
import {fileURLToPath} from 'node:url'
import {stripVTControlCharacters} from 'node:util'
import {fromCrossJSON, toJSON} from 'seroval'

const IO_TIMEOUT_MS = 60_000

function viteOrigin(child: ChildProcess) {
  return new Promise<string>((resolve, reject) => {
    let log = ''
    const timer = setTimeout(() => reject(new Error(`Vite did not start:\n${log}`)), IO_TIMEOUT_MS)
    const read = (chunk: Buffer) => {
      log += chunk.toString()
      const origin = /Local:\s+(http:\/\/127\.0\.0\.1:\d+)\//.exec(stripVTControlCharacters(log))?.[1]
      if (origin) {
        clearTimeout(timer)
        resolve(origin)
      }
    }
    child.stdout?.on('data', read)
    child.stderr?.on('data', read)
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('exit', (code, signal) => {
      clearTimeout(timer)
      reject(new Error(`Vite exited (${code ?? signal}):\n${log}`))
    })
  })
}

test('Vite dev refuses a save named by the write-fault hook', async () => {
  const received: unknown[] = []
  const backend = createHttpServer(async (request, response) => {
    if (request.method !== 'POST' || request.url !== '/w/test/p/default/v1/data/mutate/e2e-write-fault') {
      response.writeHead(404).end()
      return
    }
    request.setEncoding('utf8')
    let body = ''
    for await (const chunk of request) body += chunk
    received.push(JSON.parse(body))
    response.writeHead(200, {'content-type': 'application/json'}).end('{"saved":true}')
  })
  let vite: ChildProcess | undefined
  let viteClosed: Promise<unknown> | undefined
  try {
    backend.listen(0, '127.0.0.1')
    await once(backend, 'listening')
    const backendAddress = backend.address()
    assert(backendAddress && typeof backendAddress === 'object')
    const root = new URL('../../', import.meta.url)
    const cli = fileURLToPath(new URL('node_modules/vite/bin/vite.js', root))
    vite = spawn(process.execPath, [cli, 'dev', '--host', '127.0.0.1', '--port', '0', '--strictPort'], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        PATH: process.env.PATH,
        FORCE_COLOR: '0',
        BARKPARK_URL: `http://127.0.0.1:${backendAddress.port}`,
        BARKPARK_TOKEN: 'local-test-token',
        BARKPARK_WORKSPACE: 'test',
        BARKPARK_PROJECT: 'default',
        BARKPARK_DATASET: 'e2e-write-fault',
        STUDIO_DEV_LOGIN: '0',
        STUDIO_SIGN_IN: 'shared',
        STUDIO_E2E_HOOKS: '1',
      },
    })
    viteClosed = new Promise((resolve) => vite!.once('close', resolve))
    const origin = await viteOrigin(vite)
    const request = (path: string, init?: RequestInit) => fetch(origin + path, {...init, signal: AbortSignal.timeout(IO_TIMEOUT_MS)})

    const id = 'field-types-01'
    const draft = `drafts.${id}`
    const patch = (id: string) => ({mutations: [{patch: {id, type: 'fieldTypes', set: {cards: [{_key: 'probe', _type: 'legacyCard'}]}}}]})
    const arm = (kind: '500' | 'none', ms?: number) => request('/api/e2e-listen', {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({action: 'write-fault', id: draft, kind, ms}),
    })
    const fault = async (kind: '500' | 'none') => {
      const response = await arm(kind, 2 * IO_TIMEOUT_MS)
      assert.equal(response.status, 200)
      assert.deepEqual(await response.json(), {ok: true})
    }

    await fault('500')
    // Discover the real save RPC from Vite's client transform, and use Start's wire protocol.
    const module = await request('/src/lib/edits.ts')
    assert.equal(module.status, 200)
    const functionId = /export const mutate\s*=[\s\S]*?\.handler\(createClientRpc\("([^"]+)"\)\)/.exec(await module.text())?.[1]
    assert(functionId, 'Vite did not emit a client RPC for mutate')
    const save = async (id: string) => {
      const response = await request(`/_serverFn/${functionId}`, {
        method: 'POST',
        headers: {'content-type': 'application/json', 'x-tsr-serverFn': 'true', origin},
        body: JSON.stringify(toJSON({data: patch(id)})),
      })
      const body = await response.text()
      assert.equal(response.headers.get('content-type'), 'application/json', body)
      return body
    }
    const beacon = (id: string) => request('/api/mutate', {
      method: 'POST',
      headers: {'content-type': 'application/json', origin},
      body: JSON.stringify(patch(id)),
    })
    const exact = await save(draft)
    assert.match(exact, /mutate 500: .*internal_error/)
    // The form uses the bare ID on Barkpark's draft-first mutation endpoint, even for a draft.
    const refused = await save(id)
    const unloaded = await beacon(draft)
    assert.deepEqual(received, [], 'the armed draft reached Barkpark through the form save or unload beacon')
    assert.match(refused, /mutate 500: .*internal_error/)
    assert.equal(unloaded.status, 500)
    assert.equal((await unloaded.json()).error.code, 'internal_error')

    const other = 'field-types-02'
    const result = (body: string) => (fromCrossJSON(JSON.parse(body), {}) as {result: unknown}).result
    assert.deepEqual(result(await save(other)), {saved: true})
    await fault('none')
    assert.deepEqual(result(await save(id)), {saved: true})
    const acceptedBeacon = await beacon(draft)
    assert.equal(acceptedBeacon.status, 200)
    assert.deepEqual(await acceptedBeacon.json(), {saved: true})
    assert.deepEqual(received, [patch(other), patch(id), patch(draft)])

    const noDuration = await arm('500')
    assert.equal(noDuration.status, 400)
    assert.match((await noDuration.json()).error, /positive duration in ms/)
  } finally {
    vite?.kill('SIGTERM')
    const forceStop = setTimeout(() => vite?.kill('SIGKILL'), 3_000)
    const stopped = new Promise<void>((resolve) => backend.close(() => resolve()))
    backend.closeAllConnections()
    await Promise.all([viteClosed, stopped])
    clearTimeout(forceStop)
  }
})

test('separately evaluated server modules share the armed fault and its count', async (t) => {
  const previous = process.env.STUDIO_E2E_HOOKS
  process.env.STUDIO_E2E_HOOKS = '1'
  t.after(() => {
    if (previous === undefined) delete process.env.STUDIO_E2E_HOOKS
    else process.env.STUDIO_E2E_HOOKS = previous
  })
  const route = await import('../server/write-faults.ts')
  const save = await import(new URL('../server/write-faults.ts?save', import.meta.url).href) as typeof route
  assert.notEqual(route.setWriteFault, save.setWriteFault)
  route.setWriteFault('shared-count', {kind: '412', count: 1})
  assert.equal(save.writeFaultFor(['shared-count'])?.kind, '412')
  save.setWriteFault('drafts.shared-count', {kind: '413'})
  assert.equal(route.writeFaultFor(['shared-count'], {draftFirst: true})?.kind, '413')
  assert.equal(save.writeFaultFor(['drafts.shared-count']), null)
})
