import type {T} from './i18n'

// J65: a plugin tool that throws while rendering keeps to its own boundary, as Sanity's
// active tool does: the navbar stays, the card names the tool, and Retry or another
// tool starts it afresh.

/** The tool boundary's state: the tool on screen and what it threw (null: nothing). */
export type ToolCrash = {tool: string; crash: {error: unknown} | null}

/** The card's heading: the tool's title as the navbar shows it, its name when it has none. */
export const toolCrashHeading = (t: T, tool: {name: string; title?: string}) => t('The {tool} tool crashed', {tool: tool.title || tool.name})

/** The boundary keyed by tool name: the same tool keeps its crash; moving to another tool clears it. */
export const crashFor = (state: ToolCrash, tool: string): ToolCrash => (state.tool === tool ? state : {tool, crash: null})
