import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const mockCapabilities = vi.fn()
const mockState = ref<{ profile?: { user: string } }>({})
const mockCache = ref<unknown>(undefined)

vi.mock('#imports', () => ({
  useMongocampClientApi: () => ({ systemApi: { systemCapabilities: mockCapabilities } }),
  useMongocampStorage: () => mockState,
  useState: (_key: string, init: () => unknown) => {
    if (mockCache.value === undefined) mockCache.value = init()
    return mockCache
  },
}))

const { useMongocampLimits } = await import('../src/runtime/composables/useMongocampLimits')

// recorded from server 2.6.0 (2026-12-01) with PAGING_MAX_ROWS=50
const CAPABILITIES = { serverVersion: '2.6.0', limits: { importMaxBytes: 1073741824, bodyMaxBytes: 67108864, pagingMaxRows: 50, exportMaxDocuments: 0, gridfsUploadMaxBytes: 0, grantDeniedStatus: 403 } }

beforeEach(() => {
  vi.resetAllMocks()
  mockCache.value = undefined
  mockState.value = { profile: { user: 'carol' } }
  mockCapabilities.mockResolvedValue(CAPABILITIES)
})

describe('useMongocampLimits', () => {
  it('asks once per user, shares the answer and keeps only the limits that are on', async () => {
    const a = useMongocampLimits()
    const b = useMongocampLimits()
    expect(a.limits.value).toEqual({})
    await Promise.all([a.load(), b.load()])
    await a.load()
    expect(mockCapabilities).toHaveBeenCalledTimes(1)
    expect(b.limits.value).toEqual({ importMaxBytes: 1073741824, bodyMaxBytes: 67108864, pagingMaxRows: 50 })
    expect(a.status.value).toBe('ready')
  })

  it('never throws: a failure is "no known limit"', async () => {
    mockCapabilities.mockRejectedValueOnce(new Error('offline'))
    const { limits, status, load } = useMongocampLimits()
    await expect(load()).resolves.toBeUndefined()
    expect(status.value).toBe('failed')
    expect(limits.value).toEqual({})
  })

  it('another user starts empty, and an answer for a user who left is dropped', async () => {
    const { limits, load } = useMongocampLimits()
    await load()
    mockState.value = { profile: { user: 'dave' } }
    expect(limits.value).toEqual({})
    let resolve: (value: unknown) => void = () => {}
    mockCapabilities.mockReturnValueOnce(new Promise((r) => {
      resolve = r
    }))
    const pending = load()
    mockState.value = { profile: { user: 'erin' } }
    resolve(CAPABILITIES)
    await pending
    expect(limits.value).toEqual({})
  })
})

describe('useMongocampLimits auth features (server 3.1)', () => {
  it('reads the announced auth flows from the same answer; unknown until loaded', async () => {
    mockCapabilities.mockResolvedValue({ ...CAPABILITIES, features: ['permissions', 'authSessions', 'authRegistration:invite', 'authPasswordReset'] })
    const limits = useMongocampLimits()
    expect(limits.authFeatures.value).toBeUndefined()
    await limits.load()
    expect(limits.authFeatures.value).toEqual({ sessions: true, registration: 'invite', passwordReset: true, passwordless: false, requireVerifiedEmail: false })
  })
})
