import type {T} from './i18n'

// B08: files picked with the Media tool's Upload button or dropped on its browse area go up
// one at a time. With a collection open each new asset joins it, as Sanity's media browser
// files an upload where it is; without this an upload inside a collection showed only under
// All media. One failed file is noted and the rest go on; the tool says it all in one toast.

type Failure = {name: string; reason: string}
export type BatchResult = {of: number; uploaded: string[]; failed: Failure[]; unfiled: Failure[]}

export type BatchDeps<F extends {name: string}> = {
  /** The open collection's id, if one is open. */
  collection?: string
  /** lib/upload.ts uploadFile, bound to its progress and signal: answers `asset-<id>`. */
  uploadFile: (file: F) => Promise<string>
  /** lib/media-library.ts setMember. */
  setMember: (d: {data: {collection: string; asset: string; member: boolean}}) => Promise<unknown>
  onProgress?: (done: number, of: number) => void
  /** What a failure says (the tool reads Barkpark's refusal from it). */
  reason?: (e: unknown) => string
}

/** The asset id in an upload's ref (`asset-<id>`), as the library names it. */
export const assetIdOf = (ref: string) => ref.replace(/^asset-/, '')

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

export async function uploadBatch<F extends {name: string}>(files: readonly F[], deps: BatchDeps<F>): Promise<BatchResult> {
  const reason = deps.reason ?? messageOf
  const result: BatchResult = {of: files.length, uploaded: [], failed: [], unfiled: []}
  let done = 0
  for (const file of files) {
    try {
      const asset = assetIdOf(await deps.uploadFile(file))
      result.uploaded.push(asset)
      if (deps.collection)
        await deps.setMember({data: {collection: deps.collection, asset, member: true}}).catch((e: unknown) => {
          result.unfiled.push({name: file.name, reason: reason(e)})
        })
    } catch (e) {
      result.failed.push({name: file.name, reason: reason(e)})
    }
    deps.onProgress?.(++done, files.length)
  }
  return result
}

/** The batch's one toast: what went up and where, then each file that did not, and why. */
export function batchToast(r: BatchResult, t: T, collection?: string): {tone?: 'critical'; title: string; description?: string} {
  const count = r.uploaded.length
  const problems = [
    ...r.failed.map((f) => `${t('Could not upload {name}', {name: f.name})}: ${f.reason}`),
    ...r.unfiled.map((f) => `${t('Could not add {name} to {collection}', {name: f.name, collection: collection ?? ''})}: ${f.reason}`),
  ]
  const title = r.failed.length
    ? t('Uploaded {done} of {of} files', {done: count, of: r.of})
    : collection
      ? count === 1
        ? t('Uploaded 1 file to {collection}', {collection})
        : t('Uploaded {count} files to {collection}', {count, collection})
      : count === 1
        ? t('Uploaded 1 file')
        : t('Uploaded {count} files', {count})
  return problems.length ? {tone: 'critical', title, description: problems.join(' ')} : {title}
}
