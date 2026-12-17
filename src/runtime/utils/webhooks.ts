// Outbound webhooks of server 3.0 (`/system/webhooks`, administrators): a signed POST per document event, retried through
// the queue. Pure helpers for `MongocampWebhooks`.
import type { Webhook, WebhookDelivery, WebhookRequest } from '@sfxcode/nuxt-mongocamp-server'

export const WEBHOOK_EVENTS = ['document:create', 'document:update', 'document:delete', 'document:restore'] as const
export const ALL_EVENTS = '*'
/** Server 3.5: the bounds of a webhook's own timeout (ms); without one the server's `WEBHOOKS_TIMEOUT` (10 s) applies. */
export const WEBHOOK_TIMEOUT_MIN_MS = 100
export const WEBHOOK_TIMEOUT_MAX_MS = 60_000

export interface WebhookRow {
  id: string
  url: string
  /** `['*']` = every event */
  events: string[]
  /** empty = every collection (absent and `[]` mean the same on the server) */
  collections: string[]
  active: boolean
  includeDocuments: boolean
  /** own delivery timeout in ms (server 3.5); `null` = the server's default */
  timeoutMs: number | null
  failures: number
  /** switched off by the server after WEBHOOKS_DISABLE_AFTER failed deliveries in a row (ms, 0 = not) */
  disabledAt: number
  createdAt: number
  /** declared in code (`server.use(webhooks([...]))`) — not changeable over the API */
  declared: boolean
}

export interface WebhookForm {
  url: string
  /** every event when it holds `*` */
  events: string[]
  collections: string[]
  includeDocuments: boolean
  active: boolean
  /** `null` = the server's default */
  timeoutMs: number | null
}

export type WebhookFormProblem = 'url' | 'urlScheme' | 'urlCredentials' | 'events' | 'timeout'

function time(value: Date | string | undefined): number {
  if (value === undefined) return 0
  const ms = (value instanceof Date ? value : new Date(value)).getTime()
  return Number.isNaN(ms) ? 0 : ms
}

export function webhookRow(webhook: Webhook): WebhookRow {
  return {
    id: webhook.id,
    url: webhook.url,
    events: [...(webhook.events ?? [])],
    collections: [...(webhook.collections ?? [])],
    active: webhook.active === true,
    includeDocuments: webhook.includeDocuments === true,
    timeoutMs: typeof webhook.timeoutMs === 'number' && Number.isFinite(webhook.timeoutMs) ? webhook.timeoutMs : null,
    failures: Number(webhook.failures) || 0,
    disabledAt: time(webhook.disabledAt),
    createdAt: time(webhook.createdAt),
    declared: webhook.declared === true,
  }
}

export function emptyWebhookForm(): WebhookForm {
  return { url: '', events: [ALL_EVENTS], collections: [], includeDocuments: false, active: true, timeoutMs: null }
}

export function webhookForm(row: WebhookRow): WebhookForm {
  return { url: row.url, events: [...row.events], collections: [...row.collections], includeDocuments: row.includeDocuments, active: row.active, timeoutMs: row.timeoutMs ?? null }
}

/** What the server would refuse (or the form cannot send): an http(s) URL without credentials, at least one event. */
export function webhookFormProblems(form: WebhookForm): WebhookFormProblem[] {
  const problems: WebhookFormProblem[] = []
  let url: URL | undefined
  try {
    url = new URL(form.url.trim())
  }
  catch {
    problems.push('url')
  }
  if (url && url.protocol !== 'http:' && url.protocol !== 'https:') problems.push('urlScheme')
  if (url && (url.username || url.password)) problems.push('urlCredentials')
  if (!form.events.length) problems.push('events')
  const { timeoutMs } = form
  if (timeoutMs != null && (!Number.isInteger(timeoutMs) || timeoutMs < WEBHOOK_TIMEOUT_MIN_MS || timeoutMs > WEBHOOK_TIMEOUT_MAX_MS)) problems.push('timeout')
  return problems
}

/** `*` wins over single events; the order of `WEBHOOK_EVENTS` otherwise. */
export function normalizeEvents(events: string[]): string[] {
  if (events.includes(ALL_EVENTS)) return [ALL_EVENTS]
  return WEBHOOK_EVENTS.filter(event => events.includes(event))
}

/** The create body (no `active` — a new webhook is on) or, given the original, only the changed fields. */
export function webhookRequest(form: WebhookForm, original?: WebhookForm): WebhookRequest {
  const next = {
    url: form.url.trim(),
    events: normalizeEvents(form.events),
    collections: [...new Set(form.collections.map(name => name.trim()).filter(Boolean))].sort(),
    includeDocuments: form.includeDocuments,
    active: form.active,
    timeoutMs: form.timeoutMs ?? null,
  }
  if (!original) {
    const { active: _active, collections, timeoutMs, ...rest } = next
    return { ...rest, ...(collections.length ? { collections } : {}), ...(timeoutMs !== null ? { timeoutMs } : {}) }
  }
  const before = { ...original, events: normalizeEvents(original.events), collections: [...original.collections].sort() }
  const changes: WebhookRequest = {}
  if (next.url !== before.url) changes.url = next.url
  if (next.events.join() !== before.events.join()) changes.events = next.events
  if (next.collections.join() !== before.collections.join()) changes.collections = next.collections
  if (next.includeDocuments !== before.includeDocuments) changes.includeDocuments = next.includeDocuments
  if (next.active !== before.active) changes.active = next.active
  // `null` removes the timeout again (server 3.5)
  if (next.timeoutMs !== (before.timeoutMs ?? null)) changes.timeoutMs = next.timeoutMs
  return changes
}

export interface DeliveryRow {
  id: string
  event: string
  collection: string
  attempt: number
  ok: boolean
  status: number
  error: string
  durationMs: number
  at: number
  jobId: string
}

export function deliveryRow(delivery: WebhookDelivery): DeliveryRow {
  return {
    id: delivery.id,
    event: delivery.event,
    collection: delivery.collection,
    attempt: Number(delivery.attempt) || 0,
    ok: delivery.ok === true,
    status: Number(delivery.status) || 0,
    error: delivery.error ?? '',
    durationMs: Number(delivery.durationMs) || 0,
    at: time(delivery.at),
    jobId: delivery.jobId,
  }
}
