import {queryOptions, useQuery} from '@tanstack/react-query'
import type {FileAsset} from './files'
import type {ImageMeta} from './image-meta'

/** The media route also returns the URL used by older image fields. */
type FileInfo = FileAsset & ImageMeta & {url?: string}
export const readFileInfo = (ref: string): Promise<FileInfo> =>
  fetch(`/api/media/${encodeURIComponent(ref.replace(/^asset-/, ''))}/info`).then((r) => (r.ok ? (r.json() as Promise<FileInfo>) : Promise.reject(new Error(`file → ${r.status}`))))

/** An asset's name, size and type; for an image also its pixel size and blur placeholder (lib/image-meta.ts). */
export const fileInfoQuery = (ref: string | undefined) =>
  queryOptions({
    queryKey: ['media-info', ref],
    enabled: !!ref,
    staleTime: Infinity,
    // A 404 is an answer (an image field shows a Sanity image id Barkpark has no file for as unknown): no retries.
    retry: (count, err) => !err.message.endsWith(' 404') && count < 3,
    queryFn: () => readFileInfo(ref!),
  })
export const useFileInfo = (ref: string | undefined) => useQuery(fileInfoQuery(ref))
