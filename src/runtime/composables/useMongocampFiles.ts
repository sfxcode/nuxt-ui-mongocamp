import { ref } from 'vue'
import { useI18n, useMongocampClientApi, useRuntimeConfig, useToast } from '#imports'
import type { BucketInformation, FileInformation } from '@sfxcode/nuxt-mongocamp-server'
import { BUCKET_COLLECTION_SUFFIX } from '../utils/collectionProtection'
import { isFilterTooLong, MAX_ENCODED_FILTER_LENGTH } from '../utils/requestLimits'
import { ignoringNotFound } from '../utils/serverError'
import { formatBytes } from '../utils/formatBytes'
import { effectiveRowsPerPage } from '../utils/pagingHeaders'
import { signedLinkUrl } from '../utils/fileLinks'
import type { FileVariant } from '../utils/imageVariants'
import { useMongocampProxyMode } from './useMongocampProxyMode'
import { useMongocampError } from './useMongocampError'

export interface ListFilesOptions {
  /**
   * Server 2.6: a **Lucene** filter (`filename:*report*`, `metadata.contentType:image*`), sent in the body of
   * `POST …/files/search` — no length limit. Takes precedence over `filter`.
   */
  lucene?: string
  /** With `lucene`: wildcards match regardless of case (server 2.0 wildcards are case-sensitive). */
  filterCaseInsensitive?: boolean
  /**
   * A MongoDB query as JSON text (`{"filename":{"$regex":"png","$options":"i"}}`) in the query string of `GET …/files` —
   * **not Lucene**, capped at 6 000 encoded characters. Prefer `lucene`.
   */
  filter?: string
  sort?: string
  projection?: string
  page?: number
  rowsPerPage?: number
}

export interface ListFilesResult {
  files: FileInformation[]
  total: number
  /** The rows per page the server used (`x-pagination-rows-per-page`): fewer than asked under `PAGING_MAX_ROWS` (2.6). */
  rowsPerPage?: number
}

export interface UpdateFileInformationOptions {
  filename?: string
  metadata?: Record<string, unknown>
}

function unwrapId(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (typeof value === 'object' && value !== null && '$oid' in (value as Record<string, unknown>)) {
    return String((value as Record<string, unknown>).$oid)
  }
  return undefined
}

function triggerBrowserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

