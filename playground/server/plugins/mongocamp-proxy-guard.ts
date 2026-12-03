import type { H3Event } from 'h3'
import { createError } from 'h3'
import { definePlugin } from 'nitro'
import { useNitroHooks } from 'nitro/app'

// Working example of the `mongocamp-proxy:authorize` guard hook from the "Server Proxy Auth"
// guide — only active when MONGOCAMP_PROXY_SHARED_SECRET is set, so the playground's default
// (login-based) workflow is unaffected when server proxy mode isn't being demoed.
//
// `NitroApp['hooks']` doesn't know about this module's hook name, so it's reached through a
// small local interface instead of an `any` cast.
interface MongocampProxyHooks {
  hook: (name: 'mongocamp-proxy:authorize', fn: (event: H3Event) => void | Promise<void>) => void
}

export default definePlugin(() => {
  const sharedSecret = process.env.MONGOCAMP_PROXY_SHARED_SECRET
  if (!sharedSecret) return

  const hooks = useNitroHooks() as unknown as MongocampProxyHooks
  hooks.hook('mongocamp-proxy:authorize', (event) => {
    // server 2.11 signed file links are opened by whoever got the link: the token is the permission (signature + expiry
    // checked by the server, revocable per bucket)
    if (event.req.method === 'GET' && new URL(event.req.url).pathname.includes('/files/signed/')) return
    if (event.req.headers.get('x-mongocamp-proxy-secret') !== sharedSecret) {
      throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
    }
  })
})
