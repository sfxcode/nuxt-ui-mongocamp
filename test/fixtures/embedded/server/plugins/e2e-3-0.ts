import { definePlugin } from 'nitro'

// Server 3.0 test helpers (plan 39 phase 1): the auth mails are kept in memory (the last one per address) for the contract
// tests to read their tokens and codes; a queue handler fails its first two attempts; deliveries of webhooks are recorded.
interface AuthMail { kind: string, to: string, url: string, token: string, code?: string }
interface QueueServer { queue: { handle: (name: string, run: (job: { payload: unknown, attempt: number }) => Promise<void> | void) => void } }
interface Hooks { hook: (name: string, run: (...args: never[]) => unknown) => void }

const store = globalThis as unknown as { __e2eMails?: Map<string, AuthMail>, __e2eHooks?: unknown[], __e2eAttempts?: Map<string, number> }
store.__e2eMails ??= new Map()
store.__e2eHooks ??= []
store.__e2eAttempts ??= new Map()

export default definePlugin((nitroApp) => {
  const hooks = nitroApp.hooks as unknown as Hooks
  hooks.hook('mongocamp:auth:mail', ((mail: AuthMail) => {
    store.__e2eMails!.set(mail.to, mail)
  }) as never)
  hooks.hook('mongocamp:ready', ((server: QueueServer) => {
    server.queue.handle('e2eFlaky', ({ payload, attempt }) => {
      const key = String((payload as { key?: string })?.key)
      store.__e2eAttempts!.set(key, attempt)
      if (attempt < 3) throw new Error(`e2e failure ${attempt}`)
    })
    server.queue.handle('e2eAlwaysFails', () => {
      throw new Error('e2e always fails')
    })
    // server 3.1: a job that runs long enough to be caught `running` (delete ⇒ 409, code 4094)
    server.queue.handle('e2eSlow', () => new Promise<void>(resolve => setTimeout(resolve, 4000)))
  }) as never)
})
