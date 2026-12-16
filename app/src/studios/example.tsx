import {defineStudio} from '../lib/plugins'

// A customer's studio config, built with STUDIO_CONFIG=example (docs/DEPLOY.md). It replaces
// src/studio.config.tsx whole: nothing of the demo config's (its tools, templates, structure
// items, rules) is in this build. Same shape (lib/plugins.ts); copy it for a customer of your own.

export default defineStudio({
  title: import.meta.env.VITE_STUDIO_TITLE || 'Example Studio',
  templates: [{id: 'arrangement-today', title: 'Arrangement today', schemaType: 'arrangement', value: () => ({date: new Date().toISOString().slice(0, 10)})}],
  document: {
    // Studio only, as the demo's: API writes skip them.
    validation: (type) => (type === 'arrangement' ? [{path: 'title', validate: (v) => (typeof v === 'string' && v.trim() ? true : 'An arrangement needs a title')}] : []),
  },
})
