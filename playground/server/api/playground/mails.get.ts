import { defineHandler } from 'nitro'

// The last auth mail per address (dev only) — for trying the flows without a mail server.
export default defineHandler(() => {
  if (!import.meta.dev) return []
  const store = globalThis as unknown as { __playgroundMails?: Map<string, unknown> }
  return [...(store.__playgroundMails?.values() ?? [])]
})
