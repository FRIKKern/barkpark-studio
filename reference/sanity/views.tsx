import type {DefaultDocumentNodeResolver} from 'sanity/structure'

// A second document view (J26): with more than one view, Sanity's document pane
// offers "Split pane right". The view itself is the document's JSON, read-only.
function JsonView({document}: {document: {displayed: unknown}}) {
  return <pre style={{margin: 0, padding: 16, fontSize: 13}}>{JSON.stringify(document.displayed, null, 2)}</pre>
}

export const defaultDocumentNode: DefaultDocumentNodeResolver = (S) =>
  S.document().views([S.view.form(), S.view.component(JsonView).title('JSON')])

// A custom pane (J18, Sanity's S.component()): the structure's "House style" item under
// Editorial draws this, as the studio's config draws its own (app/src/studio.config.tsx).
export function HouseStyle() {
  return (
    <ul style={{margin: 0, padding: '12px 16px 12px 34px'}}>
      <li>Headlines in sentence case, under 70 characters.</li>
      <li>Every post gets an excerpt and a main image with alt text.</li>
      <li>Schedule a launch post; never publish one by hand at midnight.</li>
    </ul>
  )
}
