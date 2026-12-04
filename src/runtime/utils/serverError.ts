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
/** Server 2.10: a batch with more than 1000 operations (413). */
export const BATCH_TOO_LARGE_CODE = 4134
/** Server 2.10: an access rule or a field rule of a declared collection refuses the request (403). */
export const ACCESS_DENIED_CODE = 4033
/** Server 2.11: the content of an upload is not one of the types of a declared bucket (415). */
export const UNSUPPORTED_MEDIA_TYPE_CODE = 4151
/** Server 2.11: an image variant of a file that is no image (415). */
export const NOT_AN_IMAGE_CODE = 4152
/** Server 2.11: a signed file link whose signature does not match — changed, or revoked by a new salt (403). */
export const INVALID_FILE_LINK_CODE = 4034
/** Server 2.11: a signed file link that expired (410). */
export const FILE_LINK_EXPIRED_CODE = 4101
/** Server 2.11: a feature needs an optional dependency the server does not have (`sharp`, `@opentelemetry/api`) (501). */
export const DEPENDENCY_MISSING_CODE = 5013
/** Server 2.11: too many requests or failed logins (`RATE_LIMIT_*`, 429); `Retry-After` says when to try again. */
export const RATE_LIMITED_CODE = 4291
/** Server 3.0: the user is disabled (401) — a login with the right password; disabling also revokes the user's tokens (4011). */
export const ACCOUNT_DISABLED_CODE = 4013
/** Server 3.0: a refresh token used a second time after the grace — the session is revoked (401). */
export const SESSION_REVOKED_CODE = 4014
/** Server 3.0: a login with an unverified e-mail address while `AUTH_REQUIRE_VERIFIED_EMAIL` is on (403). */
export const EMAIL_UNVERIFIED_CODE = 4035
/** Server 3.0: another user has this e-mail address (409). */
export const EMAIL_TAKEN_CODE = 4093
/** Server 3.0: a used, expired or unknown token of an auth flow — verification, reset, invitation, login link or code (400). */
export const AUTH_LINK_INVALID_CODE = 4403
/** Server 3.0: image variants are busy (503) — try again shortly. */
export const VARIANTS_BUSY_CODE = 5031
/** Server 3.1: a running queue job cannot be deleted (409). */
export const JOB_RUNNING_CODE = 4094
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
  /**
   * Server 2.11: seconds until a refused request may be sent again (`Retry-After` of a 429). Absent without the header —
   * also when an external server does not expose it through CORS (`CORS_HEADERS_EXPOSED`).
   */
  retryAfter?: number
}

/** `Retry-After` as whole seconds (delta seconds or an HTTP date, never below 1); `undefined` when missing or unreadable. */
export function retryAfterSeconds(value: string | null | undefined, now = Date.now()): number | undefined {
  const text = value?.trim()
  if (!text) return undefined
  if (/^\d+$/.test(text)) return Math.max(1, Number(text))
  const at = Date.parse(text)
  return Number.isNaN(at) ? undefined : Math.max(1, Math.ceil((at - now) / 1000))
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
  const retryAfter = retryAfterSeconds(response.headers?.get?.('retry-after'))
  const known = { status, ...(requestId ? { requestId } : {}), ...(retryAfter ? { retryAfter } : {}) }
  try {
    // read as text: `current` of a version conflict is a whole document whose longs must stay exact
    const body = parseJsonKeepingLongs(await response.clone().text()) as { code?: unknown, msg?: unknown, issues?: unknown, current?: unknown } | null
    const code = typeof body?.code === 'number' ? body.code : undefined
    const issues = issuesOf(body?.issues)
    const current = typeof body?.current === 'object' && body.current !== null && !Array.isArray(body.current)
      ? body.current as Record<string, unknown>
      : undefined
    const extra = { ...(issues ? { issues } : {}), ...(current ? { current } : {}), ...(requestId ? { requestId } : {}), ...(retryAfter ? { retryAfter } : {}) }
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

/** `salary` out of "the field salary is not readable for this user: …" (code 4033, a field rule; server 2.10). */
export function unreadableField(message: string | undefined): string | undefined {
  return /the field (\S+) is not readable/.exec(message ?? '')?.[1]
}

/** `image/png, text/plain` out of "the content of x.pdf is no image/png, text/plain (bucket avatars)" (code 4151; server 2.11). */
export function allowedTypes(message: string | undefined): string | undefined {
  return /is no (.+?) \(bucket /.exec(message ?? '')?.[1]
}

/** `sharp` out of "image variants need the optional dependency sharp (npm install sharp)" (code 5013; server 2.11). */
export function missingDependency(message: string | undefined): string | undefined {
  return /optional dependency (\S+)/.exec(message ?? '')?.[1]
}
