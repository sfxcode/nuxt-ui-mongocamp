// The job queue of server 3.0 (`GET /system/queue`, administrators): one-off jobs with retries; a job that used up its
// attempts stays `failed` (dead letter) until it is retried or deleted. Pure helpers for `MongocampJobQueue`.
import type { QueuedJob } from '@sfxcode/nuxt-mongocamp-server'

export const QUEUE_STATES = ['pending', 'running', 'done', 'failed'] as const
export type QueueState = typeof QUEUE_STATES[number]

export interface QueueRow {
  id: string
  name: string
  state: QueueState | string
  attempts: number
  maxAttempts: number
  runAt: number
  createdAt: number
  finishedAt: number
  lastError: string
  /** the payload as JSON text — shown only on demand (it can carry what the job needs, e.g. an auth mail's link) */
  payload: string
  key: string
}

function time(value: Date | string | undefined): number {
  if (value === undefined) return 0
  const ms = (value instanceof Date ? value : new Date(value)).getTime()
  return Number.isNaN(ms) ? 0 : ms
}

function payloadText(payload: unknown): string {
  if (payload === undefined || payload === null) return ''
  try {
    return JSON.stringify(payload, null, 2) ?? ''
  }
  catch {
    return String(payload)
  }
}

export function queueRow(job: QueuedJob): QueueRow {
  return {
    id: job.id,
    name: job.name,
    state: job.state,
    attempts: Number(job.attempts) || 0,
    maxAttempts: Number(job.maxAttempts) || 0,
    runAt: time(job.runAt),
    createdAt: time(job.createdAt),
    finishedAt: time(job.finishedAt),
    lastError: job.lastError ?? '',
    payload: payloadText(job.payload),
    key: job.key ?? '',
  }
}

/** Badge colour of a state: a dead letter stands out, done is quiet. */
export function queueStateColor(state: string): 'error' | 'info' | 'warning' | 'success' | 'neutral' {
  switch (state) {
    case 'failed': return 'error'
    case 'running': return 'info'
    case 'pending': return 'warning'
    case 'done': return 'success'
    default: return 'neutral'
  }
}

/** A failed job can be retried; anything but a running job can be deleted (the server refuses a running one with 404). */
export function queueActions(row: Pick<QueueRow, 'state'>): { retry: boolean, remove: boolean } {
  return { retry: row.state === 'failed', remove: row.state !== 'running' }
}
