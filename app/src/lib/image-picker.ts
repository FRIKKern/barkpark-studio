import {accepts} from './files.ts'

// The image picker ("Select") lists only images the field's options.accept takes, as
// Sanity's image source does and as the file picker here already does (routes/api/media/files.ts).

/** Images per picker page. Barkpark answers 100 full records in ~220 ms, 200 in ~500. */
export const IMAGE_PAGE = 100

/**
 * The field's accept as Barkpark's mime list, when every rule names a type. None when a rule
 * is 'image/*' (type=image already says it) or an extension (".png"), which Barkpark can't judge.
 */
export const imageMimeList = (accept?: string): string | undefined => {
  const rules = (accept ?? '').split(',').map((r) => r.trim().toLowerCase()).filter(Boolean)
  if (!rules.length || rules.includes('image/*')) return undefined
  return rules.every((r) => /^[a-z0-9!#$&^_.+-]+\/(\*|[a-z0-9!#$&^_.+-]+)$/.test(r)) ? rules.join(',') : undefined
}

/** Barkpark's list of the dataset's images a field with this accept may pick, a page from offset. */
export const imagePickerPath = (dataset: string, accept: string | undefined, offset: number): string => {
  const mime = imageMimeList(accept)
  return `/v1/media/${dataset}?type=image&limit=${IMAGE_PAGE}&offset=${offset}${mime ? `&mime=${encodeURIComponent(mime)}` : ''}`
}

const EXT_TYPE: Record<string, string> = {jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', tif: 'image/tiff'}

/**
 * Does the picker show this image? One the accept list takes. Barkpark sent only images, so
 * one with no mime type is judged by its extension (b.jpg as image/jpeg), else as some image.
 */
export const pickerShows = (accept: string | undefined, image: {name: string; mimeType?: string}): boolean => {
  const ext = /\.([a-z0-9]+)$/i.exec(image.name)?.[1]?.toLowerCase()
  const type = image.mimeType || (ext ? (EXT_TYPE[ext] ?? `image/${ext}`) : 'image/')
  return accepts(accept, {name: image.name, type})
}
