import { useMongocampClientApi } from '#imports'
import { readJsonKeepingLongs } from '../utils/bigIntJson'
import { headerNumber } from '../utils/paginationHeaders'
import { unwrapExtendedJson } from './useMongocampExtendedJson'

const VIEW_TIMEOUT_MS = 30000

export interface ViewRunOptions {
  page?: number
  rowsPerPage?: number
  /** Aborts the request (a newer run, the component going away). */
  signal?: AbortSignal
}

export interface ViewResult {
  /** The rows as plain values (`unwrapExtendedJson`): ids and dates as text, integers beyond 2^53 as exact digit strings. */
  rows: Record<string, unknown>[]
  /** All rows of the view (`x-pagination-count-rows`); the rows of this page when the server sent no count. */
  total: number
  pages: number
  page: number
}

function requestInit(ms: number, signal?: AbortSignal): RequestInit {
  const timeout = AbortSignal.timeout(ms)
  return { signal: signal && typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : timeout }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Declared views (server 2.10): named, read-only aggregations of a declared collection whose pipeline stays on the server
 * (`declaration.views`). `runView` sends the parameters (one object, Extended JSON; see `utils/viewParams.ts`) and reads one
 * page like a list: the server applies the caller's read scope first and drops fields the caller may not read. Rejects
 * like any request — 400 code 4010 with `issues` for parameters the view's schema refuses, 404 for an unknown view
 * (`useMongocampError().describeServerError` names the fields).
 */
export function useMongocampViews() {
  const { collectionApi } = useMongocampClientApi()

  async function runView(collectionName: string, viewName: string, params: Record<string, unknown> = {}, options: ViewRunOptions = {}): Promise<ViewResult> {
    const page = options.page ?? 1
    const response = await collectionApi.runViewRaw({
      collectionName,
      viewName,
      viewRequest: { params },
      page,
      rowsPerPage: options.rowsPerPage,
      extendedJson: 'relaxed',
    }, requestInit(VIEW_TIMEOUT_MS, options.signal))
    // read from the response text so integers beyond 2^53 stay exact
    const value = await readJsonKeepingLongs(response)
    const rows = Array.isArray(value) ? value.filter(isRecord).map(row => unwrapExtendedJson(row) as Record<string, unknown>) : []
    const headers = response.raw?.headers
    return {
      rows,
      total: headerNumber(headers, 'x-pagination-count-rows') ?? rows.length,
      pages: headerNumber(headers, 'x-pagination-count-pages') ?? 1,
      page: headerNumber(headers, 'x-pagination-current-page') ?? page,
    }
  }

  return { runView }
}
