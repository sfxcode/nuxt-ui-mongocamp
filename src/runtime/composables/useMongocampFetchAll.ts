import { useMongocampClientApi } from '#imports'
import { readJsonKeepingLongs } from '../utils/bigIntJson'
import { fetchAllByCursor } from '../utils/pagedFetch'
import type { FetchAllOptions, FetchAllResult } from '../utils/pagedFetch'
import { headerNumber } from '../utils/paginationHeaders'

const PAGE_TIMEOUT_MS = 60_000

export interface FetchAllDocumentsOptions<T> extends FetchAllOptions<T> {
  /** Lucene filter, as for the document list. */
  filter?: string
  /** Match the wildcards of `filter` without regard to case (server 2.0 matches them case-sensitively otherwise). */
  filterCaseInsensitive?: boolean
  /** Sort keys as the document list takes them (`['name', '-age']`). Without one the server's natural order is used. */
  sort?: string[]
  /** Fields to return; `['_id']` is the cheap way to collect ids. */
  projection?: string[]
}

export interface FetchAllFilesOptions<T> extends FetchAllOptions<T> {
  /** A MongoDB query as JSON text (not Lucene — `GET …/files` ignores Lucene; `listFiles({ lucene })` searches with Lucene). */
  filter?: string
  sort?: string
  projection?: string
}

// one request is bounded by the timeout *and* by the caller's signal
function requestInit(signal: AbortSignal | undefined): RequestInit {
  const timeout = AbortSignal.timeout(PAGE_TIMEOUT_MS)
  // an older browser without AbortSignal.any keeps the timeout; the caller's abort is still honoured between pages
  return { signal: signal && typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : timeout }
}

/**
 * Reads every document of a collection (or of a Lucene filter) page by page, following the server's cursor
 * (`fetchAllByCursor`, server 2.0): every page costs the same, and documents added or removed while reading do not make the
 * others missing or repeated (verified: 25 000 documents read during concurrent inserts, none lost or doubled). The
 * rows are relaxed Extended JSON, as the server sends them — `_id` `{ $oid }`, dates `{ $date }`, integers beyond 2^53
 * `{ $numberLong }`, decimals, date-looking text `{ $string }` (`idOf` / `unwrapExtendedJson` give plain values) — and the
 * total comes from the first page's pagination header (later pages skip the count).
 * Capped at 10 000 rows by default (`maxRows` raises it); see `utils/pagedFetch.ts` for stopping, progress and abort.
 * Every page has its own 60 s timeout.
 */
// Since server 1.8 the module's own components no longer page through a collection (bulk work, copy, export and import run on
// the server), so nothing inside the module calls these two; they stay a public helper for apps that need every row.
export function useMongocampFetchAll() {
  const { documentApi, fileApi } = useMongocampClientApi()

  async function fetchAllDocuments<T = Record<string, unknown>>(collectionName: string, options: FetchAllDocumentsOptions<T> = {}): Promise<FetchAllResult<T>> {
    const { filter, filterCaseInsensitive, sort, projection, ...paging } = options
    // cursor paging (server 2.0): every page costs the same and nothing shifts while reading; only the first page is counted
    return fetchAllByCursor<T>(async (after, pageSize, first) => {
      const response = await documentApi.searchDocumentsRaw({ collectionName, searchRequest: { filter, sort, projection }, after, count: first ? 'exact' : 'none', rowsPerPage: pageSize, extendedJson: 'relaxed', filterCaseInsensitive }, requestInit(options.signal))
      return { rows: await readJsonKeepingLongs<T[]>(response), next: response.raw?.headers.get('x-pagination-next') || undefined, total: headerNumber(response.raw?.headers, 'x-pagination-count-rows') }
    }, paging)
  }

  /** The same for the files of a GridFS bucket (`FileInformation` rows). */
  async function fetchAllFiles<T = Record<string, unknown>>(bucketName: string, options: FetchAllFilesOptions<T> = {}): Promise<FetchAllResult<T>> {
    const { filter, sort, projection, ...paging } = options
    return fetchAllByCursor<T>(async (after, pageSize, first) => {
      const response = await fileApi.listFilesRaw({ bucketName, filter, sort, projection, after, count: first ? 'exact' : 'none', rowsPerPage: pageSize }, requestInit(options.signal))
      return { rows: await readJsonKeepingLongs<T[]>(response), next: response.raw?.headers.get('x-pagination-next') || undefined, total: headerNumber(response.raw?.headers, 'x-pagination-count-rows') }
    }, paging)
  }

  return { fetchAllDocuments, fetchAllFiles }
}
