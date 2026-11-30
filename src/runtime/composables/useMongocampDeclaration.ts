import { computed } from 'vue'
import { useMongocampClientApi, useMongocampStorage, useState } from '#imports'
import { isNotFound } from '../utils/serverError'
import { normalizeDeclaration } from '../utils/declaration'
import type { Declaration } from '../utils/declaration'

const REQUEST_TIMEOUT_MS = 15_000

export type DeclarationStatus = 'idle' | 'loading' | 'ready' | 'failed'

interface Entry {
  status: DeclarationStatus
  declaration: Declaration | null
}

interface DeclarationCache {
  // whose answers these are — another user (or a logout) starts empty
  user: string
  entries: Record<string, Entry>
}

// requests in flight per user and collection, shared by every caller
const inFlight = new Map<string, Promise<void>>()

/**
 * The declaration of a collection (server 2.3: behaviours, system and protected fields), **asked once per collection and
 * signed-in user** and shared by every component (a `useState` cache). `declaration` is `null` for a collection that is not
 * declared (the server's 404) — and also while loading or after a failure, so callers treat "unknown" like "not declared":
 * fail-open for display, never block a write. `load()` never throws.
 */
export function useMongocampDeclaration(collection: string | (() => string)) {
  const { collectionApi } = useMongocampClientApi()
  const storage = useMongocampStorage()
  const cache = useState<DeclarationCache>('mongocamp-declarations', () => ({ user: '', entries: {} }))
  const name = () => (typeof collection === 'function' ? collection() : collection)
  const currentUser = () => storage.value?.profile?.user ?? ''

  // `clearNuxtState` leaves the state undefined under mounted components: read it as empty
  const state = (): DeclarationCache => cache.value ?? { user: '', entries: {} }
  const entry = (): Entry | undefined => (state().user === currentUser() ? state().entries[name()] : undefined)
  const declaration = computed<Declaration | null>(() => entry()?.declaration ?? null)
  const status = computed<DeclarationStatus>(() => entry()?.status ?? 'idle')

  function write(user: string, key: string, value: Entry) {
    // an answer for a user who is no longer signed in belongs to nobody
    if (currentUser() !== user) return
    const entries = state().user === user ? state().entries : {}
    cache.value = { user, entries: { ...entries, [key]: value } }
  }

  async function load(force = false): Promise<void> {
    const key = name()
    if (!key) return
    const user = currentUser()
    const flightKey = `${user}\u0000${key}`
    const running = inFlight.get(flightKey)
    if (running) return running
    if (!force && entry()?.status === 'ready') return
    write(user, key, { status: 'loading', declaration: entry()?.declaration ?? null })
    const run = (async () => {
      try {
        const response = await collectionApi.getCollectionDeclarationRaw({ collectionName: key }, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
        write(user, key, { status: 'ready', declaration: normalizeDeclaration(await response.raw.json()) })
      }
      catch (error) {
        // 404: the collection is not declared — a real answer, not a failure
        write(user, key, isNotFound(error) ? { status: 'ready', declaration: null } : { status: 'failed', declaration: null })
      }
      finally {
        inFlight.delete(flightKey)
      }
    })()
    inFlight.set(flightKey, run)
    return run
  }

  /** Forgets one collection (default: the current one) so the next `load()` asks again. */
  function invalidate(target: string = name()) {
    if (state().user !== currentUser()) return
    const { [target]: _dropped, ...rest } = state().entries
    cache.value = { user: state().user, entries: rest }
  }

  return { declaration, status, load, invalidate }
}
