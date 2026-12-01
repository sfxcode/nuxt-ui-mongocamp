import { parseServerError } from './aggregationErrors'
import { parseJsonKeepingLongs } from './bigIntJson'

// MongoCamp server sends CORS headers on every error, so a refused request reaches the app as a readable
// `ResponseError` whose body is `{ code, msg, additionalInfo }`: `4031` an operator the server does not allow,
// `4011` unauthorised, `4001` an invalid body, `-1` anything else; server 2.0 answers 404 for a missing collection,
// document, file, user, role, job or index (brain/project/mongocamp-server-2-0-behavior.md).
export const OPERATOR_NOT_ALLOWED_CODE = 4031
/** Server 2.3: a write to a versioned declared collection that was based on an outdated version (409). */
export const VERSION_CONFLICT_CODE = 4092
/** Server 2.3: a replace or partial update of a versioned declared collection (`required`) that did not send the version (428). */
export const VERSION_REQUIRED_CODE = 4281
/** Server 2.6: the `413` codes — request body over `BODY_MAX_BYTES`, upload over `GRIDFS_UPLOAD_MAX_BYTES`, import over `IMPORT_MAX_BYTES`. */
export const BODY_TOO_LARGE_CODE = 4131
export const UPLOAD_TOO_LARGE_CODE = 4132
export const IMPORT_TOO_LARGE_CODE = 4133
/** Server 2.5: the message of an unexpected error (500); the server's log has the details under the answer's `x-request-id`. */
export const INTERNAL_ERROR_MESSAGE = 'internal server error, the log of the server has the details (x-request-id)'
/** How many refused fields a message names before it says "and n more". */
export const SHOWN_ISSUES = 5

/** Server 2.3: one refused field of an invalid document (a declared schema, a before-hook or the collection's validator). */
export interface ValidationIssue {
  /** Dot notation (`items.0.qty`), empty for the whole document, `[3].qty` for the fourth document of a request with several. */
  path: string
  message: string
}

/** The request was answered 404: what it asked for does not exist (any more). */
export function isNotFound(error: unknown): boolean {
  return (error as { response?: { status?: unknown } } | null)?.response?.status === 404
}

/**
 * Runs a delete-like request for which "it is already gone" is success: a 404 resolves with `undefined` instead of
 * rejecting (server 2.0 answers 404 where 1.x answered `200 false` / a count of 0). Any other failure still rejects.
 */
export async function ignoringNotFound<T>(run: () => Promise<T>): Promise<T | undefined> {
  try {
    return await run()
  }
  catch (error) {
    if (isNotFound(error)) return undefined
    throw error
  }
}

export interface ServerError {
  /** HTTP status of the response, when there was one. */
  status?: number
  /** The server's own error code from the body. */
  code?: number
  /** The server's message with every database address removed (`parseServerError`); `undefined` when there is none. */
  message?: string
  /** `mongo` when the message is MongoDB's own text for a failed command. */
  kind?: 'mongo' | 'other'
  /** Server 2.3: the refused fields of an invalid document (400), at most 100; absent for every other error. */
  issues?: ValidationIssue[]
  /**
   * Server 2.3: the stored document of a version conflict (409, code 4092) — relaxed Extended JSON, integers beyond 2^53
   * kept exact as `{ $numberLong }`; absent for every other error.
   */
  current?: Record<string, unknown>
  /** Server 2.5: the answer's `x-request-id` — the key of the server's log line for this request. */
  requestId?: string
}

/** The well-formed entries of a body's `issues` (server 2.3), or `undefined` when it has none. */
export function issuesOf(value: unknown): ValidationIssue[] | undefined {
  if (!Array.isArray(value)) return undefined
  const issues = value
    .filter((issue): issue is ValidationIssue => typeof issue?.path === 'string' && typeof issue?.message === 'string' && issue.message !== '')
    .slice(0, 100)
    .map(issue => ({ path: issue.path, message: issue.message }))
  return issues.length > 0 ? issues : undefined
}

/** `name: is required; qty: must be at least 1` for the first `max` issues, plus how many were left out. */
export function formatIssues(issues: ValidationIssue[], max = SHOWN_ISSUES): { text: string, more: number } {
  const text = issues.slice(0, max).map(issue => issue.path ? `${issue.path}: ${issue.message}` : issue.message).join('; ')
  return { text, more: Math.max(0, issues.length - max) }
}

/**
 * Reads what the server said about a failed request from the error the generated client threw. The client only
 * keeps the `Response`, so the body is read from a clone, best-effort: anything unreadable (no response, a network
 * failure, a non-JSON body such as a proxy's 503) just yields what is known. Never throws.
 */
export async function readServerError(error: unknown): Promise<ServerError> {
  const response = (error as { response?: Response } | null)?.response
  const status = typeof response?.status === 'number' ? response.status : undefined
  if (!response || typeof response.clone !== 'function') return { status }
  const requestId = response.headers?.get?.('x-request-id') || undefined
  const known = requestId ? { status, requestId } : { status }
  try {
    // read as text: `current` of a version conflict is a whole document whose longs must stay exact
    const body = parseJsonKeepingLongs(await response.clone().text()) as { code?: unknown, msg?: unknown, issues?: unknown, current?: unknown } | null
    const code = typeof body?.code === 'number' ? body.code : undefined
    const issues = issuesOf(body?.issues)
    const current = typeof body?.current === 'object' && body.current !== null && !Array.isArray(body.current)
      ? body.current as Record<string, unknown>
      : undefined
    const extra = { ...(issues ? { issues } : {}), ...(current ? { current } : {}), ...(requestId ? { requestId } : {}) }
    if (typeof body?.msg !== 'string' || !body.msg) return { status, code, ...extra }
    const info = parseServerError(body.msg)
    return { status, code, message: info.message || undefined, kind: info.kind, ...extra }
  }
  catch {
    return known
  }
}

/** `$function` out of "the operator $function is not allowed in an aggregation" (code 4031). */
export function notAllowedOperator(message: string | undefined): string | undefined {
  return /operator (\$[A-Za-z]+) is not allowed/.exec(message ?? '')?.[1]
}
