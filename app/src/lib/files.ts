// J54, Sanity's file field: which files a field accepts (its `options.accept`,
// the <input accept> grammar), and how sizes and types read (Sanity's wording).

/** Does a file match an accept list ("application/pdf", ".pdf", "image/*", comma separated)? None given: anything. */
export function accepts(accept: string | undefined, file: {name: string; type: string}): boolean {
  const rules = (accept ?? '').split(',').map((r) => r.trim().toLowerCase()).filter(Boolean)
  if (!rules.length) return true
  const name = file.name.toLowerCase()
  const type = file.type.toLowerCase()
  return rules.some((r) => (r.startsWith('.') ? name.endsWith(r) : r.endsWith('/*') ? type.startsWith(r.slice(0, -1)) : type === r))
}

/**
 * While a file is dragged the browser shows its type, not its name: an
 * extension rule (".pdf") can't be judged yet, so it counts as a maybe.
 */
export function mayAccept(accept: string | undefined, type: string): boolean {
  const rules = (accept ?? '').split(',').map((r) => r.trim()).filter(Boolean)
  return !type || !rules.length || rules.some((r) => r.startsWith('.')) || accepts(accept, {name: '', type})
}

/** One entry of the file field's options menu, or a rule between groups ({act: 'rule'}). */
export type FileMenuItem = {act: 'upload' | 'select' | 'open' | 'download' | 'copy' | 'clear'; label: string; disabled?: boolean; danger?: boolean} | {act: 'rule'}

/**
 * The file field's options menu, Sanity's order: Upload | Select, Open in new tab, Download,
 * Copy URL | Clear field. Open shows the file itself (a PDF in the browser's viewer), as
 * Download saves it; both, and Copy URL, need the file's URL. Read only: what changes the
 * value is off, what only reads the file stays on.
 */
export function fileMenu(readOnly: boolean, hasUrl: boolean): FileMenuItem[] {
  const reads: FileMenuItem[] = hasUrl
    ? [
        {act: 'open', label: 'Open in new tab'},
        {act: 'download', label: 'Download'},
        {act: 'copy', label: 'Copy URL'},
      ]
    : []
  return [
    {act: 'upload', label: 'Upload', disabled: readOnly},
    {act: 'rule'},
    {act: 'select', label: 'Select', disabled: readOnly},
    ...reads,
    {act: 'rule'},
    {act: 'clear', label: 'Clear field', disabled: readOnly, danger: true},
  ]
}

/** A file in the media library, as a file field shows and picks it. */
export type FileAsset = {id: string; name: string; size: number; mimeType: string; createdAt: string}

// Norwegian decimals take a comma ("2,37"); English keeps Sanity's toFixed text.
const decimals: Record<string, Intl.NumberFormat> = {}
const decimal = (n: number, min: number, max: number) => (decimals[`${min} ${max}`] ??= new Intl.NumberFormat('nb-NO', {minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: false})).format(n)

/** The field row's size: "99 Bytes", "2.37 MB" (Sanity's formatBytes, 1024-based); nb "2,37 MB". */
export function formatBytes(bytes: number, locale: 'en' | 'nb-NO' = 'en'): string {
  if (!bytes) return '0 Bytes'
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), sizes.length - 1)
  const n = parseFloat((bytes / 1024 ** i).toFixed(2))
  return `${locale === 'nb-NO' ? decimal(n, 0, 2) : n} ${sizes[i]}`
}

/** Media's sizes, as LiveView's: binary units, one decimal ("9.4 KB"; nb "9,4 KB"), and bytes under a kilobyte ("31 B"). */
export function mediaBytes(bytes: number, locale: 'en' | 'nb-NO' = 'en'): string {
  if (bytes < 1024) return `${bytes} B`
  const [n, unit] = bytes >= 1024 * 1024 ? [bytes / 1024 / 1024, 'MB'] : [bytes / 1024, 'KB']
  return `${locale === 'nb-NO' ? decimal(n, 1, 1) : n.toFixed(1)} ${unit}`
}

/** The picker's size column: "99 byte", "2.48 MB" (Sanity's getHumanFriendlyBytes, 1000-based, Intl units; B01: in the Studio's language). */
export function humanBytes(bytes: number, locale: 'en' | 'nb-NO' = 'en'): string {
  const [n, unit] = bytes < 1e3 ? [bytes, 'byte'] : bytes < 1e6 ? [bytes / 1e3, 'kilobyte'] : bytes < 1e9 ? [bytes / 1e6, 'megabyte'] : [bytes / 1e9, 'gigabyte']
  const tag = locale === 'nb-NO' ? 'nb-NO' : 'en-US'
  return (unitFormats[`${tag} ${unit}`] ??= new Intl.NumberFormat(tag, {style: 'unit', unit, unitDisplay: 'short', maximumFractionDigits: 2})).format(n)
}

const MIME: Record<string, string> = {
  'application/pdf': 'PDF Document',
  'text/plain': 'Text',
  'text/markdown': 'Markdown',
  'text/csv': 'CSV',
  'application/zip': 'ZIP Archive',
  'application/xml': 'XML Document',
  'text/xml': 'XML Document',
  'application/octet-stream': 'Binary',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'Excel Spreadsheet',
  'application/vnd.ms-excel': 'Excel Spreadsheet',
  'image/png': 'PNG Image',
  'image/jpeg': 'JPEG Image',
  'video/webm': 'WebM Video',
  'video/mp4': 'MP4 Video',
}
/** The picker's type column: "PDF Document", "Text"; otherwise the subtype, capitalised (Sanity's formatMimeType). */
export function mimeTitle(mime: string | undefined): string {
  if (!mime) return ''
  if (MIME[mime]) return MIME[mime]
  const part = mime.replace('x-', '').split('/')[1] ?? mime
  return part.charAt(0).toUpperCase() + part.slice(1)
}

/** "just now", "1 minute ago", "23 hours ago", for the picker's date column (Sanity's; B01: "for 1 minutt siden" in Norwegian). */
export function ago(iso: string, now = Date.now(), locale: 'en' | 'nb-NO' = 'en'): string {
  const s = Math.round((now - new Date(iso).getTime()) / 1000)
  if (s < 60) return locale === 'nb-NO' ? 'akkurat nå' : 'just now'
  const tag = locale === 'nb-NO' ? 'nb' : 'en'
  const rtf = (longRtf[tag] ??= new Intl.RelativeTimeFormat(tag, {numeric: 'auto'}))
  for (const [unit, size] of [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]] as const)
    if (Math.abs(s) >= size) return rtf.format(-Math.floor(s / size), unit)
  return rtf.format(-s, 'second')
}

// Formatters are costly to build: one per locale (and unit), kept.
const unitFormats: Record<string, Intl.NumberFormat> = {}
const longRtf: Record<string, Intl.RelativeTimeFormat> = {}
