import { defineHandler } from 'nitro'

// a webhook receiver: records headers and body; `?fail=1` answers 500 (plan 39 contract tests)
export default defineHandler(async (event) => {
  const url = new URL(event.req.url)
  const store = globalThis as unknown as { __e2eHooks?: unknown[] }
  store.__e2eHooks ??= []
  store.__e2eHooks.push({ headers: Object.fromEntries(event.req.headers), body: await event.req.text() })
  if (url.searchParams.get('fail') === '1') return new Response('nope', { status: 500 })
  return { ok: true }
})
