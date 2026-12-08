# Extending the studio

For a Sanity developer: where each Sanity habit lives here. Work in your own lane
(`BARKPARK_DATASET=e2e-<you>`, [CONTRIBUTING](../CONTRIBUTING.md)), never in production.

| Sanity | Here |
|---|---|
| `defineType` in `schemaTypes/` | `fixtures/barkpark-schema/<type>.json`: `{name, title, visibility, fields: [...]}`. Barkpark holds the schema, not the code |
| `sanity dev` picks it up | Register it: `BARKPARK_DATASET=e2e-<you> node --env-file=.env scripts/seed-barkpark.mjs --schemas` (writes every fixture schema to that dataset). The studio offers a reload |
| `structure.ts` | Every type is listed. Extra items: `structure.items` in `app/src/studio.config.tsx` (shape: `DeskNode`, `app/src/lib/desk.ts`); a workspace may declare a `deskStructure` doc instead |
| `initialValue: () => new Date()`, and `now()` in a desk list's filter | `"initialValues": {"publisert": "$today"}` in the type's schema or on a desk list: a new document starts with today's date (`YYYY-MM-DD`, `"$today.year"` the year) in the workspace's time zone, none set: UTC, as Barkpark. If the zone can't be read, the schema's token fields are left for Barkpark to fill and a desk list's read UTC; such a date field shows empty until Barkpark's answer to the create (a new draft's first edit). Typed text and copies are never resolved. A template's value built from a URL parameter is the template's own, so `"$today"` there resolves, as meant: a link can start a document dated today. Documents only: an array member's `of[].initialValue` keeps the token (task-4a676e4c83835f8f). Barkpark gives the same date on an API create, and resolves `"$today"` in a `deskStructure` list's `filter` (`{"content.sluttdato": {"gte": "$today"}}`) on every read: [initial-values.md](https://github.com/FRIKKern/barkpark/blob/main/docs/contracts/initial-values.md). Code: `app/src/lib/today-start.ts` (the one place, under `draftNew` and `createDoc`); `fixtures/today-cases.json` holds Barkpark's answers |
| `options: {list: [...], layout: 'radio'}` on a string or a number | `"type": "select"` for text, or `number`/`integer`/`float`, with `"options": {"list": [3, 6]}` (or a bare list, or `{value, title}` pairs) and `"layout": "radio"` on the field itself or in `options` (Sanity's place, beside `"direction": "horizontal"` for a row): radios, else a dropdown. Stored as the list holds it (`6`, never `"6"`; `0` is a value). On a number field an entry that is not a number of its type (`"3"`, `0.5` on an integer) is drawn disabled, never coerced. A stored value outside the list is kept and flagged in Sanity's words (`Value "4" did not match any allowed values`). Barkpark checks list membership for neither (its schema-reference.md). An entry may carry `icon`, a desk icon name (`{"value": "heart", "title": "Heart", "icon": "heart"}`): each radio shows its entry's icon, a dropdown the chosen entry's, and a type's `list_preview.media` naming the field (`"media": "icon"`, or after an image path in a list) shows the stored entry's icon as the row's media, as a Sanity `prepare` that returns an icon does. Code: `app/src/lib/list-options.ts` |
| `orderableDocumentListDeskItem`, `orderRankField` (@sanity/orderable-document-list) | A field `{"name": "orderRank", "type": "string", "hidden": true}` and an ordering by it: `desk.orderings` `{"name": "manual", "title": "Manual order", "field": "orderRank", "direction": "asc"}` (the list menu's sort), or a declared desk list's `orderings`. Under that sort rows drag to order; a move writes one LexoRank string (`app/src/lib/order-rank.ts`), Sanity's ranks included. Sites read `order(orderRank asc)`. A document with an unpublished draft keeps its published place until published (`app/src/lib/order-save.ts`). Example: `fixtures/barkpark-schema/category.json` |
| A `table` type in a Portable Text array's `of` (`@portabletext/plugin-table`, on by default in Sanity's input) | `"table"` in the rich text field's `blocks.of`: Insert offers Table, and it edits as a grid. Stored in Sanity's shape (`{_type: "table", headerRows, rows: [{_type: "row", cells: [{_type: "cell", value: [blocks]}]}]}`), so a Sanity dataset's tables open here and ours there; a text that already holds one edits it (and offers another) without the declaration. Cells take the field's own styles, marks, lists and annotations. A `table` block of another shape stays a card. Shape and what a save sends: `app/src/lib/pt-table.ts`; example: `ptBody` in `fixtures/barkpark-schema/post.json` |
| `options: {oneLine: true}` on a Portable Text array's `block` member (@portabletext/plugin-one-line) | `"options": {"oneLine": true}` on the rich text field itself (Barkpark keeps a field's options as written). The text stays one block, as in Sanity: Enter and Shift+Enter break no line (Enter over a selection deletes it), a line break in text put in (dictation, a text service, Android's keyboard) lands as one space, pasted paragraphs join into the caret's block, Insert offers no block object (inline objects stay), and the box is one line tall. A stored value that already holds several blocks opens as it is and is never rewritten; Backspace joins its blocks. Wiring: `app/src/lib/pt-one-line.ts` |
| `documentInternationalization({supportedLanguages, schemaTypes})` (@sanity/document-internationalization) | The type's schema: `desk.translations` `{"languages": [{"id": "nb", "title": "Norsk bokmål"}, {"id": "en", "title": "English"}], "languageField": "language"}` and that field, `{"name": "language", "type": "string", "hidden": true}` (the form never draws it; `languageField` defaults to `language`). The document header then shows its language and a Translations menu: open a translation in the next pane, create a missing one (a copy in that language), set a document's language, Manage translations (unlink). A document with linked translations also gets Duplicate with translations in its document actions: a copy of it and of each translation, linked as a new group. Every Create new (the navbar, a list's +, a reference field's) offers the type once per language too, as the plugin's templates do ("Volume (English)"), starting with that language set. Links are Sanity's own `translation.metadata` documents, written by the studio and needing no schema, so a Sanity dataset's groups open linked; a deleted translation leaves its group (`app/src/lib/translations.ts`). Sites read a translation's siblings as with the plugin: `*[_type == "translation.metadata" && references($id)][0].translations[].value->`. Example: `fixtures/barkpark-schema/volume.json` |
| `codeInput()` and a field or block of type `code` (@sanity/code-input) | A field that is the named object `code`: `{"name": "snippet", "type": "composite", "namedType": "code", "options": {"language": "typescript", "withFilename": true}, "fields": [{"name": "language", "type": "string"}, {"name": "filename", "type": "string"}, {"name": "code", "type": "text"}, {"name": "highlightedLines", "type": "arrayOf", "of": {"type": "number"}}]}` (Barkpark refuses an unknown field type; it stamps the same `namedType` on `"type": "code"` once a `kind: "object"` schema named `code` with those fields is registered, and `fields` is what it checks a value against). The same as an array's `of` member makes code items. In a rich text field: `"code"`, or `{"name": "code", "options": {…}}`, in `blocks.of`: Insert offers Code, the block is a card with its code, edited in the block's dialog; a text that holds code blocks shows and edits them without the declaration. Options are the plugin's: `language` (the default), `languageAlternatives` `[{title, value, mode?}]` (the picker's list; `mode` names the colouring), `withFilename`. Stored as Sanity stores it, `{_type: "code", language, filename, code, highlightedLines}`, each part saved to its own path, so a Sanity dataset's code opens here and ours there; a language with no colouring here is plain text. A click on a line number (Ctrl+Alt+H) highlights the line, and highlights follow their lines through edits, as the plugin's. Tab indents; Escape, then Tab, leaves the editor. `validation.required` asks for code. The editor and each language's colouring load when a form first shows code (`app/src/components/CodeEditor.tsx`); the plugin's `codeModes` (your own CodeMirror modes) is not offered. Shape: `app/src/lib/code-input.ts`; example: `snippet` in `fixtures/barkpark-schema/fieldTypes.json`, `ptBody` in `post.json` |
| `table()` and a field of type `table` (@sanity/table) | A field that is the named object `table`: `{"name": "sizeChart", "type": "composite", "namedType": "table", "fields": [{"name": "rows", "type": "arrayOf", "of": {"type": "composite", "namedType": "tableRow", "fields": [{"name": "cells", "type": "arrayOf", "of": {"type": "string"}}]}}]}` (Barkpark refuses an unknown field type; `fields` is what it checks a value against). The same as an array's `of` member makes table items, each a row with its first cells and its size. It edits as a grid under numbered row and column headers, as the plugin's: Create Table, Add row, Add column, Add Row(s)/Column(s) by count, Remove (each asked first); ours on top: Tab, Enter and the arrows move between cells, each header is a menu (insert, move, remove), and cells copied from a spreadsheet (tab-separated, or CSV) paste from the focused cell and grow the table. Option: the plugin's `rowType` (a new row's `_type`, default `tableRow`). Stored as Sanity stores it, `{_type: "table", rows: [{_type: "tableRow", _key, cells: [strings]}]}`, so a Sanity dataset's tables open here and ours there. Typing saves its own row's cells, so two editors typing in different cells keep both their words (`app/src/lib/table-merge.ts`). When the other editor adds or removes a column, or removes the row, while text of yours is not saved yet, or writes the same cell, your text is not guessed into a column: it stays whole on a card under the table (Copy, Put it back, Dismiss), kept on this computer, in every tab, until you put it back or dismiss it (`app/src/lib/table-keep.ts`). The card holds only what you typed since you went into the cell; a column added or removed after your cell leaves your text in it. `validation.required` asks for text in a cell; Review changes shows the grid with the changed cells marked. Shape: `app/src/lib/table-input.ts`; example: `sizeChart` in `fixtures/barkpark-schema/fieldTypes.json` |
| An array's `options.insertMenu` (`{filter, groups, views: [{name: 'list'}, {name: 'grid', previewImageUrl}], showIcons}`), `collapseItemsAfter`, `disableActions`, `sortable` and `modal` | The same keys on the `arrayOf` field's `options`; `previewImageUrl` is a template (`"/static/{type}.png"`), not a function. A typeField member's select options may carry an `icon` (a desk icon name) for the menu's list and grid. Long arrays fold after 4 items (8 in a grid), as Sanity's default; `collapseItemsAfter: false` never folds. `disableActions` (`add`, `addBefore`, `addAfter`, `remove`, `duplicate`, `copy`) takes those from the item menu, Add item and the field's Copy/Paste, keys included; `sortable: false` draws no drag handles; `modal: {type: 'popover', width}` edits an object item in a popover by its row (`width` 1 to 5 or `auto`, Sanity UI's sizes; default the dialog, 1). Example: `steps` in `fixtures/barkpark-schema/fieldTypes.json` |
| A reference's `options.filter`, a GROQ string with `filterParams` or a function `({document, parent}) => ({filter, params})` | A string (or Barkpark's query terms) goes on the field's `options` in the schema. The function form lives in `app/src/studio.config.tsx`: `form.referenceFilters: {'post.author': ({document}) => ({filter: 'category._ref == $cat', params: {cat: document.category?._ref}})}`, keyed `type.path` as `form.conditions` (a field in an array's items leaves the item out, `post.links.author`; an array of references is keyed by the array, its `parent` the array). It is asked with `{document, parent, value, path}` as the document is edited, so picking another category changes the Author search at once; it wins over the schema's filter, and an answer of `undefined` (or a callback that throws or returns a Promise) leaves the schema's. A param left `undefined` goes as `null`. Code: `app/src/lib/ref-filter.ts` |
| `deprecated: {reason}` on a field, an array member or a Portable Text block or inline object type | The same key on the field, the `arrayOf`'s member or the `blocks.of` / `blocks.inline` entry. The field shows Sanity's "deprecated" badge and the reason, and stays editable (add `readOnly` or `hidden` yourself, as Sanity's docs advise); a block or inline type stays in Insert, disabled, its reason the tooltip; an array member is offered as usual, as in Sanity. A deprecated document type is not supported yet: Barkpark drops schema-level keys |
| `components.input` | `form.inputs['<type>.<field>']`, a component of `InputProps` (`value`, `onChange`, `renderDefault`); a field in an array's items leaves the item out (`post.links.title`) and shows in every item; on an object or image field (`post.seo`) it replaces the subfields under the legend, and `renderDefault` draws them |
| `hidden` / `readOnly` as `({currentUser, document, parent, value, path}) => boolean` | In the schema: `"hidden": true`, `"readOnly": true`, or a condition on a value, `"visibleWhen"` / `"readOnly": {"field": "stage", "operator": "eq", "value": "done"}` (add `"scope": "parent"` for the enclosing object). A callback (a role, anything JSON can't say): `form.conditions['<type>.<path>'] = {hidden, readOnly}` in `app/src/studio.config.tsx`, e.g. `conditions: {'post.stage': {readOnly: ({currentUser}) => !!currentUser && !currentUser.roles.some((r) => r.name === 'administrator')}}` (Studio keeps a post's stage closed to all but administrators; the shipped config sets none, its tested copy is `app/src/lib/conditions.fixture.ts`); a field in an array's items leaves the item out (`post.links.title`) and gets its `_key` in `path`. `currentUser` is `{id, name, email, roles: [{name, title}]}` under Sanity's role names: Barkpark's owner and admin are `administrator`, member `editor`, contributor `contributor`, a seat that may not write `viewer`, and a custom Barkpark role keeps its own name (so a custom role named `administrator` or `editor` reads as that Sanity role); with nobody signed in (shared sign-in) it is `null`. Only `true` counts; a callback that throws or returns a Promise leaves the field open and says so in the console once, as Sanity's. Pastes (Paste document, Paste field) at any depth, inside objects by field and inside arrays and Portable Text (custom blocks, inline objects, annotations) by item `_key` and `_type`: Studio keeps a field hidden from you but visible to another role closed to your paste. "Another role" is each the workspace defines, custom ones too, under Sanity's names (Barkpark's `/v1/workspace/roles`, read with your own sign-in); when Barkpark does not say, administrator, editor, contributor, viewer and yours (`app/src/lib/workspace-roles.ts`). To keep a field closed to every role's paste, make it read-only. While Studio does not know your role (its check failed or has not answered), every field with a role rule stays closed, and a document of a type with a role rule, or with unsaved changes kept for it, says so with Retry; with no role rule and nothing kept, nothing is closed and nothing is said. A paste lock is decided by role, comparing those roles: a rule keyed on one person's email or id is no paste lock, so use a role or read-only for that. The `hidden` here is asked for each of those roles on the same data, on the document as it is and as the paste leaves it; a read-only field (the schema's `readOnly`, as Sanity's, or one here, on the document as it is) keeps its value too. Hidden from every role (`visibleWhen`, the schema's `hidden`, `hidden: true`, `({parent}) => parent?.kind !== 'url'`) is data, and pastes as on main; so does everything with shared sign-in. A rich-text object block is walked as its dialog shows it, with the dialog's schemas. Paste document with `form.conditions` waits for schemas. If a missing schema prevents a lock decision, the paste writes nothing and names the field in a toast. Without conditions, Paste document uses cached schemas and can proceed while they are loading or unavailable. Where the dialog's only editor holds the whole block and is locked (`<field>.code.code`, `<field>.image.image`), the whole block stays. An item only the copy has comes in whole; an item the paste removes stays only while it holds such a value (`app/src/lib/paste-locked.ts`). With no rules a paste writes what main writes. Sanity's paste checks top-level read-only fields only. Paste document names the top-level read-only fields it skips (three, then "and N more"). A read-only field takes no typing, array or Portable Text edit. One rule decides it on every surface (`fieldState`; `app/src/lib/fieldrule-scan.test.ts` lists them, and `mayWrite` decides each write): the form, paste, Freeform, and the save. Freeform follows the rules for its layout's body regions and bound field blocks. A read-only field makes the canvas read-only. A hidden layout field hides the canvas and Classic shows the remaining fields. With no layout, Freeform applies the same rules to the rich-text fields it holds (`app/src/lib/form-lock.ts`). If a field becomes hidden while you are typing in Freeform, Studio keeps your unsaved words in this browser and offers **Put the words back** when you can edit in the canvas again. The save refuses a change you make by hand to a field read-only for you and says so (`app/src/lib/doc-lock.ts`), at any depth: a whole array, item or object written at once is compared with the stored value, and is refused when it changes, adds or removes a read-only value inside it (removing or duplicating a whole item is no change to its values and passes, as in Sanity), item by `_key` and member by `_type`; a Portable Text custom block, inline object or annotation is judged as its dialog shows it, at `<field>.<type>.<sub>` (`writeChangesLocked`, `app/src/lib/conditions.ts`); a clash's "Keep mine" too, and the card then offers theirs and shows your text to copy. Unsaved changes kept in this browser for such a field are not put back: the pane names the fields, and they stay kept. A document action's `set` is the action's code: the document lock only. Until Barkpark has said who you are, a field with a callback is read-only, and hidden if its `hidden` is one. A group tab whose fields are all hidden goes, and so does a group declared `"hidden": true` (its fields still show under All fields); a fieldset declared `"hidden": true` is not drawn, its values kept. **A form convenience, not access control:** the API, imports, document actions and Barkpark's roles still decide what is written (`app/src/lib/conditions.ts`) |
| `defineIncomingReferenceDecoration` in `renderMembers` | In the type's schema, beside `desk.views`: `"desk": {"incoming": [{"name": "posts", "title": "Posts by this author", "types": [{"type": "post", "by": "author"}]}]}`. The form then lists the posts whose `author` (a reference, or an array of references) points at the open document, live; a row opens in the next pane; "Add item" creates a post with that reference set (it asks which template when the type has several). Optional: `description`, `group` (the tab it shows on), `creationAllowed` (`false`, or template ids), a type's `title` and `orderings` (default: last edited); `{"view": "posts"}` in place of `{type, by}` reuses a `desk.views` entry. It is no field (Barkpark refuses an unknown field type) and holds no value: nothing is written to the document it shows on. Without the schema: `form.incomingReferences: {author: [...]}` in `app/src/studio.config.tsx` (the working example). Shapes: `app/src/lib/incoming-refs.ts`. Sanity's `filter`, `onLinkDocument` and `actions` callbacks are not offered |
| `presentationTool({previewUrl})` and a next-sanity site | `presentation.previewUrl` in `app/src/studio.config.tsx` (`VITE_PREVIEW_ORIGIN`). The site keeps `<VisualEditing>` and `useLiveMode`; its client gets `apiHost: '<BARKPARK_URL>/w/<workspace>/p/<project>'`, `useProjectHostname: false` and `stega.studioUrl` = this studio. It needs no token: in Presentation the studio runs its queries as the signed-in editor (GROQ reads of the studio's dataset, drafts or published) and answers again as they type. Its overlays get the schema (titles, icons) and each page document's preview title, and an array item marked with `createDataAttribute` gets Sanity's item menu and drag to reorder (`useOptimistic` on the site shows it at once). Only `previewUrl`'s origin is spoken to or heard, so name a site you trust: it reads what the editor may read, and it can reorder, duplicate, remove and add empty items in the arrays of any document its queries read (so: any document of a schema type that editor may write), as that editor, into the draft: never Published, never another field or a value of its own, 30 changes a minute (`app/src/lib/presentation-mutate.ts`). A change to a document the panel is not showing opens it there. The working example: [`reference/preview-site`](../reference/preview-site/README.md) |
| `dashboardTool({widgets})` (@sanity/dashboard), `documentListWidget` (sanity-plugin-dashboard-widget-document-list) | `dashboard.widgets` in `app/src/studio.config.tsx`: see [The Dashboard](#the-dashboard) |
| `document.actions` | Sanity's `document.actions(prev, {schemaType, documentId})` → `[...prev, ({doc, set, onComplete}) => ({label, onHandle, disabled, title, tone, dialog})]`: `prev` holds the menu's built-ins, tagged `.action` (`duplicate`, `unpublish`, `discardChanges`, `delete`, …), and one left out is gone from that type's menu (`prev.filter(({action}) => action !== 'delete')`); the built-ins keep Sanity's order. Name both parameters: a one-parameter `document.actions(type)` is the older form, returning custom actions only (`app/src/lib/plugin-resolvers.ts`). An action is `({doc, set, onComplete}) => ({…})` (`set(field, value)` writes the field, a read-only one too, as Sanity's `patch.execute`; it returns false, writing nothing, while the document is read-only here. **`set` bypasses every field lock**: the schema's `readOnly` and the `form.conditions` role rules alike, for whoever clicks. An action is not told who is signed in, so it cannot limit itself by role: do not offer an action that writes a field a role rule keeps from some people). `title` is the item's tooltip, shown before the pane's own reason (say why it is `disabled`); `tone: 'critical'` draws it red; `shortcut` (`Ctrl+Alt+F`, `mod+shift+k`; `mod` is Cmd on a Mac, Ctrl elsewhere) shows as key caps on the item and runs it from inside the document as a click does, doing nothing while it is disabled; `dialog: {type: 'confirm', message, onConfirm, onCancel, confirmButtonText, cancelButtonText}` asks on click, and Confirm runs `onConfirm` (default `onHandle`); the buttons read Confirm and Cancel unless named. `dialog: {type: 'dialog', header, content, footer, onClose}` or `{type: 'popover', content, onClose}` opens a modal on click in place of `onHandle` (the popover as a modal too); closing it runs `onClose`, and `onComplete()` closes any of them without it. Unlike Sanity's, the action keeps no state: the dialog opens on click, not when it is set. Also `badges` (both forms; `prev` is empty), `tools`, `templates`, `productionUrl` |
| `sanity build` / deploy | `pnpm --dir app check` (types, unit tests, build), then `pnpm --dir app serve` (build + `vite preview` on :3000). `BARKPARK_*` are read at run time from `.env`; `VITE_*` are baked in at build. Editors sign in with their Barkpark account (J67), kept across restarts by `STUDIO_SESSION_SECRET`; `STUDIO_SIGN_IN=shared` lets everyone work as `BARKPARK_TOKEN` instead. Vercel, and every variable: [DEPLOY](DEPLOY.md) |

Shapes for every extension point: `app/src/lib/plugins.ts`; the working example of each:
`app/src/studio.config.tsx` (J65), the same as `reference/sanity/plugin.tsx`.

Account sign-in reads schemas and the desk configuration document with the editor's
session. It needs backend support for session bearers on scoped schema reads.
Structure navigation and people pickers retain their guarded service-token path.
An account-only deployment without that token can use the default type list when
no desk is declared; a declared desk still requires the existing service access.
`node e2e/account-schema-contract.mjs` (after building the app) checks these two
paths with a loopback backend and synthetic sessions; it is not live login evidence.

## Desk list date fallback

For `coalesce(sluttdato, dato) >= $today`, give the declared list this `filter`.

```json
{
  "$or": [
    {"content.sluttdato": {"gte": "$today"}},
    {"content.sluttdato": {"is": "null"}, "content.dato": {"gte": "$today"}}
  ]
}
```

Use `lt` in both branches for completed events. The first branch compares the end date.
The second compares the start date only when the end date is missing or null.
Events with both dates missing or null match neither list.
Studio also accepts a bare `"content.sluttdato": null` and sends it as `{"is": "null"}`.
Barkpark resolves `$today` in the workspace time zone when it reads the list.

## The Dashboard

`dashboard` in `app/src/studio.config.tsx` turns the Dashboard tool on (`/dashboard`, after
Structure in the navbar; Structure stays the tool `/` opens). Without `widgets` it shows the
default five. A deployment that sets `VITE_STUDIO_TOOLS` gets it only by naming `dashboard`.

```tsx
dashboard: {
  widgets: [
    {type: 'drafts'}, // every unpublished change, newest first
    {type: 'recent', limit: 8}, // the newest edits across the desk's types
    {type: 'tasks'}, // open tasks assigned to you (J66)
    {type: 'scheduled'}, // the next scheduled publishes (J40)
    {type: 'members'}, // the workspace's people, a dot on who is online
    {type: 'documentList', title: 'Latest posts', types: ['post'], order: '_createdAt desc', limit: 5, createNew: true},
    {name: 'house-style', title: 'House style', component: HouseStyle, layout: {width: 'small'}},
  ],
},
```

`documentList` is Sanity's widget: `types` (all the desk's when left out), `order` (GROQ's,
default `_createdAt desc`), `limit` (default 10, at most 25), `createNew` (a "Create new"
button when there is one type; off for a read-only seat), `createButtonText`, and `query`
with its `params` (`'*[_type == "post" && featured == $featured]'`, `{featured: true}`): the
rows are what the query reads, in its order, of the desk's document types. A custom widget
is `{name, component, title?, layout}`: any React component, drawn in a card. Every widget
takes `title` and `layout: {width: 'small' | 'medium' | 'large' | 'full'}` (1, 2, 3 columns
or the row; one column on a phone); `{type: 'projectInfo'}` names the workspace, project and
dataset. Rows open their document in Structure. Shapes and defaults: `app/src/lib/dashboard.ts`.

What it reads (`app/src/lib/dashboard-data.ts`): one GROQ read per document widget for any
number of types, a second when drafts are among the rows; then it listens, and a live frame
(a document's or a task's) is put into the rows without a read. Nothing polls. A list of the
last created is right or, with very many drafts open on old documents, shorter. Barkpark's documents do not say who
edited them last, so the drafts widget is everyone's; with shared sign-in the tasks widget
lists every open task and says so.

## Field types and validation

Every field type, its options, Barkpark's validation keys (`required min max pattern unique
level message`) and what Barkpark ignores: Barkpark's
[schema reference](https://github.com/FRIKKern/barkpark/blob/main/docs/contracts/schema-reference.md).
The form draws the types in `app/src/lib/schema-vocab.ts`; copy a field from
`fixtures/barkpark-schema/post.json` (its slug has a `pattern`). Barkpark stores a
misspelled key and never reads it: VS Code checks these files against
`fixtures/barkpark-schema.schema.json` (generated from `schema-vocab.ts` by
`scripts/fixture-schema.mjs`, kept in step by a unit test), and `seed-barkpark` refuses one
that fails it.

A datetime's `options.displayTimeZone` (an IANA name, `America/New_York`) shows and reads its
time on that zone's clock, with Sanity's zone button after the title; `allowTimeZoneSwitch: false`
keeps it there, and `true` alone gives the button in local time. The value stays a UTC instant.

An image's `options.minWidth` (pixels) warns when the picked image is narrower, in
`options.minWidthMessage`'s words or the studio's (HSO's Sanity rule: under 1200). Never an
error, also on a required field; on an image list's member (`of.options`) it warns on the item.
No known width (not read, or none stored) and an SVG give nothing. The width is the asset's
`/api/media/<id>/info`: a Sanity image id's own size, else the asset's metadata.

An image's `options.accept` (the `<input accept>` grammar, default `image/*`) is what its
chooser offers and what a drop or paste may upload: `image/png` refuses a JPEG with "Can't
upload this file here", also while it is dragged over the field. Select lists only the images
it takes, as Sanity's picker does.

A slug's Generate is Sanity's default (speakingurl) unless `options.slugify` names a built-in
table: `"nb"` is HSO's Norwegian rule (æ → ae, ø → o, å → a, other accents dropped, anything
else one hyphen), still cut at `maxLength`, its own option: HSO's rule cut at 96, so give it
`maxLength: 96` (unset, it is 200). Barkpark stores the option as it is. A name the
studio does not know is the default slug, with one console warning. The tables are data in
`app/src/lib/slugify.ts`; `"nb"` is pinned against HSO's own code by
`fixtures/slugify-nb-cases.json` (`node scripts/slugify-nb-cases.mjs <hovinbyen-ny checkout>`).
Where the two part:

| Title | default | `"nb"` |
| --- | --- | --- |
| `Steen & Strøm` | `steen-and-strom` | `steen-strom` |
| `Grünerløkka` | `gruenerlokka` | `grunerlokka` |
| `Straße` | `strasse` | `stra-e` |
| `£100 i måneden` | `gbp100-i-maneden` | `100-i-maneden` |

Sanity's other rule builders are rule keys, checked as you type in Sanity's words (an error
blocks Publish): `length` (characters, items or blocks), `precision`, `greaterThan`, `lessThan`,
`positive`, `negative`, `lowercase`, `uppercase`, a pattern's `name` and `invert`,
`assetRequired` (image, file), and on a date or datetime a `min`/`max` date (`"2026-01-01"`,
`"now"`). They run in the studio only, as Sanity's: Barkpark stores them and never runs them.
It does check a `pattern` itself and reads no `invert`, so an inverted pattern is refused (or
warned) on save for the values it allows: keep it out of a schema until Barkpark reads it.
Examples: `day`, `at`, `width`, `height`, `zip`, `photo` in `fieldTypes.json`.

Sanity's `Rule.custom` (a field's or the whole document's, with `context.document` /
`context.parent`, answering at once or with a Promise) is `document.validation(type)` in
`app/src/studio.config.tsx`: `[{path?, level?, validate(value, {document, parent, path})}]`.
`validate` answers `true`, a message, `{message, path}` (`path` added to the rule's own, so a
document rule can mark one field: `path: ['title']`), or a list of those. A Promise holds Publish ("Validating…", 10 s at most); a throw is an error. These run in the
studio only, as Sanity's do: an API write or an import is checked by the schema's data rules alone.

A rule that compares fields and needs no code belongs in the schema instead, as data both sides
check: `cross_validations` `[{name, title, rule, level, fields, each?, type?}]`, `rule` a condition as in
`visibleWhen` or `all` / `any` / `one` (exactly one holds) of them. `gt`, `gte`, `lt`, `lte` with
`valueField` compare two fields (`{field: 'end', operator: 'gte', valueField: 'start'}`); a
missing or empty side holds. Barkpark checks it on every write; the studio shows a
broken one as you type, under each field in `fields`. When all named fields are hidden, the
rule appears once on the document (`app/src/lib/cross-rules.ts`). With `each`
(a list, `meny` or `meny.under`) and an optional member `type`, the rule runs once per item and
shows on each broken item instead; past 50, one "(N more items)" problem on the outer field
(Barkpark's contract: `docs/contracts/schema-cross-validations.md`). A rule the
server can't evaluate (an unknown operator or field) is skipped on both sides.

## Seeding fixtures

Seed writes to `production` fail before any request, including case variants,
surrounding whitespace, and defaults that resolve to `production`. The old
`--production` flag cannot authorize a write. `seed-barkpark.mjs --verify` only
reads, including media lookup and optional Sanity verification. `--schemas`
selects a schema write even when combined with `--verify`. A Barkpark lane reset
skips Sanity history writes if `SANITY_STUDIO_DATASET` resolves to production.
Direct history rebuilds refuse if either selected target resolves to production.
`reference-history.mjs --dry-run` prints its targets without sending requests.

## Removing a type

Delete its file in `fixtures/barkpark-schema/`, then
`BARKPARK_DATASET=e2e-<you> node --env-file=.env scripts/seed-barkpark.mjs --remove-type <type>`.
It's a dry run until you pass `--yes`. It refuses when documents of the type remain, unless
you pass `--with-docs`, which deletes them first. A dry run can inspect production.
`--yes` on production fails before any request, even with the old `--production` flag.
