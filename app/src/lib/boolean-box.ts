// What a boolean field's box shows, after Sanity's BooleanInput: the switch (or a checkbox, with
// options.layout 'checkbox'), the title with the description under it inside the box, and the
// validation mark and presence on its right. An unset value is neither on nor off: Sanity draws
// it indeterminate in both layouts. Fields.tsx draws the box from this.

export type BooleanBox = {
  layout: 'switch' | 'checkbox'
  /** On only for a stored true; an unset value is drawn off and indeterminate. */
  checked: boolean
  indeterminate: boolean
  /** The schema description, drawn under the title inside the box; undefined = none (as fieldAria reads it). */
  description: string | undefined
}

export function booleanBox(field: {description?: unknown; options?: unknown}, value: unknown): BooleanBox {
  const options = field.options && typeof field.options === 'object' && !Array.isArray(field.options) ? (field.options as {layout?: unknown}) : {}
  return {
    layout: options.layout === 'checkbox' ? 'checkbox' : 'switch',
    checked: value === true,
    indeterminate: value === undefined || value === null,
    description: typeof field.description === 'string' && field.description ? field.description : undefined,
  }
}