export function useMongocampFiles() {
  const { t } = useI18n()
  const { describeServerError } = useMongocampError()
  const { fileApi, bucketApi } = useMongocampClientApi()
  const toast = useToast()

  const downloadingFileIds = ref<Set<string>>(new Set())
  const uploading = ref(false)
  const bucketActionInFlight = ref<Set<string>>(new Set())
  const fileActionInFlight = ref<Set<string>>(new Set())

  function isBucketCollection(collectionName: string): boolean {
    return BUCKET_COLLECTION_SUFFIX.test(collectionName)
  }

  function bucketNameFor(collectionName: string): string {
    return collectionName.replace(BUCKET_COLLECTION_SUFFIX, '')
  }

  function fileIdForRow(collectionName: string, row: Record<string, unknown>): string | undefined {
    return collectionName.endsWith('.chunks') ? unwrapId(row.files_id) : unwrapId(row._id)
  }

  async function downloadFile(collectionName: string, fileId: string): Promise<void> {
    const bucketName = bucketNameFor(collectionName)
    downloadingFileIds.value.add(fileId)
    try {
      const info = await fileApi.getFileInformation({ bucketName, fileId })
      const blob = await fileApi.getFile({ bucketName, fileId })
      triggerBrowserDownload(blob, info.filename || fileId)
    }
    catch (e) {
      toast.add({ title: t('nuxtUiMongocamp.bucket.downloadFailedTitle'), description: e instanceof Error ? e.message : t('nuxtUiMongocamp.bucket.downloadFailedFallback'), color: 'error' })
    }
    finally {
      downloadingFileIds.value.delete(fileId)
    }
  }

  async function uploadFile(collectionName: string, file: File): Promise<boolean> {
    const bucketName = bucketNameFor(collectionName)
    uploading.value = true
    try {
      // `fileName` names the file explicitly; 2.8–3.1 read the multipart part's own name as latin1 (`Übersicht` ⇒ `Ãbersicht`,
      // fixed in 3.2), the query parameter always kept it (brain/project/mongocamp-server-2-8-behavior.md)
      await fileApi.insertFile({ bucketName, file, fileName: file.name, metaData: '{}' })
      toast.add({ title: t('nuxtUiMongocamp.bucket.uploadedTitle'), description: t('nuxtUiMongocamp.bucket.uploadedDescription', { fileName: file.name }), color: 'success' })
      return true
    }
    catch (e) {
      // the server's reason, e.g. a file over GRIDFS_UPLOAD_MAX_BYTES (413, server 2.5)
      toast.add({ title: t('nuxtUiMongocamp.bucket.uploadFailedTitle'), description: (await describeServerError(e, 'nuxtUiMongocamp.bucket.uploadFailedFallback')).message, color: 'error' })
      return false
    }
    finally {
      uploading.value = false
    }
  }

  /** The file's bytes without triggering a download (preview); errors are left to the caller. */
  /** The information of one file (server 2.11: what a file reference of a declared collection points at); 404 rejects. */
  async function getFileInformation(bucketName: string, fileId: string): Promise<FileInformation> {
    return fileApi.getFileInformation({ bucketName, fileId })
  }

  /**
   * Server 2.11: a signed, expiring link that downloads the file without signing in (`expiresIn` seconds or a duration such
   * as `'2h'`; default 1 h, at most the server's `FILE_LINK_MAX_DURATION` — longer is a 400). Read grant of the bucket.
   * `url` is absolute: the server's address (proxy mode: this app's proxy route, whose guard must let `/files/signed/`
   * through for others to open it) after the page's origin when that address is relative.
   */
  async function createFileLink(bucketName: string, fileId: string, options: { expiresIn?: number | string } = {}): Promise<{ url: string, expiresAt: Date, token: string }> {
    const link = await fileApi.createFileLink({ bucketName, fileId, fileLinkRequest: options.expiresIn !== undefined ? { expiresIn: options.expiresIn } : {} })
    const config = useRuntimeConfig()
    const base = useMongocampProxyMode()
      ? (config.public.nuxtUiMongocampOptions?.serverProxyPath ?? '/api/_mongocamp')
      : (config.public.mongocamp as { url?: string } | undefined)?.url
    const origin = typeof window === 'undefined' ? 'http://localhost' : window.location.origin
    return { url: signedLinkUrl(link.url, base, origin), expiresAt: new Date(link.expiresAt), token: link.token }
  }

  /** Server 2.11: a new salt for the bucket's links — every link issued before answers 403. Write grant of the bucket. */
  async function revokeFileLinks(bucketName: string): Promise<void> {
    await bucketApi.revokeFileLinks({ bucketName })
  }

  /**
   * The file's content (no download). Server 2.11: `variant` asks an image variant of a declared bucket with variants
   * (`{ preset: 'thumb' }` or `w`/`h`/`fit`/`format`) — 501 without `sharp` on the server, 400 for one the bucket does not
   * declare, 415 for a file that is no image (`utils/imageVariants.ts` `variantFailure`).
   */
  async function fetchFileBlob(bucketName: string, fileId: string, variant?: FileVariant): Promise<Blob> {
    return fileApi.getFile({ bucketName, fileId, ...(variant ?? {}) })
  }

  /**
   * Uploads several files one after the other (no toast per file); a failure never stops the rest.
   * `onProgress` fires before each file and after it finished.
   */
  async function uploadFiles(
    bucketName: string,
    files: File[],
    // `maxBytes`: the server's upload limit (2.6 `gridfsUploadMaxBytes`, `useMongocampLimits`) — a larger file is refused
    // here without sending it
    options: { signal?: AbortSignal, onProgress?: (done: number, total: number, current?: string) => void, maxBytes?: number } = {},
  ): Promise<{ uploaded: string[], failed: { name: string, message: string }[], aborted: boolean }> {
    const uploaded: string[] = []
    const failed: { name: string, message: string }[] = []
    let aborted = false
    uploading.value = true
    try {
      for (const [index, file] of files.entries()) {
        if (options.signal?.aborted) {
          aborted = true
          break
        }
        options.onProgress?.(index, files.length, file.name)
        if (options.maxBytes !== undefined && file.size > options.maxBytes) {
          failed.push({ name: file.name, message: t('nuxtUiMongocamp.bucket.fileOverLimit', { max: formatBytes(options.maxBytes) }) })
          continue
        }
        try {
          // `fileName` must stay (see uploadFile): it is the only way a non-ASCII name arrives intact
          await fileApi.insertFile({ bucketName, file, fileName: file.name, metaData: '{}' })
          uploaded.push(file.name)
        }
        catch (e) {
          failed.push({ name: file.name, message: (await describeServerError(e, 'nuxtUiMongocamp.bucket.uploadFailedFallback')).message })
        }
      }
      options.onProgress?.(uploaded.length + failed.length, files.length)
    }
    finally {
      uploading.value = false
    }
    return { uploaded, failed, aborted }
  }

  async function listFiles(bucketName: string, options: ListFilesOptions = {}): Promise<ListFilesResult> {
    const split = (text: string | undefined) => (text ? text.split(',').map(part => part.trim()).filter(Boolean) : undefined)
    if (options.lucene !== undefined) {
      const res = await fileApi.searchFilesRaw({
        bucketName,
        searchRequest: { filter: options.lucene || undefined, sort: split(options.sort), projection: split(options.projection) },
        page: options.page,
        rowsPerPage: options.rowsPerPage,
        ...(options.lucene && options.filterCaseInsensitive ? { filterCaseInsensitive: true } : {}),
      })
      return { files: await res.value(), ...pageHeaders(res.raw.headers, options.rowsPerPage) }
    }
    // a too-long query string would only come back as an opaque network failure (the server's 414 has no CORS headers)
    if (isFilterTooLong(options.filter)) {
      throw new Error(t('nuxtUiMongocamp.bucket.filterTooLong', { max: MAX_ENCODED_FILTER_LENGTH }))
    }
    const res = await fileApi.listFilesRaw({
      bucketName,
      filter: options.filter,
      sort: options.sort,
      projection: options.projection,
      page: options.page,
      rowsPerPage: options.rowsPerPage,
    })
    return { files: await res.value(), ...pageHeaders(res.raw.headers, options.rowsPerPage) }
  }

  function pageHeaders(headers: Headers, requested: number | undefined): { total: number, rowsPerPage?: number } {
    const total = +(headers.get('x-pagination-count-rows') ?? 0)
    return requested === undefined ? { total } : { total, rowsPerPage: effectiveRowsPerPage(headers, requested) }
  }

  async function deleteFile(bucketName: string, fileId: string): Promise<boolean> {
    fileActionInFlight.value.add(fileId)
    try {
      // a file that is already gone (server 2.0: 404) counts as deleted, so the list is reloaded instead of keeping a stale row
      const result = await ignoringNotFound(() => fileApi.deleteFile({ bucketName, fileId }))
      toast.add({ title: t('nuxtUiMongocamp.bucket.deletedTitle'), description: t('nuxtUiMongocamp.bucket.deletedDescription'), color: 'success' })
      return result ? result.wasAcknowledged : true
    }
    catch (e) {
      toast.add({ title: t('nuxtUiMongocamp.bucket.deleteFailedTitle'), description: e instanceof Error ? e.message : t('nuxtUiMongocamp.bucket.deleteFailedFallback'), color: 'error' })
      return false
    }
    finally {
      fileActionInFlight.value.delete(fileId)
    }
  }

  async function updateFileInformation(bucketName: string, fileId: string, options: UpdateFileInformationOptions): Promise<boolean> {
    fileActionInFlight.value.add(fileId)
    try {
      const result = await fileApi.updateFileInformation({
        bucketName,
        fileId,
        updateFileInformationRequest: { filename: options.filename, metadata: options.metadata },
      })
      toast.add({ title: t('nuxtUiMongocamp.bucket.updatedTitle'), description: t('nuxtUiMongocamp.bucket.updatedDescription'), color: 'success' })
      return result.wasAcknowledged
    }
    catch (e) {
      toast.add({ title: t('nuxtUiMongocamp.bucket.updateFailedTitle'), description: e instanceof Error ? e.message : t('nuxtUiMongocamp.bucket.updateFailedFallback'), color: 'error' })
      return false
    }
    finally {
      fileActionInFlight.value.delete(fileId)
    }
  }

  async function listBuckets(): Promise<string[]> {
    return bucketApi.listBuckets()
  }

  async function getBucketInfo(bucketName: string): Promise<BucketInformation> {
    return bucketApi.getBucket({ bucketName })
  }

  async function clearBucket(bucketName: string): Promise<boolean> {
    bucketActionInFlight.value.add(bucketName)
    try {
      const result = await ignoringNotFound(() => bucketApi.clearBucket({ bucketName }))
      toast.add({ title: t('nuxtUiMongocamp.bucket.bucketClearedTitle'), description: t('nuxtUiMongocamp.bucket.bucketClearedDescription', { bucketName }), color: 'success' })
      return result ? result.value : true
    }
    catch (e) {
      toast.add({ title: t('nuxtUiMongocamp.bucket.clearFailedTitle'), description: e instanceof Error ? e.message : t('nuxtUiMongocamp.bucket.clearFailedFallback', { bucketName }), color: 'error' })
      return false
    }
    finally {
      bucketActionInFlight.value.delete(bucketName)
    }
  }

  async function deleteBucket(bucketName: string): Promise<boolean> {
    bucketActionInFlight.value.add(bucketName)
    try {
      const result = await ignoringNotFound(() => bucketApi.deleteBucket({ bucketName }))
      toast.add({ title: t('nuxtUiMongocamp.bucket.bucketDeletedTitle'), description: t('nuxtUiMongocamp.bucket.bucketDeletedDescription', { bucketName }), color: 'success' })
      return result ? result.value : true
    }
    catch (e) {
      toast.add({ title: t('nuxtUiMongocamp.bucket.deleteFailedTitle'), description: e instanceof Error ? e.message : t('nuxtUiMongocamp.bucket.deleteFailedBucketFallback', { bucketName }), color: 'error' })
      return false
    }
    finally {
      bucketActionInFlight.value.delete(bucketName)
    }
  }

  return {
    isBucketCollection,
    bucketNameFor,
    fileIdForRow,
    downloadingFileIds,
    uploading,
    downloadFile,
    uploadFile,
    uploadFiles,
    fetchFileBlob,
    getFileInformation,
    createFileLink,
    revokeFileLinks,
    bucketActionInFlight,
    fileActionInFlight,
    listFiles,
    deleteFile,
    updateFileInformation,
    listBuckets,
    getBucketInfo,
    clearBucket,
    deleteBucket,
  }
}
