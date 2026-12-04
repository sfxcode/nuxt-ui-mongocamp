// Pure part of MongocampServerStatus: one word for how the server is doing, from what the two requests answered.

export type ServerHealth = 'ok' | 'partial' | 'down'

/**
 * What one request did: it answered (`ok`), the server answered with an error (`refused` — e.g. no right: `/system/stats` is
 * for administrators), nothing came back (`failed`), or it was not sent (`skipped` — not signed in, not allowed).
 */
export type Outcome = 'ok' | 'refused' | 'failed' | 'skipped'

/** An error that carries an HTTP response proves the server is there; anything else (network, timeout) does not. */
export function outcomeOfError(error: unknown): Outcome {
  const response = (error as { response?: { status?: unknown } } | null)?.response
  return typeof response?.status === 'number' ? 'refused' : 'failed'
}

/**
 * - `down`: nothing that was asked came back at all — or nothing could be asked and the server's version is unknown too.
 * - `partial`: the server is there but something is missing: a request failed or was refused, or the load came without its connection numbers (the database
 *   user lacks `clusterMonitor`).
 * - `ok`: everything that was asked answered.
 */
export function serverHealth(input: { info: Outcome, stats: Outcome, hasConnections: boolean, versionKnown: boolean, ready?: Outcome }): ServerHealth {
  // server 2.11: `/health/ready` needs no login — `refused` there is a 503 (not ready: a failing check)
  const asked = [input.info, input.stats, input.ready ?? 'skipped'].filter(outcome => outcome !== 'skipped')
  if (!asked.length) return input.versionKnown ? 'ok' : 'down'
  if (asked.every(outcome => outcome === 'failed')) return 'down'
  if (asked.some(outcome => outcome !== 'ok')) return 'partial'
  return input.stats === 'ok' && !input.hasConnections ? 'partial' : 'ok'
}

/** Server 2.11 `/health/live` or `/health/ready`: `ok` (200) or not, and the checks (`mongodb`, `migrations`, `shutdown`). */
export interface ServerHealthAnswer {
  ok: boolean
  checks: Array<{ name: string, ok: boolean, message?: string }>
}

/** A health body read defensively; `status` (the HTTP status) decides `ok` when the body says nothing usable. */
export function healthAnswerOf(body: unknown, status: number): ServerHealthAnswer {
  const record = typeof body === 'object' && body !== null && !Array.isArray(body) ? body as Record<string, unknown> : {}
  const checks = Array.isArray(record.checks)
    ? record.checks.flatMap((check) => {
        if (typeof check !== 'object' || check === null) return []
        const { name, ok, message } = check as Record<string, unknown>
        if (typeof name !== 'string' || !name) return []
        return [{ name, ok: ok === true, ...(typeof message === 'string' && message ? { message } : {}) }]
      })
    : []
  return { ok: status === 200 && record.status !== 'unavailable' && checks.every(check => check.ok), checks }
}

/** The names of the checks that failed — for a "not ready: migrations" text. */
export function failingChecks(answer: ServerHealthAnswer | null | undefined): string[] {
  return (answer?.checks ?? []).filter(check => !check.ok).map(check => check.name)
}
