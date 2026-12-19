// "Write as another user" (server 2.8, `X-AUTH-ACT-AS`; findings brain/project/mongocamp-server-3-2-act-as.md). An
// administrator's write carries the header: `createdBy`/`owner` become that user and the audit record names the user and, as
// `actedBy`, the administrator. **The grants stay the administrator's** — it is attribution, not impersonation. Pure: only
// type imports from the API, no Nuxt/Vue.
import type { Middleware, RequestContext, ResponseContext } from '@sfxcode/nuxt-mongocamp-server/api'

export const ACT_AS_HEADER = 'X-AUTH-ACT-AS'
/** The `useState` key of the active state (shared by the composable and the API middleware). */
export const ACT_AS_STATE_KEY = 'mongocamp-act-as'

/** Who is written as (`target`) and who chose it (`by`): a state of another signed-in user counts as none. */
export interface ActAsState {
  target: string
  by: string
}

export const NO_ACT_AS: ActAsState = { target: '', by: '' }

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/** The target that applies for `self` (the signed-in user), or `''`. */
export function activeTarget(state: ActAsState | undefined, self: string): string {
  if (!state || !state.target || !self || state.by !== self || state.target === self) return ''
  return state.target
}

/**
 * The header value for one request, or `undefined`: only writes (reads ignore the header — a visible badge is the safeguard),
 * never the auth endpoints, never without an active target of the signed-in user.
 */
export function actAsHeaderFor(state: ActAsState | undefined, self: string, method: string | undefined, url: string): string | undefined {
  const target = activeTarget(state, self)
  if (!target || !WRITE_METHODS.has((method ?? 'GET').toUpperCase())) return undefined
  let path = url
  try {
    path = new URL(url, 'http://localhost').pathname
  }
  catch {
    // keep the text as given
  }
  if (/\/auth\//.test(path)) return undefined
  return target
}

const UNKNOWN_USER = /^the user (.+) does not exist$/i

/**
 * The user name of the server's refusal of an unknown act-as user (`401`, code 4011, "the user X does not exist"), or
 * `undefined` — a dead token is the same status and code with the plain message `user not authorized`.
 */
export function unknownActAsUser(status: number, body: unknown): string | undefined {
  if (status !== 401 || typeof body !== 'object' || body === null) return undefined
  const { code, msg } = body as { code?: unknown, msg?: unknown }
  if (code !== 4011 || typeof msg !== 'string') return undefined
  return UNKNOWN_USER.exec(msg.trim())?.[1]
}

/** Server 3.6: the target is a disabled user (`401`, code 4013, "the user is disabled") — refused like any call of that user. */
export function isDisabledActAsTarget(status: number, body: unknown): boolean {
  if (status !== 401 || typeof body !== 'object' || body === null) return false
  const { code, msg } = body as { code?: unknown, msg?: unknown }
  return code === 4013 && typeof msg === 'string' && /^the user is disabled$/i.test(msg.trim())
}
function carriesHeader(init: RequestInit | undefined): boolean {
  return new Headers(init?.headers).has(ACT_AS_HEADER)
}

/**
 * API middleware: adds the header to writes while a target of the signed-in user is active, and turns the 401 of an unknown
 * (or, since server 3.6, disabled) target into a `422` with the server's own message (the dependency would take any 401 for a dead session and log the
 * administrator out) while dropping the target. `getState`/`clear` and `getSelf` are read per request.
 */
export function createActAsMiddleware(getState: () => ActAsState | undefined, getSelf: () => string, clear: () => void): Middleware {
  return {
    pre: async ({ url, init }: RequestContext) => {
      const value = actAsHeaderFor(getState(), getSelf(), init.method, url)
      if (!value) return undefined
      const headers = new Headers(init.headers)
      headers.set(ACT_AS_HEADER, value)
      return { url, init: { ...init, headers } }
    },
    post: async ({ response, init }: ResponseContext) => {
      if (response.status !== 401 || !carriesHeader(init)) return undefined
      try {
        const text = await response.clone().text()
        const body = JSON.parse(text)
        if (!unknownActAsUser(401, body) && !isDisabledActAsTarget(401, body)) return undefined
        clear()
        return new Response(text, { status: 422, statusText: 'Unprocessable Entity', headers: new Headers(response.headers) })
      }
      catch {
        return undefined
      }
    },
  }
}

const MARK = '__mongocampActAs'

/** Puts the middleware first in every API instance's list (once); anything without a `middleware` array is left alone. */
export function installActAsMiddleware<T extends object>(apis: T, middleware: Middleware): T {
  for (const api of Object.values(apis as Record<string, unknown>)) {
    const list = (api as { middleware?: unknown } | null)?.middleware
    if (Array.isArray(list) && !list.some(entry => (entry as Record<string, unknown>)[MARK])) {
      list.unshift(Object.assign(middleware, { [MARK]: true }))
    }
  }
  return apis
}
