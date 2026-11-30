import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockDocumentHistoryRaw = vi.fn()
const mockCollectionHistoryRaw = vi.fn()

vi.mock('#imports', () => ({
  useMongocampClientApi: () => ({
    documentApi: { getDocumentHistoryRaw: mockDocumentHistoryRaw },
    collectionApi: { getCollectionHistoryRaw: mockCollectionHistoryRaw },
  }),
}))

const { useMongocampHistory } = await import('../src/runtime/composables/useMongocampHistory')

function page(text: string, total?: number) {
  const raw = new Response(text, { headers: total === undefined ? {} : { 'x-pagination-count-rows': String(total) } })
  return { raw, value: () => Promise.reject(new Error('the parsed value must not be used')) }
}
const failure = (status: number) => Object.assign(new Error('Response returned an error code'), { response: new Response('{}', { status }) })

const ENTRY = '{"_id":{"$oid":"6b0db149612b4dbe005661d2"},"operation":"update","user":"ann","at":{"$date":"2026-11-30T17:24:25.434Z"},"documentId":{"$oid":"6b0db149612b4dbe005661d0"},"before":{"n":1},"after":{"n":9007199254740993}}'

beforeEach(() => {
  vi.resetAllMocks()
})

describe('useMongocampHistory', () => {
  it('reads a page of a document\'s records from the response text, longs exact, with the total', async () => {
    mockDocumentHistoryRaw.mockResolvedValue(page(`[${ENTRY}]`, 7))
    const { documentHistory } = useMongocampHistory()
    const result = await documentHistory('orders', 'abc', { page: 2, rowsPerPage: 1 })

    expect(mockDocumentHistoryRaw.mock.calls[0]![0]).toEqual({ collectionName: 'orders', documentId: 'abc', page: 2, rowsPerPage: 1, extendedJson: 'relaxed' })
    expect(mockDocumentHistoryRaw.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal)
    expect(result.total).toBe(7)
    expect(result.audited).toBe(true)
    expect(result.rows[0]).toMatchObject({ operation: 'update', user: 'ann', after: { n: { $numberLong: '9007199254740993' } } })
  })

  it('sends since and operation for a collection, and counts the rows without a header', async () => {
    mockCollectionHistoryRaw.mockResolvedValue(page(`[${ENTRY},${ENTRY}]`))
    const { collectionHistory } = useMongocampHistory()
    const result = await collectionHistory('orders', { since: '2026-11-01T00:00:00.000Z', operation: 'restore' })
    expect(mockCollectionHistoryRaw.mock.calls[0]![0]).toEqual({ collectionName: 'orders', page: 1, rowsPerPage: 20, extendedJson: 'relaxed', since: '2026-11-01T00:00:00.000Z', operation: 'restore' })
    expect(result.total).toBe(2)
  })

  it('reads 404 as "no audit", and rejects a 403', async () => {
    const { documentHistory, collectionHistory } = useMongocampHistory()
    mockDocumentHistoryRaw.mockRejectedValueOnce(failure(404))
    await expect(documentHistory('plain', 'x')).resolves.toEqual({ rows: [], total: 0, audited: false })
    mockCollectionHistoryRaw.mockRejectedValueOnce(failure(403))
    await expect(collectionHistory('orders')).rejects.toThrow()
  })

  it('stops with the caller\'s signal', async () => {
    const controller = new AbortController()
    mockDocumentHistoryRaw.mockImplementation((_request: unknown, init: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason))
    }))
    const { documentHistory } = useMongocampHistory()
    const pending = documentHistory('orders', 'x', { signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toThrow()
  })
})
