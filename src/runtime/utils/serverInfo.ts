// Pure helpers for MongocampServerInfo (`GET /system/stats`, `/system/capabilities`, server 1.9.0).

/** `3d 4h`, `5h 12m`, `7m 3s`, `42s` — the two biggest non-zero units; `-` for nothing/unknown. */
export function formatUptime(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '-'
  const total = Math.floor(seconds)
  const days = Math.floor(total / 86400)
  const hours = Math.floor((total % 86400) / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  const parts = [[days, 'd'], [hours, 'h'], [minutes, 'm'], [secs, 's']] as const
  const shown = parts.filter(([value]) => value > 0).slice(0, 2).map(([value, unit]) => `${value}${unit}`)
  return shown.length ? shown.join(' ') : '0s'
}

/** Thousands separators without a locale dependency (the counters run into the millions). */
export function formatCount(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '-'
  return Math.trunc(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

/** Share of connections in use, 0–100 (`current` against `current + available`); `null` if nothing is known. */
export function connectionUsage(current: number | null | undefined, available: number | null | undefined): number | null {
  if (current == null || available == null) return null
  const total = current + available
  return total > 0 ? Math.round((current / total) * 100) : null
}

export const OP_COUNTER_KEYS = ['insert', 'query', 'update', 'delete', 'getmore', 'command'] as const
export type OpCounterKey = typeof OP_COUNTER_KEYS[number]

export interface CoreVersion {
  name: string
  version: string
  /** The core's version is not the application's (an application that embeds the core under its own name and version). */
  differs: boolean
}

/**
 * The server core named by `GET /version` (server 2.8 `core: { name, version }`), or `null` when the answer has none or an
 * unusable one. `differs` compares the versions only — the stock server is `mongocamp-nitro-server` on
 * `@sfxcode/mongocamp-server-core` of the same version.
 */
export function coreVersionOf(version: unknown): CoreVersion | null {
  if (typeof version !== 'object' || version === null) return null
  const { core, version: appVersion } = version as { core?: unknown, version?: unknown }
  if (typeof core !== 'object' || core === null) return null
  const { name, version: coreVersion } = core as { name?: unknown, version?: unknown }
  if (typeof name !== 'string' || name === '' || typeof coreVersion !== 'string' || coreVersion === '') return null
  return { name, version: coreVersion, differs: coreVersion !== appVersion }
}
