// A text area's height in lines, after Sanity's TextInput: the schema's `rows` when it is a
// positive whole number, else 10 for text (Sanity's default). Barkpark's markdown keeps its 5.
// Fields.tsx sizes the text and markdown inputs from this.

export function textRows(field: {type?: unknown; rows?: unknown}): number {
  const rows = field.rows
  if (typeof rows === 'number' && Number.isInteger(rows) && rows > 0) return rows
  return field.type === 'markdown' ? 5 : 10
}
