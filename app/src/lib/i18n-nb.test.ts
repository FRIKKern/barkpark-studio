import {test} from 'node:test'
import assert from 'node:assert/strict'
import structure from '../i18n/nb/structure.ts'
import presentation from '../i18n/nb/presentation.ts'
import fields from '../i18n/nb/fields.ts'
import access from '../i18n/nb/access.ts'
import barkifacts from '../i18n/nb/barkifacts.ts'
import barkpark from '../i18n/nb/barkpark.ts'
import bulk from '../i18n/nb/bulk.ts'
import dashboard from '../i18n/nb/dashboard.ts'
import document from '../i18n/nb/document.ts'
import media from '../i18n/nb/media.ts'
import members from '../i18n/nb/members.ts'
import search from '../i18n/nb/search.ts'
import tasks from '../i18n/nb/tasks.ts'
import translations from '../i18n/nb/translations.ts'

// i18n/nb.ts's merge, in its order (a later file wins a key).
const NB: Record<string, string> = {...structure, ...document, ...fields, ...search, ...media, ...presentation, ...tasks, ...translations, ...dashboard, ...bulk, ...access, ...members, ...barkifacts, ...barkpark}

// B01: the navbar's tool names in an nb-NO workspace read as LiveView's (Struktur, not Structure).
test('nb-NO tool names', () => {
  assert.equal(structure.Structure, 'Struktur')
  assert.equal(structure.Media, 'Medier')
  assert.equal(presentation.Presentation, 'Presentasjon')
})

// One English text, two Norwegian ones (Sanity's): a key's context before \u0004 is never shown.
test('nb-NO: the change bar says Se endringer, the History tab Gjennomgå endringer', () => {
  assert.equal(fields['change bar\u0004Review changes'], 'Se endringer')
  assert.equal(fields['Review changes'], 'Gjennomgå endringer')
})

// The date picker reads as Sanity's calendar: capital month names, three-letter days without a dot.
test("nb-NO: the date picker's month and day names are Sanity's", () => {
  assert.equal(fields['calendar month\u0004March'], 'Mars')
  assert.equal(fields['calendar month\u0004December'], 'Desember')
  assert.equal(fields['calendar day\u0004Mon'], 'Man')
  assert.equal(fields['calendar day\u0004Sun'], 'Søn')
})

// Diagnostics' browser row is the network (Tilkoblet); the Members widget's dot is a person signed in (Pålogget).
test('nb-NO: Online reads Tilkoblet in Diagnostics, Pålogget on a member', () => {
  assert.equal(NB['Online'], 'Tilkoblet')
  assert.equal(NB['member\u0004Online'], 'Pålogget')
})

test('Barkifacts labels and revision variables have Norwegian strings', () => {
  assert.equal(NB['New Barkifact'], 'Ny Barkifact')
  assert.equal(NB['Version history'], 'Versjonshistorikk')
  assert.equal(NB['Revision {rev}'], 'Revisjon {rev}')
  assert.equal(NB['Preview of {title}'], 'Forhåndsvisning av {title}')
})
