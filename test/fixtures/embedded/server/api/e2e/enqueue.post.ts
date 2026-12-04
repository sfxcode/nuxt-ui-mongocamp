import { defineHandler } from 'nitro'

// enqueues a test job through the core (plan 39 contract tests)
export default defineHandler(async (event) => {
  const { name, payload, retries } = await event.req.json() as { name: string, payload: unknown, retries?: number }
  const core = await useMongocampCore() as unknown as { enqueue: (name: string, payload: unknown, options?: object) => Promise<unknown> }
  return await core.enqueue(name, payload, { retries: retries ?? 3, backoff: { type: 'fixed', delayMs: 200 } })
})
