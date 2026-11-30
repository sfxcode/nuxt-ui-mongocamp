import { useMongocampClientApi } from '#imports'
import { isNotFound } from '../utils/serverError'

const REQUEST_TIMEOUT_MS = 15_000

/** `restored`: the mark is gone. `notDeleted`: nothing to restore — restored by someone else already, or the document is gone. */
export type RestoreOutcome = 'restored' | 'notDeleted'

/**
 * Soft-deleted documents of a declared collection (server 2.3, `softDelete`): a delete only marks them, `restoreDocument`
 * removes the mark (`POST …/documents/{id}/restore`, write grant). The server answers 404 for a document that is not
 * deleted (or does not exist), which is an outcome here, not an error; anything else rejects.
 */
export function useMongocampSoftDelete() {
  const { documentApi } = useMongocampClientApi()

  async function restoreDocument(collection: string, documentId: string): Promise<RestoreOutcome> {
    try {
      await documentApi.restoreDocument({ collectionName: collection, documentId }, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
      return 'restored'
    }
    catch (error) {
      if (isNotFound(error)) return 'notDeleted'
      throw error
    }
  }

  return { restoreDocument }
}
