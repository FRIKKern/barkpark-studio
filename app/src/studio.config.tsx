import {defineStudio, type InputProps} from './lib/plugins'
import {StatsTool} from './plugins/stats'
import {useT} from './lib/i18n'

// This studio's plugins (J65), one of each extension point, the same as the
// reference Studio's (reference/sanity/plugin.tsx). Shapes: lib/plugins.ts.

// reference/preview-site in Barkpark mode (PREVIEW_SOURCE=barkpark); :3536 is its Sanity twin.
const PREVIEW_ORIGIN = import.meta.env.VITE_PREVIEW_ORIGIN || 'http://localhost:3537'

/** The default text input with a character count under it. */
function CountedInput(props: InputProps) {
  const t = useT()
  const n = typeof props.value === 'string' ? props.value.length : 0
  return (
    <div>
      {props.renderDefault()}
      <div className="field-note">{n === 1 ? t('1 character') : t('{n} characters', {n})}</div>
    </div>
  )
}

/** The dashboard's custom widget, as Sanity's `{name, component, layout}`: any component of the studio's. */
function HouseStyle() {
  return (
    <div className="dash-custom">
      <ul>
        <li>Headlines in sentence case, under 70 characters.</li>
        <li>Every post gets an excerpt and a main image with alt text.</li>
        <li>Schedule a launch post; never publish one by hand at midnight.</li>
      </ul>
    </div>
  )
}

/** The same rules as a pane of its own under Editorial (Sanity's S.component()). */
function HouseStylePane() {
  return (
    <div style={{padding: '8px 16px'}}>
      <HouseStyle />
    </div>
  )
}

