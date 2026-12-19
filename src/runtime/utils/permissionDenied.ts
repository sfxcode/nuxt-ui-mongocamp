import type { Middleware, ResponseContext } from '@sfxcode/nuxt-mongocamp-server/api'

// MongoCamp server 2.0 — by default, like 1.x before it — answers a request the user has no grant for — a collection without
// a grant, a write with a read-only grant, every admin-only endpoint — with HTTP **401**, code 4011, and a message that says
// what was missing (`user not authorized for collection`, `… for bucket`, `… for request`; verified on 2.0, 2026-11-29,
// brain/project/mongocamp-server-2-0-behavior.md). A token that really is dead gets the same code with the plain message
// `user not authorized`. The status is the operator's choice (`AUTH_GRANT_DENIED_STATUS`, reported in `/system/capabilities`
// as `limits.grantDeniedStatus`): `403` by default since 2.1, and since 2.6 a `401` an older first start stored is upgraded
// once — so this middleware only fires for a server set to `401` on purpose (still supported, hence it stays).
//
// The dependency's API middleware clears the stored session on *any* 401 ("a 401 means the token itself is invalid"),
// and leaves a 403 alone ("authenticated but missing a grant"). So one forbidden request logged a non-admin user out
// and the alert said their session had expired. This middleware runs before the dependency's and rewrites exactly the
// permission 401 into the 403 it should have been; a dead token stays a 401.

const NOT_AUTHORIZED_CODE = 4011

/** `true` for the body of a 401 that names what the user may not do, `false` for a dead token or anything else. */
export function isPermissionDeniedBody(status: number, body: unknown): boolean {
  if (status !== 401 || typeof body !== 'object' || body === null) return false
  const { code, msg } = body as { code?: unknown, msg?: unknown }
  return code === NOT_AUTHORIZED_CODE && typeof msg === 'string' && /^user not authorized for\b/i.test(msg.trim())
}

/** Server 3.6: the refusal of a wrong `currentPassword` (own password / api key change) — `401`, code -1, this text. */
export const WRONG_CURRENT_PASSWORD_MESSAGE = 'the current password is not valid'
/** `true` for the 401 of a wrong current password: the token is fine, only the typed password is not. */
export function isWrongCurrentPasswordBody(status: number, body: unknown): boolean {
  if (status !== 401 || typeof body !== 'object' || body === null) return false
  const { msg } = body as { msg?: unknown }
  return typeof msg === 'string' && msg.trim().toLowerCase() === WRONG_CURRENT_PASSWORD_MESSAGE
}
export const permissionDeniedMiddleware: Middleware = {
  post: async ({ response }: ResponseContext): Promise<Response | undefined> => {
    if (response.status !== 401) return undefined
    try {
      const text = await response.clone().text()
      const body = JSON.parse(text)
      // a wrong current password is a 422 here: the dependency would take any 401 for a dead session and log the user out
      if (isWrongCurrentPasswordBody(401, body)) return new Response(text, { status: 422, statusText: 'Unprocessable Entity', headers: new Headers(response.headers) })
      if (!isPermissionDeniedBody(401, body)) return undefined
      return new Response(text, { status: 403, statusText: 'Forbidden', headers: new Headers(response.headers) })
    }
    catch {
      // no readable JSON body: keep the 401 — an unreadable refusal is treated as the dead-token case it has always been
      return undefined
    }
  },
}

/**
 * Puts the middleware first in the middleware list of **every** API instance. Since server 3.0 the dependency's
 * `createMongocampApis` gives each API its own copy of the list (`withMiddleware` clones), so installing it into one
 * (`adminApi`, enough while they shared one array) left the others without it. Safe to call on anything: an entry without
 * a `middleware` array is left alone, and a list that already has it is not changed (shared lists are handled once).
 */
export function installPermissionDeniedMiddleware<T extends object>(apis: T): T {
  for (const api of Object.values(apis as Record<string, unknown>)) {
    const list = (api as { middleware?: unknown } | null)?.middleware
    if (Array.isArray(list) && !list.includes(permissionDeniedMiddleware)) list.unshift(permissionDeniedMiddleware)
  }
  return apis
}
