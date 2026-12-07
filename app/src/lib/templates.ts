import type {QueryClient} from '@tanstack/react-query'
import {schemaOf, type Schema} from './data'
import {createDoc, draftNew} from './edits'
import {editorMode} from './editor-mode'
import studio from '../studio.config'
import {languageChoices, resolveTemplate, templateValue} from './template-resolve'

// J18, Sanity's initial value templates: each type starts the one way its schema says
// (its initial values), and the studio config can add more (`templates`). Every Create
// new offers them all: the navbar "+", a list's "+" (a menu once there are several)
// and a reference field's Create.

export type Choice = {id: string; title: string; type: string; value: Record<string, unknown>; params?: Record<string, string>}

/** The ways to start `type`: its own first, then one per language (a translated type), then the config's templates for it, in config order. */
export function choicesFor(schemas: Schema[], type: string): Choice[] {
  const schema = schemaOf(schemas, type)
  const own: Choice = {id: type, title: schema?.title ?? type, type, value: schema?.initialValues ?? {}}
  // A template with parameters waits for a structure item that passes them (templateChoice).
  // No system field from a config template, as with a template= link (lib/template-resolve);
  // a function value runs here, as the menu lists it, and one that throws is not offered.
  const configured = (studio.templates ?? []).flatMap((t) => {
    const value = t.schemaType === type && !t.parameters ? templateValue(t, {}) : undefined
    return value ? [{id: t.id, title: t.title, type, value}] : []
  })
  return [own, ...languageChoices(type, schema), ...configured]
}

/** A parameterised template with its parameters (a child list's "+", Sanity's S.initialValueTemplateItem). */
export function templateChoice(id: string, params: Record<string, string>): Choice | undefined {
  const t = studio.templates?.find((x) => x.id === id)
  if (!t) return undefined
  const value = templateValue(t, params)
  // A template that throws gives none: the list's + falls back to choicesFor.
  return value && {id: t.id, title: t.title, type: t.schemaType, value, params}
}

/** A template named by a URL (a new doc's `template=`, an intent link), checked as user input (lib/template-resolve). */
export function choiceById(schemas: Schema[], type: string, id: string, params?: Record<string, string>): Choice | undefined {
  const resolved = resolveTemplate(studio.templates ?? [], (t) => {
    const schema = schemaOf(schemas, t)
    return schema && {title: schema.title ?? t, value: schema.initialValues ?? {}}
  }, type, id, params)
  // A language's way to start (B15) opens again from its link, as a config template does.
  return resolved ?? languageChoices(type, schemaOf(schemas, type)).find((c) => c.id === id)
}

/**
 * Open a new document from `choice` as `id`: it exists only here until its first edit
 * (Sanity's way), except a type with an Expectation (D04), which Barkpark builds at once.
 * `extra` (a reference field's search text as the title) goes on top of the template.
 * draftNew and createDoc resolve "$today" in either (lib/today-start): the type's own
 * values are the schema's, Barkpark's too; a template's and `extra` exist only here.
 */
export function startNew(qc: QueryClient, schemas: Schema[], choice: Choice, id: string, extra: Record<string, unknown> = {}): Promise<void> {
  const schema = schemaOf(schemas, choice.type)
  const own = choice.id === choice.type
  const local = {...(own ? {} : choice.value), ...extra}
  const templateInitial = own ? undefined : schema?.initialValues
  if (editorMode(choice.type, schema) !== 'none') return createDoc(qc, choice.type, id, {local, templateInitial})
  draftNew(qc, choice.type, id, {schema: own ? choice.value : undefined, local, templateInitial})
  return Promise.resolve()
}

/**
 * A listed fixed page with no document yet (task-b3f4ccc4f9cfe129): opened as the + button
 * opens its type, through the type's own choice, so its create sends the same body.
 */
export function startFixed(qc: QueryClient, schemas: Schema[], type: string, id: string): Promise<void> {
  return startNew(qc, schemas, choicesFor(schemas, type)[0]!, id)
}
