import {createFileRoute} from '@tanstack/react-router'
import {barkifactProxy} from '../../../server/barkifacts'

export const Route = createFileRoute('/api/barkifacts/')({
  server: {
    handlers: {
      GET: ({request}) => barkifactProxy(request),
      POST: ({request}) => barkifactProxy(request),
    },
  },
})
