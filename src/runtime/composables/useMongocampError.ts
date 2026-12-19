import { useI18n } from '#imports'
import type { ValidationIssue } from '../utils/serverError'
import { WRONG_CURRENT_PASSWORD_MESSAGE } from '../utils/permissionDenied'
import { ACCOUNT_DISABLED_CODE, AUTH_LINK_INVALID_CODE, EMAIL_TAKEN_CODE, EMAIL_UNVERIFIED_CODE, SESSION_REVOKED_CODE, VARIANTS_BUSY_CODE, ACCESS_DENIED_CODE, allowedTypes, BATCH_TOO_LARGE_CODE, BODY_TOO_LARGE_CODE, DEPENDENCY_MISSING_CODE, FILE_LINK_EXPIRED_CODE, formatIssues, IMPORT_TOO_LARGE_CODE, INTERNAL_ERROR_MESSAGE, INVALID_FILE_LINK_CODE, missingDependency, NOT_AN_IMAGE_CODE, notAllowedOperator, OPERATOR_NOT_ALLOWED_CODE, readServerError, SHOWN_ISSUES, unreadableField, UNSUPPORTED_MEDIA_TYPE_CODE, UPLOAD_TOO_LARGE_CODE, VERSION_CONFLICT_CODE, VERSION_REQUIRED_CODE } from '../utils/serverError'

// `notAllowed`: the server refused an operator (code 4031). `invalid`: the server rejected the request body or
// filter (400) and said why. `tooLarge`: a request body or an uploaded file over a limit of the server (413, server 2.5).
// Server 2.10/2.11: `rateLimited` (429, `retryAfter`), `accessDenied` (4033, an access or field rule of a declared
// collection — not a missing grant), `unsupportedType` (415, a declared bucket's types or no image for a variant),
// `linkInvalid` / `linkExpired` (a signed file link, 403 4034 / 410), `dependencyMissing` (501, `sharp` and the like).
// Server 3.0: `emailUnverified` (403 4035), `emailTaken` (409 4093), `authLinkInvalid` (400 4403 — a used/expired token of
// an auth flow), `busy` (503 5031, try again); a 401 keeps kind `unauthorized` but says why for 4013 (disabled) / 4014
// (refresh token reused, session ended).
export type MongocampErrorKind = 'network' | 'unauthorized' | 'forbidden' | 'notAllowed' | 'invalid' | 'notFound' | 'tooLarge'
  | 'rateLimited' | 'accessDenied' | 'unsupportedType' | 'linkInvalid' | 'linkExpired' | 'dependencyMissing'
  | 'emailUnverified' | 'emailTaken' | 'authLinkInvalid' | 'busy' | 'wrongPassword' | 'other'

export interface DescribedError {
  kind: MongocampErrorKind
  message: string
  /** Server 2.3: the refused fields of an invalid document (only from `describeServerError`, kind `invalid`). */
  issues?: ValidationIssue[]
  /** Server 2.5: the `x-request-id` of a failed answer (5xx) — what an administrator looks for in the server's log. */
  requestId?: string
  /** Server 2.11: seconds until a rate-limited request may be sent again (kind `rateLimited`, when the server said). */
  retryAfter?: number
}

const TOO_LARGE_KEYS: Record<number, string> = {
  [BODY_TOO_LARGE_CODE]: 'nuxtUiMongocamp.errors.tooLargeBody',
  [UPLOAD_TOO_LARGE_CODE]: 'nuxtUiMongocamp.errors.tooLargeUpload',
  [IMPORT_TOO_LARGE_CODE]: 'nuxtUiMongocamp.errors.tooLargeImport',
  [BATCH_TOO_LARGE_CODE]: 'nuxtUiMongocamp.errors.tooLargeBatch',
}

