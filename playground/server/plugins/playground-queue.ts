import { definePlugin } from 'nitro'
import { useRuntimeConfig } from 'nitro/runtime-config'

// Server 3.0 job queue (plan 39): two demo job types for the Queue section of the jobs page — `playgroundFlaky` fails its
// first two attempts, `playgroundAlwaysFails` ends as a dead letter. POST /api/playground/enqueue puts them on the queue.
// The handlers are registered on the core itself, not in a `mongocamp:ready` hook: the core starts with the first
// useMongocampCore() — here in mongocamp-admin.ts, a plugin that runs (and is awaited) before this one, so the ready
// hook would already have fired.
interface QueueServer { queue: { handle: (name: string, run: (job: { payload: unknown, attempt: number }) => Promise<void> | void) => void } }

export default definePlugin(() => {
  if (!useRuntimeConfig().mongocampServer?.enabled) return
  void (useMongocampCore() as unknown as Promise<QueueServer>).then((server) => {
    server.queue.handle('playgroundFlaky', ({ attempt }) => {
      if (attempt < 3) throw new Error(`playground: attempt ${attempt} fails on purpose`)
    })
    server.queue.handle('playgroundAlwaysFails', () => {
      throw new Error('playground: this job always fails')
    })
  }).catch(() => {})
})
