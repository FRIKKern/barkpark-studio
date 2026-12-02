import {createFileRoute, notFound} from '@tanstack/react-router'
import {requireEditor} from '../lib/structure-route'
import {Navbar} from '../components/Navbar'
import {ToolBoundary} from '../components/PaneError'
import type {Tool} from '../lib/plugins'
import studio from '../studio.config'
import {studioName} from '../lib/studio-name'

// J65: a tool from the studio config, at `/name` like Sanity's.
const toolOf = (name: string) => studio.tools?.find((tool) => tool.name === name)

export const Route = createFileRoute('/$tool')({
  beforeLoad: ({context, location, params}) => {
    if (!toolOf(params.tool)) throw notFound()
    return requireEditor(context.queryClient, location.href)
  },
  head: ({params}) => ({meta: [{title: `${toolOf(params.tool)?.title ?? ''} · ${studioName}`}]}),
  component: ToolPage,
})

function ToolPage() {
  const tool = toolOf(Route.useParams().tool)!
  // J65: a tool that throws shows its own card under the navbar; the navbar stays, as Sanity's.
  return (
    <>
      <Navbar />
      <ToolBoundary tool={tool}>
        <ToolBody tool={tool} />
      </ToolBoundary>
    </>
  )
}

function ToolBody({tool}: {tool: Tool}) {
  // e2e probe (J65): this tool throws while rendering, as a plugin bug would.
  if ((globalThis as {__crashTool?: string}).__crashTool === tool.name) throw new Error(`e2e probe: ${tool.name} crashed`)
  const Component = tool.component
  return <Component />
}
