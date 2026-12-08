import { computed } from 'vue'
import { useMongocampStorage, useState } from '#imports'
import { ACT_AS_STATE_KEY, NO_ACT_AS, activeTarget } from '../utils/actAs'
import type { ActAsState } from '../utils/actAs'
import { useMongocampProxyMode } from './useMongocampProxyMode'

/**
 * "Write as another user" (server 2.8, `X-AUTH-ACT-AS`) for administrators: while a target is set, every write the module
 * sends carries the header, so `createdBy`/`owner` become that user and the audit record names the administrator as
 * `actedBy`. **Permissions stay the administrator's** — it is attribution, not a way to test what the user may do.
 * Session mode only (the proxy would have to forward and authorise the header itself); never stored — a reload, a logout
 * or another signed-in user ends it. `set` returns `false` (and clears) for an empty name, the own user, or when the user is
 * not known to be an administrator.
 */
export function useMongocampActAs() {
  const state = useState<ActAsState>(ACT_AS_STATE_KEY, () => ({ ...NO_ACT_AS }))
  const storage = useMongocampStorage()
  const isProxyMode = useMongocampProxyMode()

  const self = computed(() => storage.value?.profile?.user ?? '')
  const available = computed(() => !isProxyMode && storage.value?.profile?.isAdmin === true)
  const target = computed(() => (available.value ? activeTarget(state.value, self.value) : ''))
  const active = computed(() => target.value !== '')

  function clear() {
    state.value = { ...NO_ACT_AS }
  }

  function set(userId: string): boolean {
    const id = userId.trim()
    if (!available.value || !id || id === self.value) {
      clear()
      return false
    }
    state.value = { target: id, by: self.value }
    return true
  }

  return { target, active, available, set, clear }
}
