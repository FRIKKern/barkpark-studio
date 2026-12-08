import type {T} from './i18n'

/** Plain text or a message to translate with the locale of the component that displays it. */
export type LocalizedMessage = string | ((t: T) => string)

export const messageText = (message: LocalizedMessage, t: T) => typeof message === 'function' ? message(t) : message
