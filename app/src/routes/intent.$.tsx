import {useEffect, useState} from 'react'
import {createFileRoute, Link, useNavigate} from '@tanstack/react-router'
import {useQueryClient} from '@tanstack/react-query'
import {requireEditor} from '../lib/structure-route'
import {anyDocQuery, deskQuery, isFixed, schemaOf, schemasQuery} from '../lib/data'
import {intentPanes} from '../lib/desk'
import {parseIntent} from '../lib/intent'
import {choiceById, choicesFor, startNew} from '../lib/templates'
import {panesPath, type Pane} from '../lib/panes'
import {focusFirstField} from '../lib/focus'
import {Navbar} from '../components/Navbar'
import {useT} from '../lib/i18n'
import {reasonOf} from '../lib/edits'

// Sanity's intent links open here as they do in Sanity: edit → the document where the declared
// desk shows it (its pinned singleton, else its type's first list), or in its type's list;
// create → a new document of the type (from the template, with its parameters).
export const Route = createFileRoute('/intent/$')({
  beforeLoad: ({context, location}) => requireEditor(context.queryClient, location.href),
  component: IntentPage,
})

function IntentPage() {
  const t = useT()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const splat = Route.useParams()._splat ?? ''
  const [failed, setFailed] = useState<string>()
  useEffect(() => {
    const intent = parseIntent(splat)
    if (!intent) return setFailed(t('This link is not one the Studio knows.'))
    let gone = false
    void (async () => {
      const schemas = await qc.fetchQuery(schemasQuery)
      if (intent.action === 'edit') {
        const type = intent.type ?? (await qc.fetchQuery(anyDocQuery(intent.id)))?._type
        if (gone) return
        if (!type || !schemaOf(schemas, type)) return setFailed(t('A document with the {id} identifier could not be found.', {id: intent.id}))
        // No desk, or none read: the type's own list, as before.
        const desk = await qc.fetchQuery(deskQuery).catch(() => null)
        if (gone) return
        const panes: Pane[] = (desk && intentPanes(desk, type, intent.id)) || [{kind: 'types'}, {kind: 'list', type}, {kind: 'doc', id: intent.id, type}]
        // A site's click-to-edit link names the field too: the pane opens on it (its J52 `path`).
        const at = panes.map((p, i) => (i === panes.length - 1 && p.kind === 'doc' && intent.path ? {...p, path: intent.path} : p))
        return void navigate({href: panesPath(at), replace: true})
      }
      // The link's template, checked as user input (lib/template-resolve): one for its type only.
      const choice = intent.template ? choiceById(schemas, intent.type, intent.template, intent.params) : choicesFor(schemas, intent.type)[0]
      if (gone) return
      if (!choice || !schemaOf(schemas, choice.type)) return setFailed(t('This link is not one the Studio knows.'))
      // A fixed set of documents (lib/fixed-documents.ts): nothing new is made from a link either.
      if (isFixed(schemas, choice.type)) return setFailed(t('{type} has a fixed set of documents. A new one cannot be created.', {type: schemaOf(schemas, choice.type)?.title ?? choice.type}))
      const id = intent.id ?? crypto.randomUUID()
      await startNew(qc, schemas, choice, id)
      if (gone) return
      void navigate({href: panesPath([{kind: 'types'}, {kind: 'list', type: choice.type}, {kind: 'doc', id, type: choice.type}]), replace: true})
      focusFirstField(id)
    // A failed read or create says Barkpark's reason, never the request line it threw.
    })().catch((e) => !gone && setFailed(reasonOf(String((e as Error)?.message ?? e)) || t('Could not open this link.')))
    return () => void (gone = true)
  }, [splat])
  return (
    <>
      <Navbar />
      <main className="tool-page">
        {failed ? (
          <>
            <p role="alert">{failed}</p>
            <Link to="/structure">{t('Go to Structure')}</Link>
          </>
        ) : (
          <p className="muted" role="status">
            {t('Opening…')}
          </p>
        )}
      </main>
    </>
  )
}
