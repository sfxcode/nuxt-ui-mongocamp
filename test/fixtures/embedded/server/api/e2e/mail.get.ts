import { defineHandler } from 'nitro'

// the last auth mail sent to `?to=` (plan 39 contract tests)
export default defineHandler((event) => {
  const to = new URL(event.req.url).searchParams.get('to') ?? ''
  const mails = (globalThis as unknown as { __e2eMails?: Map<string, unknown> }).__e2eMails
  return mails?.get(to) ?? null
})
