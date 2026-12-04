// Own sessions of server 3.0 (`AUTH_SESSIONS=true`): `GET /auth/sessions` answers `{ id, createdAt, lastUsedAt, expiresAt,
// userAgent?, ip?, current }` — pure helpers for the Sessions card of `MongocampAccount`.
import type { Session } from '@sfxcode/nuxt-mongocamp-server'

export interface SessionRow {
  id: string
  current: boolean
  device: string
  ip: string
  createdAt: number
  lastUsedAt: number
  expiresAt: number
}

function time(value: Date | string | undefined): number {
  if (value === undefined) return 0
  const ms = (value instanceof Date ? value : new Date(value)).getTime()
  return Number.isNaN(ms) ? 0 : ms
}

const BROWSERS: [RegExp, string][] = [
  [/Edg(?:e|A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
]
const SYSTEMS: [RegExp, string][] = [
  [/iPhone|iPad|iPod/, 'iOS'],
  [/Android/, 'Android'],
  [/Mac OS X|Macintosh/, 'macOS'],
  [/Windows/, 'Windows'],
  [/CrOS/, 'ChromeOS'],
  [/Linux/, 'Linux'],
]

/** A short name of the client: `Chrome · macOS`, else the agent itself (at most 60 characters), `''` without one. */
export function deviceLabel(userAgent: string | undefined): string {
  const agent = (userAgent ?? '').trim()
  if (!agent) return ''
  const browser = BROWSERS.find(([pattern]) => pattern.test(agent))?.[1]
  const system = SYSTEMS.find(([pattern]) => pattern.test(agent))?.[1]
  if (browser || system) return [browser, system].filter(Boolean).join(' · ')
  return agent.length > 60 ? `${agent.slice(0, 59)}…` : agent
}

/** The current session first, then the most recently used. */
export function sessionRows(sessions: Session[]): SessionRow[] {
  return sessions
    .map(session => ({
      id: session.id,
      current: session.current === true,
      device: deviceLabel(session.userAgent),
      ip: session.ip ?? '',
      createdAt: time(session.createdAt),
      lastUsedAt: time(session.lastUsedAt),
      expiresAt: time(session.expiresAt),
    }))
    .sort((a, b) => Number(b.current) - Number(a.current) || b.lastUsedAt - a.lastUsedAt)
}
