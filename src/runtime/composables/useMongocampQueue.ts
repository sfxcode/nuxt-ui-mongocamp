import { useMongocampClientApi } from '#imports'
import { isNotFound } from '../utils/serverError'
import { queueRow, type QueueRow, type QueueState } from '../utils/queue'

const REQUEST_TIMEOUT_MS = 15_000

export interface QueuePage {
  rows: QueueRow[]
  /** all jobs of the request (`x-pagination-count-rows`); `rows.length` when the header is missing */
  total: number
}

/**
 * The job queue of server 3.0 (administrators): `list` (newest first, by state and name, paged), `retry` a failed job,
 * `remove` a job. The server answers 404 for an unknown job and for a running one (it cannot be deleted) — `retry` and
 * `remove` report that as `'gone'` instead of rejecting.
 */
export function useMongocampQueue() {
  const { systemApi } = useMongocampClientApi()

  async function list(options: { state?: QueueState, name?: string, page?: number, rowsPerPage?: number, signal?: AbortSignal } = {}): Promise<QueuePage> {
    const { state, name, page = 1, rowsPerPage = 25, signal } = options
    const response = await systemApi.listQueuedJobsRaw(
      { ...(state ? { state } : {}), ...(name?.trim() ? { name: name.trim() } : {}), page, rowsPerPage },
      { signal: signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
    )
    const rows = (await response.value()).map(queueRow)
    const header = Number(response.raw.headers.get('x-pagination-count-rows'))
    return { rows, total: Number.isFinite(header) && response.raw.headers.has('x-pagination-count-rows') ? header : rows.length }
  }

  async function retry(id: string): Promise<'retried' | 'gone'> {
    try {
      await systemApi.retryQueuedJob({ jobId: id }, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
      return 'retried'
    }
    catch (error) {
      if (isNotFound(error)) return 'gone'
      throw error
    }
  }

  async function remove(id: string): Promise<'removed' | 'gone'> {
    try {
      await systemApi.deleteQueuedJob({ jobId: id }, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
      return 'removed'
    }
    catch (error) {
      if (isNotFound(error)) return 'gone'
      throw error
    }
  }

  return { list, retry, remove }
}
