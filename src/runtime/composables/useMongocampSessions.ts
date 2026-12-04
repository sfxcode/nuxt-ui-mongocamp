import { useMongocampClientApi } from '#imports'
import { isNotFound } from '../utils/serverError'
import { sessionRows, type SessionRow } from '../utils/sessions'

const REQUEST_TIMEOUT_MS = 15_000

function withTimeout(): RequestInit {
  return { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
}

/**
 * The signed-in user's own sessions (server 3.0, `AUTH_SESSIONS=true`). `list()` answers `null` when the server has no
 * sessions (the routes are 404 then); revoking a session that is already gone (404) counts as done. Revoking ends the
 * session's refresh token and access tokens at once. `revokeOthers` keeps the current session — the server's
 * `DELETE /auth/sessions` would end it too (use `useMongocampAuth().revokeAllSessions()` for "sign out everywhere").
 */
export function useMongocampSessions() {
  const { authApi } = useMongocampClientApi()

  async function list(): Promise<SessionRow[] | null> {
    try {
      return sessionRows(await authApi.listSessions(withTimeout()))
    }
    catch (error) {
      if (isNotFound(error)) return null
      throw error
    }
  }

  async function revoke(sessionId: string): Promise<void> {
    try {
      await authApi.revokeSession({ sessionId }, withTimeout())
    }
    catch (error) {
      if (!isNotFound(error)) throw error
    }
  }

  /** Every session but the current one, one request each; stops at the first refusal. */
  async function revokeOthers(rows: SessionRow[]): Promise<number> {
    let revoked = 0
    for (const row of rows) {
      if (row.current) continue
      await revoke(row.id)
      revoked++
    }
    return revoked
  }

  return { list, revoke, revokeOthers }
}
