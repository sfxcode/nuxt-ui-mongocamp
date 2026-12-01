import { useI18n } from '#imports'
import type { ValidationIssue } from '../utils/serverError'
import { BODY_TOO_LARGE_CODE, formatIssues, IMPORT_TOO_LARGE_CODE, INTERNAL_ERROR_MESSAGE, notAllowedOperator, OPERATOR_NOT_ALLOWED_CODE, readServerError, UPLOAD_TOO_LARGE_CODE, VERSION_CONFLICT_CODE, VERSION_REQUIRED_CODE } from '../utils/serverError'

// `notAllowed`: the server refused an operator (code 4031). `invalid`: the server rejected the request body or
// filter (400) and said why. `tooLarge`: a request body or an uploaded file over a limit of the server (413, server 2.5).
export type MongocampErrorKind = 'network' | 'unauthorized' | 'forbidden' | 'notAllowed' | 'invalid' | 'notFound' | 'tooLarge' | 'other'

export interface DescribedError {
  kind: MongocampErrorKind
  message: string
  /** Server 2.3: the refused fields of an invalid document (only from `describeServerError`, kind `invalid`). */
  issues?: ValidationIssue[]
  /** Server 2.5: the `x-request-id` of a failed answer (5xx) — what an administrator looks for in the server's log. */
  requestId?: string
}

const TOO_LARGE_KEYS: Record<number, string> = {
  [BODY_TOO_LARGE_CODE]: 'nuxtUiMongocamp.errors.tooLargeBody',
  [UPLOAD_TOO_LARGE_CODE]: 'nuxtUiMongocamp.errors.tooLargeUpload',
  [IMPORT_TOO_LARGE_CODE]: 'nuxtUiMongocamp.errors.tooLargeImport',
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
    if (base.kind === 'network' || base.kind === 'unauthorized') return base
    const server = await readServerError(error)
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

  return { describeError, describeServerError }
}
