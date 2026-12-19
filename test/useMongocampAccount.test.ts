import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockAuthApi = {
  userProfile: vi.fn(),
  updatePassword: vi.fn(),
  generateNewApiKey: vi.fn(),
  updateProfile: vi.fn(),
}

const storage = { value: { token: 't', profile: { user: 'alice', isAdmin: false, displayName: 'Old' } as Record<string, unknown> } }

const mockToastAdd = vi.fn()

vi.mock('#imports', () => ({
  useI18n: () => ({ t: (key: string) => key }),
  useMongocampClientApi: () => ({ authApi: mockAuthApi }),
  useToast: () => ({ add: mockToastAdd }),
  useMongocampStorage: () => storage,
}))

const { useMongocampAccount } = await import('../src/runtime/composables/useMongocampAccount')

beforeEach(() => {
  vi.clearAllMocks()
})

describe('fetchProfile', () => {
  it('calls authApi.userProfile with no arguments and returns the profile', async () => {
    const profile = { user: 'alice', isAdmin: false }
    mockAuthApi.userProfile.mockResolvedValueOnce(profile)

    const { fetchProfile } = useMongocampAccount()
    const result = await fetchProfile()

    expect(mockAuthApi.userProfile).toHaveBeenCalledWith()
    expect(result).toBe(profile)
  })
})

describe('changePassword', () => {
  it('nests the password under passwordUpdateRequest, tracks loading, and shows a success toast', async () => {
    mockAuthApi.updatePassword.mockResolvedValueOnce({ value: true })

    const { changePassword, changingPassword } = useMongocampAccount()
    const promise = changePassword('new-password', 'old-password')
    expect(changingPassword.value).toBe(true)
    const result = await promise

    expect(mockAuthApi.updatePassword).toHaveBeenCalledWith({ passwordUpdateRequest: { password: 'new-password', currentPassword: 'old-password' } })
    expect(result).toBe(true)
    expect(changingPassword.value).toBe(false)
    expect(mockToastAdd).toHaveBeenCalledWith(expect.objectContaining({ color: 'success' }))
  })

  it('shows an error toast, clears loading state and returns false when the call fails', async () => {
    mockAuthApi.updatePassword.mockRejectedValueOnce(new Error('boom'))

    const { changePassword, changingPassword } = useMongocampAccount()
    const result = await changePassword('new-password', 'old-password')

    expect(result).toBe(false)
    expect(changingPassword.value).toBe(false)
    expect(mockToastAdd).toHaveBeenCalledWith(expect.objectContaining({ color: 'error' }))
  })
})

describe('regenerateApiKey', () => {
  it('sends the current password (server 3.6) and returns the new key', async () => {
    mockAuthApi.generateNewApiKey.mockResolvedValueOnce({ value: 'new-api-key' })

    const { regenerateApiKey } = useMongocampAccount()
    const result = await regenerateApiKey('my-password')

    expect(mockAuthApi.generateNewApiKey).toHaveBeenCalledWith({ currentPasswordRequest: { currentPassword: 'my-password' } })
    expect(result).toBe('new-api-key')
  })
})

describe('updateDisplayName (server 3.1)', () => {
  it('patches the trimmed name and updates the stored session profile', async () => {
    mockAuthApi.updateProfile.mockResolvedValueOnce({ user: 'alice', isAdmin: false, displayName: 'Alice' })
    const profile = await useMongocampAccount().updateDisplayName('  Alice ')
    expect(mockAuthApi.updateProfile.mock.calls[0]![0]).toEqual({ profileUpdateRequest: { displayName: 'Alice' } })
    expect(mockAuthApi.updateProfile.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal)
    expect(profile.displayName).toBe('Alice')
    expect(storage.value.profile).toEqual({ user: 'alice', isAdmin: false, displayName: 'Alice' })
  })

  it('an empty name removes it (null), also from the session profile; a refusal rejects', async () => {
    mockAuthApi.updateProfile.mockResolvedValueOnce({ user: 'alice', isAdmin: false })
    await useMongocampAccount().updateDisplayName('  ')
    expect(mockAuthApi.updateProfile.mock.calls[0]![0]).toEqual({ profileUpdateRequest: { displayName: null } })
    expect(storage.value.profile).not.toHaveProperty('displayName')
    mockAuthApi.updateProfile.mockRejectedValueOnce(new Error('nope'))
    await expect(useMongocampAccount().updateDisplayName('x')).rejects.toThrow('nope')
  })
})
