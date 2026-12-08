import {createFileRoute} from '@tanstack/react-router'
import {barkifactProxy} from '../../../server/barkifacts'

export const Route = createFileRoute('/api/barkifacts/$')({
  server: {
    handlers: {
      GET: ({request, params}) => barkifactProxy(request, params._splat),
      PUT: ({request, params}) => barkifactProxy(request, params._splat),
      DELETE: ({request, params}) => barkifactProxy(request, params._splat),
    },
  },
})
