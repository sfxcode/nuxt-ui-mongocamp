import { useMongocampClientApi } from '#imports'
import { mapIndexUsage, mapStorage } from '../utils/collectionStats'
import type { CollectionStorage, IndexUsage } from '../utils/collectionStats'

export type { CollectionStorage, IndexUsage } from '../utils/collectionStats'

const REQUEST_TIMEOUT_MS = 15000

/**
 * Typed storage and index-usage numbers of one collection. Both come from the server with a 15 s limit; neither shows
 * the database's host, namespace or an index spec.
 */
export function useMongocampCollectionStats() {
  const { collectionApi, indexApi } = useMongocampClientApi()

  /** From `getCollectionInformation`: document count, sizes in bytes, number and size of the indexes. */
  async function getStorage(collection: string): Promise<CollectionStorage> {
    const status = await collectionApi.getCollectionInformation({ collectionName: collection }, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
    return mapStorage(status)
  }

  /**
   * From `GET …/index/stats` (server 2.0): how often each index was used since the server counted. The aggregation stage
   * `$indexStats` is refused by a stock 2.0 server (`AGGREGATION_STAGES_DENIED`); this route gives the same numbers without the
   * database server's address.
   */
  async function getIndexUsage(collection: string): Promise<IndexUsage[]> {
    const rows = await indexApi.indexStats({ collectionName: collection }, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
    return mapIndexUsage(rows as unknown as Array<Record<string, unknown>>)
  }

  return { getStorage, getIndexUsage }
}