// Maps whatever a MongoCamp API call threw to something showable. The generated client throws a
// `FetchError` when the request itself fails (offline, or a rejected response the browser hides
// behind CORS — which is what a dead session looks like) and a `ResponseError` carrying the HTTP
// status otherwise.
export function useMongocampError() {
  const { t } = useI18n()

  function describeError(error: unknown, fallbackKey?: string): DescribedError {
    const name = (error as { name?: string } | null)?.name
    const status = (error as { response?: { status?: number } } | null)?.response?.status

    if (name === 'FetchError') {
      return { kind: 'network', message: t('nuxtUiMongocamp.errors.network') }
    }
    if (status === 401) {
      return { kind: 'unauthorized', message: t('nuxtUiMongocamp.errors.unauthorized') }
    }
    if (status === 403) {
      return { kind: 'forbidden', message: t('nuxtUiMongocamp.errors.forbidden') }
    }
    // server 2.0: the collection, document, file, user, role, job or index does not exist (any more)
    if (status === 404) {
      return { kind: 'notFound', message: t('nuxtUiMongocamp.errors.notFound') }
    }
    // server 2.5: BODY_MAX_BYTES / GRIDFS_UPLOAD_MAX_BYTES / IMPORT_MAX_BYTES
    if (status === 413) {
      return { kind: 'tooLarge', message: t('nuxtUiMongocamp.errors.tooLarge') }
    }
    // server 2.11: RATE_LIMIT_REQUESTS / RATE_LIMIT_LOGIN
    if (status === 429) {
      return { kind: 'rateLimited', message: t('nuxtUiMongocamp.errors.rateLimited') }
    }
    const message = error instanceof Error && error.message
      ? error.message
      : t(fallbackKey ?? 'nuxtUiMongocamp.errors.generic')
    return { kind: 'other', message }
  }

  // Like `describeError`, but also reads the server's `{ code, msg }` body (async, one clone of the response) so a
  // refused operator, an invalid filter or a 404 say what the server said instead of a generic text. The message is
  // already stripped of database addresses. 401, 403 and network failures keep their fixed messages.
  async function describeServerError(error: unknown, fallbackKey?: string): Promise<DescribedError> {
    const base = describeError(error, fallbackKey)
    if (base.kind === 'network') return base
    const server = await readServerError(error)
    // server 3.0: why a session ended — still `unauthorized` (Log in again)
    if (base.kind === 'unauthorized') {
      if (server.code === ACCOUNT_DISABLED_CODE) return { kind: 'unauthorized', message: t('nuxtUiMongocamp.errors.accountDisabled') }
      if (server.code === SESSION_REVOKED_CODE) return { kind: 'unauthorized', message: t('nuxtUiMongocamp.errors.sessionRevoked') }
      return base
    }
    // server 2.11: wait as long as the server said (Retry-After) before trying again
    if (base.kind === 'rateLimited') {
      return server.retryAfter
        ? { kind: 'rateLimited', message: t('nuxtUiMongocamp.errors.rateLimitedFor', { seconds: server.retryAfter }), retryAfter: server.retryAfter }
        : base
    }
    // server 3.6: the current password of an own password / api key change is wrong (a 401 turned into a 422)
    if (server.status === 422 && server.message?.trim().toLowerCase() === WRONG_CURRENT_PASSWORD_MESSAGE) return { kind: 'wrongPassword', message: t('nuxtUiMongocamp.errors.wrongPassword') }
    // server 3.0: image variants are busy — try again, nothing to report
    if (server.code === VARIANTS_BUSY_CODE) return { kind: 'busy', message: t('nuxtUiMongocamp.errors.variantsBusy') }
    // server 3.0: auth flows
    if (server.code === EMAIL_UNVERIFIED_CODE) return { kind: 'emailUnverified', message: t('nuxtUiMongocamp.errors.emailUnverified') }
    if (server.code === EMAIL_TAKEN_CODE) return { kind: 'emailTaken', message: t('nuxtUiMongocamp.errors.emailTaken') }
    if (server.code === AUTH_LINK_INVALID_CODE) return { kind: 'authLinkInvalid', message: t('nuxtUiMongocamp.errors.authLinkInvalid') }
    // server 2.11: image variants need `sharp` on the server — a 501, not a failure to report with a request id
    if (server.code === DEPENDENCY_MISSING_CODE) {
      const dependency = missingDependency(server.message)
      return { kind: 'dependencyMissing', message: dependency ? t('nuxtUiMongocamp.errors.dependencyMissingNamed', { dependency }) : t('nuxtUiMongocamp.errors.dependencyMissing') }
    }
    // server 2.6: a code per limit; another 413 keeps the server's text, which names the limit
    if (base.kind === 'tooLarge') {
      const key = TOO_LARGE_KEYS[server.code ?? -1]
      if (key) return { kind: 'tooLarge', message: t(key) }
      return server.message ? { kind: 'tooLarge', message: t('nuxtUiMongocamp.errors.tooLargeDetail', { message: server.message }) } : base
    }
    // server 2.5: an unexpected error answers a generic text; the request id finds the details in the server's log
    if (server.status !== undefined && server.status >= 500) {
      const withId = server.requestId ? { requestId: server.requestId } : {}
      if (server.message === INTERNAL_ERROR_MESSAGE || !server.message) return { kind: 'other', message: t('nuxtUiMongocamp.errors.internal'), ...withId }
      return { kind: 'other', message: server.message, ...withId }
    }
    if (server.code === OPERATOR_NOT_ALLOWED_CODE) {
      const operator = notAllowedOperator(server.message)
      return { kind: 'notAllowed', message: operator ? t('nuxtUiMongocamp.errors.notAllowedOperator', { operator }) : t('nuxtUiMongocamp.errors.notAllowed') }
    }
    // server 2.10: an access rule or a field rule of a declared collection — the grant is there, the rule says no
    if (server.code === ACCESS_DENIED_CODE) return accessDenied(server.message, server.issues)
    // server 2.11: signed file links
    if (server.code === INVALID_FILE_LINK_CODE) return { kind: 'linkInvalid', message: t('nuxtUiMongocamp.errors.linkInvalid') }
    if (server.code === FILE_LINK_EXPIRED_CODE || server.status === 410) return { kind: 'linkExpired', message: t('nuxtUiMongocamp.errors.linkExpired') }
    // server 2.11: a declared bucket's types (checked by content) / an image variant of a file that is no image
    if (server.code === UNSUPPORTED_MEDIA_TYPE_CODE) {
      const types = allowedTypes(server.message)
      return { kind: 'unsupportedType', message: types ? t('nuxtUiMongocamp.errors.unsupportedTypeNamed', { types }) : t('nuxtUiMongocamp.errors.unsupportedType') }
    }
    if (server.code === NOT_AN_IMAGE_CODE) return { kind: 'unsupportedType', message: t('nuxtUiMongocamp.errors.notAnImage') }
    if (base.kind === 'forbidden') return base
    // server 2.3: a declared schema, a before-hook or the collection's validator refused the document — name the fields
    if (server.issues) {
      const { text, more } = formatIssues(server.issues)
      const fields = more > 0 ? t('nuxtUiMongocamp.errors.invalidFieldsMore', { fields: text, more }) : text
      return { kind: 'invalid', message: t('nuxtUiMongocamp.errors.invalidFields', { fields }), issues: server.issues }
    }
    // server 2.3: a versioned declared collection was changed by someone else since the document was read
    if (server.code === VERSION_CONFLICT_CODE) {
      return { kind: 'other', message: t('nuxtUiMongocamp.errors.versionConflict') }
    }
    // server 2.3: the collection needs the version of the document with every change, and it was not sent
    if (server.code === VERSION_REQUIRED_CODE) {
      return { kind: 'other', message: t('nuxtUiMongocamp.errors.versionRequired') }
    }
    if (server.message && server.status !== undefined && server.status >= 400) {
      return { kind: server.status === 400 ? 'invalid' : server.status === 404 ? 'notFound' : 'other', message: server.message }
    }
    return base
  }

  function accessDenied(message: string | undefined, issues: ValidationIssue[] | undefined): DescribedError {
    // a field rule refused a write: name the fields (the server's per-field text is always "not writable for this user")
    const paths = (issues ?? []).map(issue => issue.path).filter(Boolean)
    if (paths.length > 0) {
      const text = paths.slice(0, SHOWN_ISSUES).join(', ')
      const more = paths.length - SHOWN_ISSUES
      const fields = more > 0 ? t('nuxtUiMongocamp.errors.invalidFieldsMore', { fields: text, more }) : text
      return { kind: 'accessDenied', message: t('nuxtUiMongocamp.errors.fieldsNotWritable', { fields }), issues }
    }
    const field = unreadableField(message)
    if (field) return { kind: 'accessDenied', message: t('nuxtUiMongocamp.errors.fieldNotReadable', { field }) }
    if (message?.includes('drafts=true')) return { kind: 'accessDenied', message: t('nuxtUiMongocamp.errors.draftsNeedWrite') }
    return { kind: 'accessDenied', message: t('nuxtUiMongocamp.errors.accessDenied') }
  }

  return { describeError, describeServerError }
}
