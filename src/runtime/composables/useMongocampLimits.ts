import { computed } from 'vue'
import { useMongocampClientApi, useMongocampStorage, useState } from '#imports'
import { normalizeLimits } from '../utils/serverLimits'
import type { ServerLimits } from '../utils/serverLimits'
import { authFeaturesOf, type AuthFeatures } from '../utils/authFlows'

const REQUEST_TIMEOUT_MS = 15_000

export type LimitsStatus = 'idle' | 'loading' | 'ready' | 'failed'

interface LimitsCache {
  // whose answer this is — another user (or a logout) starts empty
  user: string
  status: LimitsStatus
  limits: ServerLimits
  /** server 3.1: the announced auth flows (`undefined` until loaded) */
  authFeatures?: AuthFeatures
}

// one request in flight per user, shared by every caller
const inFlight = new Map<string, Promise<void>>()

/**
 * The limits of the server (2.6, `GET /system/capabilities`): **asked once per signed-in user** and shared by every
 * component. `limits` holds only the limits that are on; until it is loaded (or after a failure) it is empty, so callers
 * treat "unknown" like "no limit" — the server still refuses what is too large. `load()` never throws.
 */
export function useMongocampLimits() {
  const { systemApi } = useMongocampClientApi()
  const storage = useMongocampStorage()
  const cache = useState<LimitsCache>('mongocamp-limits', () => ({ user: '', status: 'idle', limits: {} }))
  const currentUser = () => storage.value?.profile?.user ?? ''
  const mine = () => (cache.value && cache.value.user === currentUser() ? cache.value : undefined)

  const limits = computed<ServerLimits>(() => mine()?.limits ?? {})
  /** Server 3.1 `features`: which auth flows are on; `undefined` while unknown (not loaded, failed, logged out). */
  const authFeatures = computed<AuthFeatures | undefined>(() => mine()?.authFeatures)
  const status = computed<LimitsStatus>(() => mine()?.status ?? 'idle')

  function write(user: string, value: Omit<LimitsCache, 'user'>) {
    // an answer for a user who is no longer signed in belongs to nobody
    if (currentUser() === user) cache.value = { user, ...value }
  }

  async function load(force = false): Promise<void> {
    const user = currentUser()
    const running = inFlight.get(user)
    if (running) return running
    if (!force && mine()?.status === 'ready') return
    write(user, { status: 'loading', limits: mine()?.limits ?? {}, authFeatures: mine()?.authFeatures })
    const run = (async () => {
      try {
        const capabilities = await systemApi.systemCapabilities({ signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
        write(user, { status: 'ready', limits: normalizeLimits((capabilities as { limits?: unknown }).limits), authFeatures: authFeaturesOf((capabilities as { features?: unknown }).features) })
      }
      catch {
        write(user, { status: 'failed', limits: mine()?.limits ?? {}, authFeatures: mine()?.authFeatures })
      }
      finally {
        inFlight.delete(user)
      }
    })()
    inFlight.set(user, run)
    return run
  }

  return { limits, authFeatures, status, load }
}