export default defineStudio({
  // Sanity's `title`. VITE_STUDIO_TITLE names one deployment ("Gyldendal Agency Studio").
  title: import.meta.env.VITE_STUDIO_TITLE || 'Barkpark Studio',
  tools: [{name: 'stats', title: 'Stats', component: StatsTool}],
  // VITE_STUDIO_TOOLS="structure,vision" shows only those tools, in that order (Agency's navbar).
  navbarTools: import.meta.env.VITE_STUDIO_TOOLS
    ? String(import.meta.env.VITE_STUDIO_TOOLS).split(',').map((s: string) => s.trim()).filter(Boolean)
    : undefined,
  // The Dashboard tool (Sanity's @sanity/dashboard), on because this is set: the studio's own
  // widgets, Sanity's document list, and one of this studio's making. Shapes: lib/dashboard.ts.
  dashboard: {
    widgets: [
      {type: 'drafts'},
      {type: 'recent'},
      {type: 'tasks'},
      {type: 'scheduled'},
      {type: 'documentList', title: 'Latest posts', types: ['post'], order: '_createdAt desc', limit: 5, createNew: true},
      // Sanity's list of its own GROQ query, with its $params.
      {type: 'documentList', title: 'Featured posts', query: '*[_type == "post" && featured == $featured] | order(_updatedAt desc)', params: {featured: true}, limit: 5},
      {type: 'members'},
      {name: 'house-style', title: 'House style', component: HouseStyle, layout: {width: 'small'}},
    ],
  },
  presentation: {
    previewUrl: PREVIEW_ORIGIN,
    mainDocuments: [
      {route: '/posts/:slug', type: 'post', field: 'slug'},
      {route: '/authors/:id', type: 'author'},
    ],
    // Its own pages; Barkpark adds the pages of the documents that reference it.
    locations: (doc) => {
      const slug = typeof doc.slug === 'string' ? doc.slug : (doc.slug as {current?: string} | undefined)?.current
      // J59: Sanity's {locations, message, tone}: a post with no slug says why it has no page.
      if (doc._type === 'post') return slug ? [{title: String(doc.title ?? 'Untitled'), href: `/posts/${slug}`}, {title: 'All posts', href: '/'}] : {locations: [], message: 'Add a slug to give this post a page', tone: 'caution'}
      if (doc._type === 'author') return [{title: String(doc.name ?? 'Untitled'), href: `/authors/${doc._publishedId}`}]
    },
  },
  form: {
    // J65: a field in an array's items is keyed without the item, and shows in every item.
    inputs: {'post.excerpt': CountedInput, 'post.links.title': CountedInput},
    // Sanity's defineIncomingReferenceDecoration: an author's form lists the posts that name them,
    // last edited first, with "Add item" (a schema says the same in its `desk.incoming`).
    incomingReferences: {author: [{name: 'posts', title: 'Posts by this author', types: [{type: 'post', by: 'author'}]}]},
  },
  // J18: the reference Studio's template (reference/sanity/sanity.config.ts).
  templates: [
    {id: 'post-by-alan', title: 'Post by Alan Turing', schemaType: 'post', value: {author: 'author-alan'}},
    // Parameterised: offered only by the "Posts by author" structure item below.
    {id: 'post-by-author', title: 'Post by author', schemaType: 'post', parameters: ['authorId'], value: ({authorId}) => ({author: authorId})},
  ],
  // J18: the reference's custom structure item (reference/sanity/structure.ts): the authors;
  // an author opens their posts, whose "+" starts `post-by-author` with that author.
  structure: {
    items: [
      {
        id: 'posts-by-author',
        type: 'document_type_list',
        title: 'Posts by author',
        listTitle: 'Authors',
        typeName: 'author',
        child: {typeName: 'post', title: 'Posts', field: 'author', template: {id: 'post-by-author', param: 'authorId'}},
      },
      // The reference's nested list (reference/sanity/structure.ts): filtered post lists, a
      // titled divider, a type list and a custom component pane.
      {id: 'd-editorial', type: 'divider'},
      {
        id: 'editorial',
        type: 'list',
        title: 'Editorial',
        items: [
          {id: 'featured-posts', type: 'document_type_list', title: 'Featured posts', typeName: 'post', filter: {featured: {eq: true}}},
          {id: 'top-rated', type: 'document_type_list', title: 'Top rated', typeName: 'post', filter: {rating: {gte: 4}}},
          {id: 'd-taxonomy', type: 'divider', title: 'Taxonomy'},
          {id: 'category', type: 'document_type_list', title: 'Category', typeName: 'category'},
          // A custom pane (Sanity's S.component()): any component, under the item's title.
          {id: 'house-style', type: 'component', title: 'House style', component: HouseStylePane},
        ],
      },
    ],
  },
  document: {
    actions: (prev, {schemaType}) =>
      schemaType === 'post'
        ? [
            ...prev,
            // Unmarking asks first (Sanity's confirm dialog); marking does not.
            ({doc, set}) => ({
              label: doc.featured ? 'Unmark featured' : 'Mark featured',
              onHandle: () => set('featured', !doc.featured),
              dialog: doc.featured ? {type: 'confirm', message: 'Unmark this post as featured? It is no longer shown first on the site.'} : null,
            }),
          ]
        : prev,
    badges: (prev, {schemaType}) => (schemaType === 'post' ? [...prev, (doc) => (doc.featured ? {label: 'Featured', color: 'success', title: 'Shown first on the site'} : null)] : prev),
    productionUrl: (doc) => {
      const slug = typeof doc.slug === 'string' ? doc.slug : (doc.slug as {current?: string} | undefined)?.current
      return doc._type === 'post' && slug ? `${PREVIEW_ORIGIN}/posts/${slug}` : undefined
    },
    // Sanity's Rule.custom, as reference/sanity/schemaTypes/post.ts has them: a document rule, a
    // rule answering with a Promise, one reading its parent. Studio only: API writes skip them.
    validation: (type) =>
      type === 'post'
        ? [
            {validate: (doc) => ((doc as {featured?: boolean; excerpt?: string}).featured && !(doc as {excerpt?: string}).excerpt ? 'A featured post needs an excerpt' : true)},
            {
              path: 'featuredNote',
              validate: (v) => (typeof v === 'string' && v.includes('TODO') ? new Promise<string>((done) => setTimeout(() => done('Remove the TODO before publishing'), 500)) : true),
            },
            {path: 'seo.metaTitle', level: 'warning', validate: (v, {parent}) => (v && v === (parent as {metaDescription?: string} | undefined)?.metaDescription ? 'Meta title and description should differ' : true)},
          ]
        : [],
  },
})
