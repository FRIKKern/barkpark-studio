import {createFileRoute} from '@tanstack/react-router'
import {assetUsage} from '../../../../server/asset-usage'

// GET /api/media/<asset id>/usage → the documents whose image or file fields use this
// asset: [{_id, _type, title}] (server/asset-usage.ts). A failed lookup answers Barkpark's
// status with {error}, never a list.
export const Route = createFileRoute('/api/media/$id/usage')({
  server: {
    handlers: {
      GET: async ({params}) => {
        const uses = await assetUsage(params.id)
        return Array.isArray(uses) ? Response.json(uses) : Response.json({error: uses.error}, {status: uses.status})
      },
    },
  },
})
