import type { Webhook, WebhookRequest } from '@sfxcode/nuxt-mongocamp-server'
import { useMongocampClientApi } from '#imports'
import { ignoringNotFound } from '../utils/serverError'
import { deliveryRow, webhookRow, type DeliveryRow, type WebhookRow } from '../utils/webhooks'

const REQUEST_TIMEOUT_MS = 15_000

function withTimeout(signal?: AbortSignal): RequestInit {
  return { signal: signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
}

/**
 * Outbound webhooks of server 3.0 (administrators). `create` answers the webhook **with its `secret`** — the only time the
 * server sends it (list/get/update never do). Declared webhooks (in code) are listed with `declared: true` and cannot be
 * changed over the API. `remove` treats an unknown webhook (404) as removed.
 */
export function useMongocampWebhooks() {
  const { systemApi } = useMongocampClientApi()

  async function list(signal?: AbortSignal): Promise<WebhookRow[]> {
    return (await systemApi.listWebhooks(withTimeout(signal))).map(webhookRow)
  }

  async function create(request: WebhookRequest): Promise<{ row: WebhookRow, secret: string }> {
    const webhook: Webhook = await systemApi.createWebhook({ webhookRequest: request }, withTimeout())
    return { row: webhookRow(webhook), secret: webhook.secret ?? '' }
  }

  async function update(id: string, changes: WebhookRequest): Promise<WebhookRow> {
    return webhookRow(await systemApi.updateWebhook({ webhookId: id, webhookRequest: changes }, withTimeout()))
  }

  async function remove(id: string): Promise<void> {
    await ignoringNotFound(() => systemApi.deleteWebhook({ webhookId: id }, withTimeout()))
  }

  /** The latest deliveries (the server keeps 7 days), newest first. */
  async function deliveries(id: string, options: { rowsPerPage?: number, signal?: AbortSignal } = {}): Promise<DeliveryRow[]> {
    const rows = await systemApi.listWebhookDeliveries({ webhookId: id, rowsPerPage: options.rowsPerPage ?? 50 }, withTimeout(options.signal))
    return rows.map(deliveryRow).sort((a, b) => b.at - a.at)
  }

  return { list, create, update, remove, deliveries }
}
