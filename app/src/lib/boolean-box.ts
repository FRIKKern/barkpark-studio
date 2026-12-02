// What a boolean field's box shows, as Sanity's BooleanInput: the switch (or `options.layout:
// 'checkbox'`), drawn indeterminate while the value is unset, beside the title with the
// schema description under it. Fields.tsx draws the box from this; the problem mark, presence
// and a custom input come from the same parts every other field uses.

export type BooleanBox = {layout: 'switch' | 'checkbox'; indeterminate: boolean; description?: string}

export function booleanBox(field: {options?: unknown; description?: unknown}, value: unknown): BooleanBox {
  const options = field.options && typeof field.options === 'object' && !Array.isArray(field.options) ? (field.options as {layout?: unknown}) : {}
  const description = typeof field.description === 'string' && field.description.trim() ? field.description : undefined
  return {layout: options.layout === 'checkbox' ? 'checkbox' : 'switch', indeterminate: value === undefined || value === null, ...(description ? {description} : {})}
}
