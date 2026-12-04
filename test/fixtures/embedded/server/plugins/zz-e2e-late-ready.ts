import { definePlugin } from 'nitro'

// Server 3.1 contract (plan 40): a `mongocamp:ready` listener registered only after the core is up is still called (3.0
// fired the hook once, when the first useMongocampCore() created the core, and a late listener never ran).
interface QueueServer { queue: { handle: (name: string, run: () => void) => void } }
interface Hooks { hook: (name: string, run: (...args: never[]) => unknown) => void }

export default definePlugin(async (nitroApp) => {
  await useMongocampCore()
  ;(nitroApp.hooks as unknown as Hooks).hook('mongocamp:ready', ((server: QueueServer) => {
    server.queue.handle('e2eLateReady', () => {})
  }) as never)
})
