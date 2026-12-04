import { defineHandler } from 'nitro'

// Demo jobs for the queue (playground only): one that succeeds on its third attempt and one that ends failed (dead letter).
export default defineHandler(async () => {
  if (!import.meta.dev) return { enqueued: [] }
  const core = await useMongocampCore() as unknown as { enqueue: (name: string, payload: unknown, options?: object) => Promise<{ id: string }> }
  const backoff = { type: 'fixed', delayMs: 2000 }
  const at = new Date().toISOString()
  const flaky = await core.enqueue('playgroundFlaky', { at }, { retries: 3, backoff })
  const failing = await core.enqueue('playgroundAlwaysFails', { at }, { retries: 1, backoff })
  return { enqueued: [flaky.id, failing.id] }
})
