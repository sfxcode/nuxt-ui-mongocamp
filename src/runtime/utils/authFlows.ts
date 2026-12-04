// Shared bits of the server 3.0 auth flow pages (register, verify e-mail, reset password, login link): the token of a
// mailed link (`?token=`) and the password rule of the server (`AUTH_PASSWORD_MIN_LENGTH`, default 8).

/** The server's default `AUTH_PASSWORD_MIN_LENGTH` — the pages take a `minPasswordLength` prop for another setting. */
export const DEFAULT_MIN_PASSWORD_LENGTH = 8

const TOKEN = /^[\w.~-]{8,512}$/

/** The token of a mailed link from the route query (`?token=`, the first value of a repeated one); `''` when it is not one. */
export function tokenFromQuery(value: unknown): string {
  const first = Array.isArray(value) ? value[0] : value
  if (typeof first !== 'string') return ''
  const token = first.trim()
  return TOKEN.test(token) ? token : ''
}

/** A sane minimum for the password inputs: whole numbers from 1, else the server default. */
export function minPasswordLength(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : DEFAULT_MIN_PASSWORD_LENGTH
}

/** The HTTP status of a failed generated-client call (`ResponseError`), `undefined` for a network failure. */
export function statusOf(error: unknown): number | undefined {
  const status = (error as { response?: { status?: unknown } } | null)?.response?.status
  return typeof status === 'number' ? status : undefined
}

export interface AuthFlowFailure {
  /** a used, expired or unknown link / code (400, code 4403) — the page offers to ask for a new one */
  invalidLink: boolean
  message: string
}

type Translate = (key: string, values?: Record<string, unknown>) => string
type Describe = (error: unknown) => Promise<{ kind: string, message: string }>

/**
 * The message of a failed auth flow call: 429 (`RATE_LIMIT_LOGIN`, also for wrong codes) with the wait, 404 = the flow is
 * not switched on in the server (`notAvailableKey`), else the module's server error description (4403 ⇒ `invalidLink`).
 */
export async function authFlowFailure(error: unknown, describe: Describe, t: Translate, notAvailableKey: string, retryAfter?: (error: unknown) => Promise<number | undefined>): Promise<AuthFlowFailure> {
  const status = statusOf(error)
  if (status === 429) {
    const seconds = retryAfter ? await retryAfter(error) : undefined
    return { invalidLink: false, message: seconds ? t('nuxtUiMongocamp.login.rateLimitedFor', { seconds }) : t('nuxtUiMongocamp.login.rateLimited') }
  }
  if (status === 404) return { invalidLink: false, message: t(notAvailableKey) }
  const described = await describe(error)
  return { invalidLink: described.kind === 'authLinkInvalid', message: described.message }
}

/** The auth flows the server announces in `/system/capabilities` `features` (server 3.1; 3.0 announced only sessions). */
export interface AuthFeatures {
  sessions: boolean
  /** `AUTH_REGISTRATION`: `open`, `invite`, or `off` (not announced) */
  registration: 'open' | 'invite' | 'off'
  passwordReset: boolean
  passwordless: boolean
  requireVerifiedEmail: boolean
}

export function authFeaturesOf(features: unknown): AuthFeatures {
  const list = Array.isArray(features) ? features.filter((feature): feature is string => typeof feature === 'string') : []
  const registration = list.includes('authRegistration:invite') ? 'invite' : list.includes('authRegistration:open') ? 'open' : 'off'
  return {
    sessions: list.includes('authSessions'),
    registration,
    passwordReset: list.includes('authPasswordReset'),
    passwordless: list.includes('authPasswordless'),
    requireVerifiedEmail: list.includes('authRequireVerifiedEmail'),
  }
}
