import { useMongocampClientApi } from '#imports'
import { readJsonKeepingLongs } from '../utils/bigIntJson'
import { isNotFound } from '../utils/serverError'
import { toHistoryRows } from '../utils/auditEntry'
import type { AuditOperation, HistoryRow } from '../utils/auditEntry'

const REQUEST_TIMEOUT_MS = 15_000

export interface HistoryPage {
  rows: HistoryRow[]
  /** All records of the request (`x-pagination-count-rows`); `rows.length` when the header is missing. */
  total: number
  /** `false` when the collection has no audit (the server's 404) — nothing was recorded, and nothing will be. */
  audited: boolean
}

export interface HistoryOptions {
  page?: number
  rowsPerPage?: number
  signal?: AbortSignal
}

function withTimeout(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

async function readPage(response: { raw: Response, value: () => Promise<unknown> }): Promise<HistoryPage> {
  const rows = toHistoryRows(await readJsonKeepingLongs(response))
  const header = Number(response.raw.headers.get('x-pagination-count-rows'))
  return { rows, total: Number.isFinite(header) && header >= rows.length ? header : rows.length, audited: true }
}

/**
 * The audit records of a declared collection with `audit` (server 2.3), newest first and paged, as display rows
 * (`utils/auditEntry.ts`; longs exact). `documentHistory` needs the read grant (a deleted document only for
 * administrators), `collectionHistory` the administrate grant (403 rejects). A collection without audit resolves with
 * `audited: false`; an unknown document id is simply no records.
 */
export function useMongocampHistory() {
  const { documentApi, collectionApi } = useMongocampClientApi()

  async function documentHistory(collection: string, documentId: string, options: HistoryOptions = {}): Promise<HistoryPage> {
    try {
      return await readPage(await documentApi.getDocumentHistoryRaw(
        { collectionName: collection, documentId, page: options.page ?? 1, rowsPerPage: options.rowsPerPage ?? 20, extendedJson: 'relaxed' },
        { signal: withTimeout(options.signal) },
      ))
    }
    catch (error) {
      // no audit on the collection, or a deleted document the user may not see — either way there is nothing to show
      if (isNotFound(error)) return { rows: [], total: 0, audited: false }
      throw error
    }
  }

  async function collectionHistory(collection: string, options: HistoryOptions & { since?: string, operation?: AuditOperation } = {}): Promise<HistoryPage> {
    try {
      return await readPage(await collectionApi.getCollectionHistoryRaw(
        {
          collectionName: collection,
          page: options.page ?? 1,
          rowsPerPage: options.rowsPerPage ?? 20,
          extendedJson: 'relaxed',
          ...(options.since ? { since: options.since } : {}),
          ...(options.operation ? { operation: options.operation } : {}),
        },
        { signal: withTimeout(options.signal) },
      ))
    }
    catch (error) {
      if (isNotFound(error)) return { rows: [], total: 0, audited: false }
      throw error
    }
  }

  /**
   * Server 2.11: puts a document back to its state after (`state: 'after'`, default) or before an audit record — a replace
   * through validation, behaviours and access rules (a versioned document gets a new version), or an insert when the document
   * was deleted. Audited as `restore` with `restoredFrom`. Write grant; rejects like any write (400 without audit or invalid,
   * 403/4033 a rule, 404 an unknown record).
   */
  async function restoreVersion(collection: string, documentId: string, auditId: string, state: 'after' | 'before' = 'after'): Promise<void> {
    await documentApi.restoreDocumentVersion(
      { collectionName: collection, documentId, auditId, ...(state === 'before' ? { state: 'before' } : {}) },
      { signal: withTimeout() },
    )
  }

  return { documentHistory, collectionHistory, restoreVersion }
}
