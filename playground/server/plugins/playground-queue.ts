import { definePlugin } from 'nitro'

// Server 3.0 job queue (plan 39): two demo job types for the Queue section of the jobs page — `playgroundFlaky` fails its
// first two attempts, `playgroundAlwaysFails` ends as a dead letter. POST /api/playground/enqueue puts them on the queue.
// The documented `mongocamp:ready` hook: since server 3.1 it also reaches a listener added after the core started (here
// mongocamp-admin.ts starts it first; 3.0 never called such a late listener).
interface QueueServer { queue: { handle: (name: string, run: (job: { payload: unknown, attempt: number }) => Promise<void> | void) => void } }
interface Hooks { hook: (name: string, run: (...args: never[]) => unknown) => void }

export default definePlugin((nitroApp) => {
  (nitroApp.hooks as unknown as Hooks).hook('mongocamp:ready', ((server: QueueServer) => {
    server.queue.handle('playgroundFlaky', ({ attempt }) => {
      if (attempt < 3) throw new Error(`playground: attempt ${attempt} fails on purpose`)
    })
    server.queue.handle('playgroundAlwaysFails', () => {
      throw new Error('playground: this job always fails')
    })
  }) as never)
})
