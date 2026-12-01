import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const mockSearch = vi.fn()
const mockCanRead = vi.fn()
const mockLoadPermissions = vi.fn()
const mockState = ref<{ profile?: { user: string } }>({})
const mockCache = ref<unknown>(undefined)

vi.mock('#imports', () => ({
  useMongocampClientApi: () => ({ documentApi: { searchDocumentsRaw: mockSearch } }),
  useMongocampStorage: () => mockState,
  useState: (_key: string, init: () => unknown) => {
    if (mockCache.value === undefined) mockCache.value = init()
    return mockCache
  },
}))
vi.mock('../src/runtime/composables/useMongocampPermissions', () => ({
  useMongocampPermissions: () => ({ canRead: mockCanRead, load: mockLoadPermissions }),
}))

const { useMongocampReferenceOptions } = await import('../src/runtime/composables/useMongocampReferenceOptions')

const ADA = '6b0dfe9486b3e443811024ef'
const GRACE = '6b0dfe9486b3e443811024f0'
const GONE = '0'.repeat(24)
const CUSTOMER_REF = { field: 'customerId', collection: 'customers', many: false }

// the search answers relaxed Extended JSON, read from the text (recorded from server 2.6.0, playground customers)
function answer(rows: unknown[]) {
  return { raw: new Response(JSON.stringify(rows)), value: async () => rows }
}

beforeEach(() => {
  vi.resetAllMocks()
  mockCache.value = undefined
  mockState.value = { profile: { user: 'carol' } }
  mockCanRead.mockReturnValue(true)
})

describe('useMongocampReferenceOptions', () => {
  it('searches the target by its label fields, case-insensitive, projected, at most 20 rows', async () => {
    mockSearch.mockResolvedValueOnce(answer([{ _id: { $oid: GRACE }, name: 'Grace Hopper', email: 'grace@example.com' }]))
    const options = await useMongocampReferenceOptions().search(CUSTOMER_REF, 'gra')
    expect(options).toEqual([{ value: GRACE, label: 'Grace Hopper', description: GRACE }])
    expect(mockSearch.mock.calls[0]![0]).toEqual({
      collectionName: 'customers',
      searchRequest: { filter: '(name:*gra* OR title:*gra* OR label:*gra* OR email:*gra*)', projection: ['_id', 'name', 'title', 'label', 'email'], sort: ['name', '_id'] },
      rowsPerPage: 20,
      count: 'none',
      extendedJson: 'relaxed',
      filterCaseInsensitive: true,
    })
  })

  it('an empty term lists the first documents without a filter or the case flag', async () => {
    mockSearch.mockResolvedValueOnce(answer([]))
    await useMongocampReferenceOptions().search(CUSTOMER_REF, '')
    const request = mockSearch.mock.calls[0]![0]
    expect(request.searchRequest.filter).toBeUndefined()
    expect(request).not.toHaveProperty('filterCaseInsensitive')
  })

  it('labels ids in one request, null for one the answer lacks, and asks only for ids it does not know yet', async () => {
    mockSearch.mockResolvedValueOnce(answer([{ _id: { $oid: ADA }, name: 'Ada' }]))
    const options = useMongocampReferenceOptions()
    const first = await options.label(CUSTOMER_REF, [ADA, GONE, 'not-an-id'])
    expect(first).toEqual(new Map([[ADA, { value: ADA, label: 'Ada', description: ADA }], [GONE, null]]))
    expect(mockSearch.mock.calls[0]![0].searchRequest.filter).toBe(`_id:(${ADA} OR ${GONE})`)

    // a search result is remembered too: Grace is labelled without a request
    mockSearch.mockResolvedValueOnce(answer([{ _id: { $oid: GRACE }, name: 'Grace' }]))
    await options.search(CUSTOMER_REF, 'gr')
    const again = await options.label(CUSTOMER_REF, [ADA, GRACE])
    expect(mockSearch).toHaveBeenCalledTimes(2)
    expect(again.get(GRACE)?.label).toBe('Grace')
  })

  it('a failed label request leaves the ids unknown, and another user starts empty', async () => {
    mockSearch.mockRejectedValueOnce(new Error('offline'))
    const options = useMongocampReferenceOptions()
    expect(await options.label(CUSTOMER_REF, [ADA])).toEqual(new Map())
    mockSearch.mockResolvedValueOnce(answer([{ _id: { $oid: ADA }, name: 'Ada' }]))
    await options.label(CUSTOMER_REF, [ADA])
    mockState.value = { profile: { user: 'dave' } }
    mockSearch.mockResolvedValueOnce(answer([]))
    expect((await options.label(CUSTOMER_REF, [ADA])).get(ADA)).toBeNull()
    expect(mockSearch).toHaveBeenCalledTimes(3)
  })

  it('picks only from a readable target in the same database', () => {
    const options = useMongocampReferenceOptions()
    expect(options.canPick(CUSTOMER_REF)).toBe(true)
    mockCanRead.mockReturnValue(false)
    expect(options.canPick(CUSTOMER_REF)).toBe(false)
    mockCanRead.mockReturnValue(true)
    expect(options.canPick({ field: 'x', collection: 'shop:tags', database: 'shop', many: true })).toBe(false)
  })
})
