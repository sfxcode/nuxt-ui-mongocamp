import { computed } from 'vue'
import { useMongocampClientApi, useMongocampProxyMode, useMongocampStorage, useState } from '#imports'

const REQUEST_TIMEOUT_MS = 15_000

export type SelfStatus = 'idle' | 'loading' | 'ready' | 'failed'

interface SelfCache {
  status: SelfStatus
  userId: string
}

// the proxy's api key does not change while the app runs: one request, shared by every caller
let inFlight: Promise<void> | undefined

/**
 * Who "I" am, for UI decisions such as protecting one's own row: the signed-in user in session mode (no request), or in
 * server proxy mode the user that owns the server's api key — `GET /auth/profile` through the proxy, asked once per app.
 * `userId` is empty while unknown (no session, pending, failed). `load()` never throws.
 */
export function useMongocampSelf() {
  const isProxyMode = useMongocampProxyMode()
  const storage = useMongocampStorage()
  const cache = useState<SelfCache>('mongocamp-self', () => ({ status: 'idle', userId: '' }))

  const userId = computed(() => (isProxyMode ? cache.value?.userId ?? '' : storage.value?.profile?.user ?? ''))
  const status = computed<SelfStatus>(() => (isProxyMode ? cache.value?.status ?? 'idle' : 'ready'))

  async function load(): Promise<void> {
    if (!isProxyMode || cache.value?.status === 'ready') return
    if (inFlight) return inFlight
    const { authApi } = useMongocampClientApi()
    cache.value = { status: 'loading', userId: '' }
    inFlight = (async () => {
      try {
        const profile = await authApi.userProfile({ signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
        cache.value = { status: 'ready', userId: typeof profile?.user === 'string' ? profile.user : '' }
      }
      catch {
        cache.value = { status: 'failed', userId: '' }
      }
      finally {
        inFlight = undefined
      }
    })()
    return inFlight
  }

  return { userId, status, load }
}
