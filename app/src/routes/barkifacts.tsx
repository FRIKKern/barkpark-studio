import {createFileRoute, notFound} from '@tanstack/react-router'
import {BarkifactsGate, BarkifactsPane} from '../components/BarkifactsPane'
import {Navbar} from '../components/Navbar'
import {barkifactsAvailability} from '../lib/barkifacts-api'
import {localeQuery, translate} from '../lib/i18n'
import {requireEditor} from '../lib/structure-route'
import {studioName} from '../lib/studio-name'

export const Route = createFileRoute('/barkifacts')({
  beforeLoad: async ({context, location}) => {
    await requireEditor(context.queryClient, location.href)
    if (!await context.queryClient.fetchQuery(barkifactsAvailability(context.scope.current))) throw notFound()
  },
  head: ({match}) => ({meta: [{title: `${translate(match.context.queryClient.getQueryData(localeQuery.queryKey)?.locale ?? 'en', 'Barkifacts')} · ${studioName}`}]}),
  component: () => (
    <>
      <Navbar />
      <BarkifactsGate><BarkifactsPane /></BarkifactsGate>
    </>
  ),
})
