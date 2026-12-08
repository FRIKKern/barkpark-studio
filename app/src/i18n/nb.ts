import access from './nb/access'
import barkifacts from './nb/barkifacts'
import barkpark from './nb/barkpark'
import bulk from './nb/bulk'
import dashboard from './nb/dashboard'
import document from './nb/document'
import fields from './nb/fields'
import media from './nb/media'
import members from './nb/members'
import presentation from './nb/presentation'
import search from './nb/search'
import structure from './nb/structure'
import tasks from './nb/tasks'
import translations from './nb/translations'

// B01: the Studio's Norwegian, keyed by the English in the code (lib/i18n.tsx).
// Sources: Barkpark's own Studio (api/priv/gettext/nb_NO) wins wherever it has the
// string (nb/barkpark.ts, spread last), then Sanity's nb-NO pack (@sanity/locale-nb-no,
// MIT) where our English is Sanity's, then ours.
export const NB: Record<string, string> = {...structure, ...document, ...fields, ...search, ...media, ...presentation, ...tasks, ...translations, ...dashboard, ...bulk, ...access, ...members, ...barkifacts, ...barkpark}
