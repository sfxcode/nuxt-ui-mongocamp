import { defineHandler } from 'nitro'
import { consola } from 'consola'

// Demo receiver of the webhooks page (playground only): logs every delivery; `?fail=1` answers 500 so the deliveries drawer
// shows a failure and the retries of the queue.
export default defineHandler(async (event) => {
  const fail = new URL(event.req.url).searchParams.get('fail') === '1'
  const body = await event.req.json().catch(() => ({})) as { collection?: string }
  consola.info(`[webhook] ${event.req.headers.get('x-mongocamp-event')} ${body.collection ?? ''} delivery ${event.req.headers.get('x-mongocamp-delivery')}${fail ? ' → 500' : ''}`)
  if (fail) return new Response('failing on purpose', { status: 500 })
  return { ok: true }
})
