import { useMongocampClientApi } from '#imports'

const REQUEST_TIMEOUT_MS = 15_000

export type DraftAction = 'publish' | 'unpublish' | 'discardDraft'

/**
 * The drafts workflow of a declared collection (server 2.11, `drafts`), write grant (and the collection's update rule):
 * - `publish`: the working copy becomes the published state (validated like a write; sets `_status`, `publishedAt`,
 *   `publishedBy`); also for a document that was never published. Publishing again is harmless.
 * - `unpublish`: the document becomes a draft again — readers no longer see it.
 * - `discardDraft`: drops the pending changes of a published document; 400 when it has none.
 * Each is audited (`publish` / `unpublish` / `discardDraft`). A collection without drafts answers 400, a missing document
 * 404 — they reject like any request (`useMongocampError().describeServerError` shows the server's text).
 */
export function useMongocampDrafts() {
  const { documentApi } = useMongocampClientApi()
  const init = () => ({ signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })

  async function publish(collection: string, documentId: string): Promise<void> {
    await documentApi.publishDocument({ collectionName: collection, documentId }, init())
  }

  async function unpublish(collection: string, documentId: string): Promise<void> {
    await documentApi.unpublishDocument({ collectionName: collection, documentId }, init())
  }

  async function discardDraft(collection: string, documentId: string): Promise<void> {
    await documentApi.discardDocumentDraft({ collectionName: collection, documentId }, init())
  }

  /** One of the three by name — for a UI that lists them. */
  function run(action: DraftAction, collection: string, documentId: string): Promise<void> {
    if (action === 'publish') return publish(collection, documentId)
    if (action === 'unpublish') return unpublish(collection, documentId)
    return discardDraft(collection, documentId)
  }

  return { publish, unpublish, discardDraft, run }
}
