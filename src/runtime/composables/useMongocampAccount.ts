import { ref } from 'vue'
import { useI18n, useMongocampClientApi, useMongocampStorage, useToast } from '#imports'
import { useMongocampError } from './useMongocampError'
import type { UserProfile } from '@sfxcode/nuxt-mongocamp-server'

export function useMongocampAccount() {
  const { t } = useI18n()
  const { authApi } = useMongocampClientApi()
  const toast = useToast()
  const { describeServerError } = useMongocampError()

  const changingPassword = ref(false)

  async function fetchProfile(): Promise<UserProfile> {
    return authApi.userProfile()
  }

  /** Server 3.6: the own password needs the current one (400 without, a wrong one is kind `wrongPassword`). */
  async function changePassword(password: string, currentPassword: string): Promise<boolean> {
    changingPassword.value = true
    try {
      const result = await authApi.updatePassword({ passwordUpdateRequest: { password, currentPassword } })
      toast.add({ title: t('nuxtUiMongocamp.account.passwordChangedTitle'), description: t('nuxtUiMongocamp.account.passwordChangedDescription'), color: 'success' })
      return result.value
    }
    catch (e) {
      const described = await describeServerError(e, 'nuxtUiMongocamp.account.changeFailedFallback')
      toast.add({ title: t('nuxtUiMongocamp.account.changeFailedTitle'), description: described.message, color: 'error' })
      return false
    }
    finally {
      changingPassword.value = false
    }
  }

  /** Server 3.6: needs the current password; the key is answered once, the server stores only its hash. Rejects on a refusal. */
  async function regenerateApiKey(currentPassword: string): Promise<string> {
    const result = await authApi.generateNewApiKey({ currentPasswordRequest: { currentPassword } })
    return result.value
  }

  /**
   * Server 3.1 `PATCH /auth/profile`: the signed-in user's own display name (trimmed; empty removes it). Rejects on a refusal
   * (404 = the server has no own-profile route, e.g. not `AUTH_HANDLER=mongo`). The stored session profile follows.
   */
  async function updateDisplayName(displayName: string): Promise<UserProfile> {
    const name = displayName.trim()
    const profile = await authApi.updateProfile({ profileUpdateRequest: { displayName: name === '' ? null : name } }, { signal: AbortSignal.timeout(15_000) })
    const storage = useMongocampStorage()
    const stored = storage.value?.profile
    if (stored && stored.user === profile.user) {
      const { displayName: _old, ...rest } = stored as UserProfile
      storage.value.profile = profile.displayName ? { ...rest, displayName: profile.displayName } : rest
    }
    return profile
  }

  return { changingPassword, fetchProfile, changePassword, regenerateApiKey, updateDisplayName }
}
