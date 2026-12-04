import { definePlugin } from 'nitro'
import { consola } from 'consola'

// Server 3.0 auth flows (plan 39): the server sends no mail itself. The playground prints every mail (verification, reset,
// invitation, login link + code) to the console and keeps the last one per address for /api/playground/mails (dev only).
interface AuthMail { kind: string, to: string, url: string, code?: string, expiresAt?: string }
interface Hooks { hook: (name: string, run: (...args: never[]) => unknown) => void }

const store = globalThis as unknown as { __playgroundMails?: Map<string, AuthMail & { at: string }> }
store.__playgroundMails ??= new Map()

export default definePlugin((nitroApp) => {
  (nitroApp.hooks as unknown as Hooks).hook('mongocamp:auth:mail', ((mail: AuthMail) => {
    store.__playgroundMails!.set(mail.to, { kind: mail.kind, to: mail.to, url: mail.url, code: mail.code, expiresAt: mail.expiresAt, at: new Date().toISOString() })
    consola.box(`[auth mail] ${mail.kind} to ${mail.to}\n${mail.url}${mail.code ? `\ncode ${mail.code}` : ''}`)
  }) as never)
})
