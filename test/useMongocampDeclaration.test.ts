import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const mockGetDeclarationRaw = vi.fn()
const mockState = ref<{ profile?: { user: string } }>({})
const mockCache = ref<unknown>(undefined)

vi.mock('#imports', () => ({
  useMongocampClientApi: () => ({ collectionApi: { getCollectionDeclarationRaw: mockGetDeclarationRaw } }),
  useMongocampStorage: () => mockState,
  useState: (_key: string, init: () => unknown) => {
    if (mockCache.value === undefined) mockCache.value = init()
    return mockCache
  },
}))

const { useMongocampDeclaration } = await import('../src/runtime/composables/useMongocampDeclaration')

const ORDERS = { name: 'orders', database: 'db', validation: 'warn', systemFields: ['deletedAt'], protectedFields: [], softDelete: { field: 'deletedAt' } }

function answer(body: unknown) {
  return { raw: { json: async () => body } }
}

function notFound() {
  return Object.assign(new Error('Response returned an error code'), { response: { status: 404 } })
}

beforeEach(() => {
  vi.resetAllMocks()
  mockCache.value = undefined
  mockState.value = { profile: { user: 'carol' } }
  mockGetDeclarationRaw.mockImplementation(async ({ collectionName }: { collectionName: string }) => {
    if (collectionName === 'orders') return answer(ORDERS)
    throw notFound()
  })
})

describe('useMongocampDeclaration', () => {
  it('asks once per collection and shares the answer between callers', async () => {
    const a = useMongocampDeclaration('orders')
    const b = useMongocampDeclaration(() => 'orders')
    expect(a.status.value).toBe('idle')
    await Promise.all([a.load(), b.load()])
    await a.load()

    expect(mockGetDeclarationRaw).toHaveBeenCalledTimes(1)
    expect(mockGetDeclarationRaw.mock.calls[0]![0]).toEqual({ collectionName: 'orders' })
    expect(b.status.value).toBe('ready')
    expect(b.declaration.value).toMatchObject({ name: 'orders', softDelete: { field: 'deletedAt' } })
  })

  it('reads a 404 as "not declared" — ready with null, not failed', async () => {
    const people = useMongocampDeclaration('people')
    await people.load()
    expect(people.status.value).toBe('ready')
    expect(people.declaration.value).toBeNull()
    await people.load()
    expect(mockGetDeclarationRaw).toHaveBeenCalledTimes(1)
  })

  it('marks any other failure as failed, never throws, and asks again on the next load', async () => {
    mockGetDeclarationRaw.mockRejectedValueOnce(new TypeError('fetch failed'))
    const orders = useMongocampDeclaration('orders')
    await expect(orders.load()).resolves.toBeUndefined()
    expect(orders.status.value).toBe('failed')
    expect(orders.declaration.value).toBeNull()
    await orders.load()
    expect(orders.status.value).toBe('ready')
  })

  it('follows a changing collection name', async () => {
    let current = 'orders'
    const declaration = useMongocampDeclaration(() => current)
    await declaration.load()
    current = 'people'
    expect(declaration.status.value).toBe('idle')
    expect(declaration.declaration.value).toBeNull()
    await declaration.load()
    current = 'orders'
    expect(declaration.declaration.value).toMatchObject({ name: 'orders' })
  })

  it('starts empty for another user and drops a late answer for the previous one', async () => {
    const orders = useMongocampDeclaration('orders')
    await orders.load()
    mockState.value = { profile: { user: 'dave' } }
    expect(orders.status.value).toBe('idle')
    expect(orders.declaration.value).toBeNull()

    let release!: (value: unknown) => void
    mockGetDeclarationRaw.mockImplementationOnce(() => new Promise((resolve) => {
      release = resolve
    }))
    const pending = orders.load()
    mockState.value = { profile: { user: 'erin' } }
    release(answer(ORDERS))
    await pending
    expect(orders.status.value).toBe('idle')
  })

  it('forces a new request and forgets on invalidate', async () => {
    const orders = useMongocampDeclaration('orders')
    await orders.load()
    await orders.load(true)
    expect(mockGetDeclarationRaw).toHaveBeenCalledTimes(2)
    orders.invalidate()
    expect(orders.status.value).toBe('idle')
    await orders.load()
    expect(mockGetDeclarationRaw).toHaveBeenCalledTimes(3)
  })
})
