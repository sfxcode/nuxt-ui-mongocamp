import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockCollectionApi = { getCollectionInformation: vi.fn() }
const mockIndexApi = { indexStats: vi.fn() }

vi.mock('#imports', () => ({
  useMongocampClientApi: () => ({ collectionApi: mockCollectionApi, indexApi: mockIndexApi }),
  useI18n: () => ({ t: (key: string) => key }),
}))

const { useMongocampCollectionStats } = await import('../src/runtime/composables/useMongocampCollectionStats')

beforeEach(() => vi.clearAllMocks())

describe('useMongocampCollectionStats', () => {
  it('getStorage maps the collection information, with a timeout', async () => {
    mockCollectionApi.getCollectionInformation.mockResolvedValueOnce({ ns: 'db.c', collectionType: 'collection', size: 10, count: 2, storageSize: 20, avgObjSize: 5, nindexes: 1, indexSizes: { _id_: 4 }, totalIndexSize: 4 })
    const storage = await useMongocampCollectionStats().getStorage('c')
    expect(storage).toMatchObject({ count: 2, size: 10, storageSize: 20, indexCount: 1, totalIndexSize: 4 })
    expect(mockCollectionApi.getCollectionInformation).toHaveBeenCalledWith({ collectionName: 'c' }, { signal: expect.any(AbortSignal) })
  })

  it('getIndexUsage reads GET …/index/stats (the $indexStats stage is refused by a stock 2.0 server), with a timeout', async () => {
    mockIndexApi.indexStats.mockResolvedValueOnce([{ name: 'name_1', key: { name: 1 }, ops: 7, since: new Date('2026-11-01T10:00:00Z') }, { name: '_id_', key: { _id: 1 }, ops: 0, since: new Date('2026-11-01T10:00:00Z') }])
    const usage = await useMongocampCollectionStats().getIndexUsage('c')
    expect(mockIndexApi.indexStats).toHaveBeenCalledWith({ collectionName: 'c' }, { signal: expect.any(AbortSignal) })
    expect(usage).toEqual([
      { name: 'name_1', key: { name: 1 }, ops: 7, since: '2026-11-01T10:00:00.000Z', unused: false },
      { name: '_id_', key: { _id: 1 }, ops: 0, since: '2026-11-01T10:00:00.000Z', unused: true },
    ])
  })

  it('getIndexUsage is empty for an empty result', async () => {
    mockIndexApi.indexStats.mockResolvedValueOnce([])
    expect(await useMongocampCollectionStats().getIndexUsage('c')).toEqual([])
  })
})
