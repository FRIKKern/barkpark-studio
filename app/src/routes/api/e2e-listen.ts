import {createFileRoute} from '@tanstack/react-router'
import {e2eReadBlip} from '../../server/barkpark'
import {setWriteFault, type WriteFault} from '../../server/write-faults'
import {fakeWrites, setMembersFake} from '../../server/members-fake'
import {setAccessStub, stubCalls, type StubCommand} from '../../server/access-stub'
import {e2eListen, hubStats} from '../../server/listen'
import {presencePipes} from '../../server/presence-pipe'
import {openStreams} from '../../server/stream-registry'
import {uploadRelays} from '../../server/upload-relays'
import {setUploadHold} from '../../server/upload-hold'
import {currentEditor, signInRequired} from '../../server/auth'

// POST /api/e2e-listen {action: 'deaf' | 'cut' | 'flip' | 'read-blip' | 'write-fault' | 'access', ms?}: the e2e
// rig's levers on the listen hub, presence, reads and the access-request stand-in (server/access-stub.ts).
// Off unless the server runs with STUDIO_E2E_HOOKS=1. GET: what is open now (the tab-stream soak);
// GET ?access=1: the calls the stand-in answered. GET's `uploads`: uploads handled now and finished
// (server/upload-relays.ts).
// {action: 'members-fake', role, ms}: the Members screen on a fake roster (server/members-fake.ts;
// role null turns it off); answers how many writes reached it.
// {action: 'upload-hold', name, ms}: the next upload of the file `name` waits up to `ms` on its way
// to Barkpark after its first chunk (server/upload-hold.ts; ms 0 disarms it). Only for a signed-in
// editor where sign-in is on (as a write through bpFetch): 401 otherwise.
export const Route = createFileRoute('/api/e2e-listen')({
  server: {
    handlers: {
      GET: ({request}) =>
        process.env.STUDIO_E2E_HOOKS !== '1'
          ? new Response('not found', {status: 404})
          : new URL(request.url).searchParams.has('access')
            ? Response.json({calls: stubCalls()})
            : Response.json({streams: openStreams.size, presencePipes: presencePipes(), uploads: uploadRelays(), ...hubStats()}),
      POST: async ({request}) => {
        if (process.env.STUDIO_E2E_HOOKS !== '1') return new Response('not found', {status: 404})
        const body = (await request.json()) as {action: 'deaf' | 'cut' | 'flip' | 'read-blip' | 'write-fault' | 'access' | 'members-fake' | 'upload-hold'; ms?: number; id?: string; name?: string; kind?: WriteFault['kind'] | 'none'; count?: number; role?: string | null} & Partial<StubCommand>
        const {action, ms, id, kind, count, role} = body
        if (action === 'members-fake') {
          const writes = fakeWrites()
          if (role !== undefined) setMembersFake(role, ms)
          return Response.json({ok: true, writes})
        }
        if (action === 'upload-hold') {
          if (signInRequired() && !currentEditor()) return Response.json({error: {code: 'session_lost', message: 'Sign in to arm an upload hold'}}, {status: 401})
          if (typeof body.name !== 'string' || !body.name) return Response.json({error: 'upload-hold needs a file name'}, {status: 400})
          if (ms !== undefined && (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0))
            return Response.json({error: 'upload-hold needs a duration in ms (0 disarms)'}, {status: 400})
          setUploadHold(body.name, ms ?? 0)
          return Response.json({ok: true})
        }
        if (action === 'access') setAccessStub(body as StubCommand)
        else if (action === 'read-blip') e2eReadBlip(ms ?? 0)
        else if (action === 'write-fault') {
          // A fault with no id would be set for the document "undefined" and never fire.
          if (typeof id !== 'string' || !id) return Response.json({error: 'write-fault needs an id'}, {status: 400})
          if (kind === '500' && (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0))
            return Response.json({error: 'write-fault 500 needs a positive duration in ms'}, {status: 400})
          setWriteFault(id, kind && kind !== 'none' ? {kind, ms, count} : null)
        } else if (action === 'deaf' || action === 'cut' || action === 'flip') e2eListen(action, ms)
        // A misspelled action must not fall through to e2eListen, which cuts every stream on anything else.
        else return Response.json({error: `unknown action ${JSON.stringify(action)}`}, {status: 400})
        return Response.json({ok: true})
      },
    },
  },
})
