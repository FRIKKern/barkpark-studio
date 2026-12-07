import {createFileRoute} from '@tanstack/react-router'
import {requestToken} from '../../server/barkpark'
import {head, subscribe} from '../../server/listen'
import {clientGone} from '../../server/client-gone'

// GET /api/listen?ids=post-01,author-ada&types=post[&since=<event id>][&resumed=1] → SSE
// of mutation frames for those docs (drafts included) and every doc of those types.
// resumed=1 marks a server-rendered page's first stream: it skips the quiet-upstream refresh.
export const Route = createFileRoute('/api/listen')({
  server: {
    handlers: {
      GET: ({request}) => {
        const q = new URL(request.url).searchParams
        const ids = (q.get('ids') ?? '').split(',').filter(Boolean)
        const types = (q.get('types') ?? '').split(',').filter(Boolean)
        if (ids.length + types.length === 0) return new Response('ids or types required', {status: 400})
        // EventSource sends Last-Event-ID on its own reconnects (newest); ?since= is
        // the last id a page saw before it opened this subscription.
        const token = requestToken()
        const since = Number(request.headers.get('last-event-id') ?? q.get('since') ?? NaN)
        const enc = new TextEncoder()
        let cleanup = () => {}
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const send = (s: string) => controller.enqueue(enc.encode(s))
            // The welcome carries the stream position, so a page that has seen no frame
            // yet still knows where to resume from.
            send(`id: ${Number.isFinite(since) ? since : head(token)}\nevent: welcome\ndata: {}\n\n`)
            // resumed=1: the first stream of a server-rendered page (not a reconnect, which sends Last-Event-ID).
            const resumed = q.get('resumed') === '1' && !request.headers.get('last-event-id')
            const unsubscribe = subscribe(token, ids, types, send, Number.isFinite(since) ? since : undefined, resumed)
            // A named event, not a comment: EventSource hands comments to no one, and the
            // page needs to hear the stream is alive (lib/live.ts reopens a quiet one).
            const ping = setInterval(() => send('event: ping\ndata: {}\n\n'), 15_000)
            cleanup = () => {
              clearInterval(ping)
              unsubscribe()
            }
            clientGone(request).addEventListener('abort', () => {
              cleanup()
              try {
                controller.close()
              } catch {}
            })
          },
          cancel: () => cleanup(),
        })
        return new Response(stream, {
          headers: {'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive'},
        })
      },
    },
  },
})
