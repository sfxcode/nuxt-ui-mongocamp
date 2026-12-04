import { useMongocampClientApi } from '#imports'
import { filterCallOptions } from '../utils/caseInsensitive'
import type { FilterCallOptions } from '../utils/caseInsensitive'

export interface BulkUpdateByFilterResult {
  matched: number
  modified: number
}

/**
 * Count, delete and update by the **Lucene filter** of the list — one request each (server 1.7.0): no ids are collected,
 * and the filter always goes in the request body (count since 2.2, delete/update as `$lucene` since 3.0), so it has no length limit;
 * so there is no cap, no id snapshot and nothing to chunk. An empty filter would touch the whole collection, which the
 * server only does with `matchAll=true`; it is sent exactly when the filter is empty, so the caller's own confirmation
 * (the typed collection name) is what guards that case. The last argument is an `AbortSignal` or
 * `{ signal, filterCaseInsensitive }` (server 2.0: wildcards match case-sensitively unless that flag is set). A filter the server cannot parse is answered 400 (nothing changes).
 */
export function useMongocampBulkByFilter() {
  const { documentApi } = useMongocampClientApi()

  const clean = (filter?: string): string | undefined => (filter && filter.trim() !== '' ? filter : undefined)

  /** How many documents match (`POST .../documents/count`, server 2.2: the filter in the body, so any length). */
  async function countDocuments(collectionName: string, filter?: string, options?: AbortSignal | FilterCallOptions): Promise<number> {
    const { signal, filterCaseInsensitive } = filterCallOptions(options)
    const response = await documentApi.countDocumentsByBody({ collectionName, countRequest: { filter: clean(filter) }, filterCaseInsensitive }, signal ? { signal } : undefined)
    return response.count
  }

  /** Deletes every document the filter matches; resolves with the server's `deletedCount`. */
  async function deleteByFilter(collectionName: string, filter?: string, options?: AbortSignal | FilterCallOptions): Promise<number> {
    const { signal, filterCaseInsensitive } = filterCallOptions(options)
    const lucene = clean(filter)
    // server 3.0: the filter is the body (`{ $lucene }`, any length); never also in the query (a filter in both places is a 400)
    const response = await documentApi.deleteMany(
      { collectionName, requestBody: lucene === undefined ? {} : { $lucene: lucene }, matchAll: lucene === undefined ? true : undefined, filterCaseInsensitive },
      signal ? { signal } : undefined,
    )
    return response.deletedCount
  }

  /** Sets the given fields on every document the filter matches (`$set` semantics of `updateMany`). */
  async function updateByFilter(collectionName: string, filter: string | undefined, document: Record<string, unknown>, options?: AbortSignal | FilterCallOptions): Promise<BulkUpdateByFilterResult> {
    const { signal, filterCaseInsensitive } = filterCallOptions(options)
    const lucene = clean(filter)
    const response = await documentApi.updateMany(
      {
        collectionName,
        // the generated type says string values only; the server takes any JSON value
        // server 3.0: the filter of the update body as `{ $lucene }` (any length), not the query
        updateRequest: { filter: lucene === undefined ? {} : { $lucene: lucene }, document: document as { [key: string]: string } },
        matchAll: lucene === undefined ? true : undefined,
        filterCaseInsensitive,
      },
      signal ? { signal } : undefined,
    )
    return { matched: response.matchedCount, modified: response.modifiedCount }
  }

  return { countDocuments, deleteByFilter, updateByFilter }
}
