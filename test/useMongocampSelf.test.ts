import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const mockUserProfile = vi.fn()
const mockState = ref<{ token?: string, profile?: { user: string, roles?: string[] } }>({})
const mockCache = ref<unknown>(undefined)
let mockProxyMode = false

vi.mock('#imports', () => ({
  useMongocampClientApi: () => ({ authApi: { userProfile: mockUserProfile } }),
  useMongocampStorage: () => mockState,
  useMongocampProxyMode: () => mockProxyMode,
  useState: (_key: string, init: () => unknown) => {
    if (mockCache.value === undefined) mockCache.value = init()
    return mockCache
  },
}))

const { useMongocampSelf } = await import('../src/runtime/composables/useMongocampSelf')

beforeEach(() => {
  vi.resetAllMocks()
  mockCache.value = undefined
  mockProxyMode = false
  mockState.value = { token: 't', profile: { user: 'carol', roles: ['support'] } }
  mockUserProfile.mockResolvedValue({ user: 'key-user', isAdmin: true, roles: ['adminRole'] })
})

describe('useMongocampSelf', () => {
  it('session mode: the signed-in user, without a request', async () => {
    const { userId, status, load } = useMongocampSelf()
    await load()
    expect(userId.value).toBe('carol')
    expect(useMongocampSelf().roles.value).toEqual(['support'])
    expect(status.value).toBe('ready')
    expect(mockUserProfile).not.toHaveBeenCalled()
  })

  it('session mode: nobody after a logout (blank profile, empty token)', () => {
    mockState.value = { token: '', profile: { user: '' } }
    const { userId } = useMongocampSelf()
    expect(userId.value).toBe('')
  })

  it('proxy mode: the user of the api key, asked once for every caller', async () => {
    mockProxyMode = true
    const a = useMongocampSelf()
    const b = useMongocampSelf()
    expect(a.status.value).toBe('idle')
    await Promise.all([a.load(), b.load()])
    await a.load()
    expect(mockUserProfile).toHaveBeenCalledTimes(1)
    expect(b.userId.value).toBe('key-user')
    expect(b.roles.value).toEqual(['adminRole'])
    expect(a.status.value).toBe('ready')
  })

  it('proxy mode: never throws, a failure leaves the user unknown', async () => {
    mockProxyMode = true
    mockUserProfile.mockRejectedValueOnce(new Error('offline'))
    const { userId, status, load } = useMongocampSelf()
    await expect(load()).resolves.toBeUndefined()
    expect(status.value).toBe('failed')
    expect(userId.value).toBe('')
    expect(useMongocampSelf().roles.value).toEqual([])
  })

  it('proxy mode: loading while the answer is pending', async () => {
    mockProxyMode = true
    let resolve!: (value: unknown) => void
    mockUserProfile.mockReturnValueOnce(new Promise((r) => {
      resolve = r
    }))
    const { status, load } = useMongocampSelf()
    const running = load()
    expect(status.value).toBe('loading')
    resolve({ user: 'key-user' })
    await running
    expect(status.value).toBe('ready')
  })
})
