import type {T} from './i18n'

/** A media folder's name as shown: one with no title reads in the studio's language. */
export const folderTitle = (c: {title?: string}, t: T): string => c.title || t('Untitled folder')
