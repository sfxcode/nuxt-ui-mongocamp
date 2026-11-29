import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockDocumentApi = { searchDocumentsRaw: vi.fn() }
const mockFileApi = { listFilesRaw: vi.fn() }

vi.mock('#imports', () => ({
  useMongocampClientApi: () => ({ documentApi: mockDocumentApi, fileApi: mockFileApi }),
}))

const { useMongocampFetchAll } = await import('../src/runtime/composables/useMongocampFetchAll')

// what the generated client returns: the raw Response (headers + body text) and a value() that would round big integers
const apiResponse = (rows: unknown[], total: number | undefined, next?: string) => {
  const headers: Record<string, string> = {}
  if (total !== undefined) headers['x-pagination-count-rows'] = String(total)
  if (next) headers['x-pagination-next'] = next
  const raw = new Response(JSON.stringify(rows), { headers })
  return { raw, value: () => raw.clone().json() }
}
// a collection of `n` documents served by cursor (server 2.0): the cursor is the offset of the next page, the count only
// when asked for (count=exact)
const serve = (n: number, make: (i: number) => unknown = i => ({ _id: `id${i}`, i })) =>
  async ({ after, rowsPerPage, count }: { after: string, rowsPerPage: number, count?: string }) => {
    const start = after === '' ? 0 : Number(after)
    const end = Math.min(n, start + rowsPerPage)
    const rows = Array.from({ length: Math.max(0, end - start) }, (_, i) => make(start + i))
    return apiResponse(rows, count === 'none' ? undefined : n, end < n ? String(end) : undefined)
  }

beforeEach(() => {
  vi.clearAllMocks()
})

describe('fetchAllDocuments', () => {
  it('follows the cursor through the document list, counting only the first page', async () => {
    mockDocumentApi.searchDocumentsRaw.mockImplementation(serve(25))
    const { fetchAllDocuments } = useMongocampFetchAll()

    const result = await fetchAllDocuments('people', { pageSize: 10 })

    expect(result.rows).toHaveLength(25)
    expect(result).toMatchObject({ total: 25, truncated: false, pages: 3 })
    expect(mockDocumentApi.searchDocumentsRaw.mock.calls.map(([params]) => [params.after, params.count, params.rowsPerPage])).toEqual([['', 'exact', 10], ['10', 'none', 10], ['20', 'none', 10]])
    // never a page number: `after` and `page` together are a 400
    expect(mockDocumentApi.searchDocumentsRaw.mock.calls.every(([params]) => params.page === undefined)).toBe(true)
    expect(mockDocumentApi.searchDocumentsRaw.mock.calls.every(([params]) => params.extendedJson === 'relaxed')).toBe(true)
  })

  it('passes the collection, filter, sort and projection on every request, with a signal', async () => {
    mockDocumentApi.searchDocumentsRaw.mockImplementation(serve(15))

    await useMongocampFetchAll().fetchAllDocuments('people', { pageSize: 10, filter: 'g:3', sort: ['name', '-age'], projection: ['_id'] })

    for (const [params, init] of mockDocumentApi.searchDocumentsRaw.mock.calls) {
      expect(params).toMatchObject({ collectionName: 'people', searchRequest: { filter: 'g:3', sort: ['name', '-age'], projection: ['_id'] } })
      expect(init).toEqual({ signal: expect.any(AbortSignal) })
    }
  })

  it('keeps integers beyond 2^53 exact (read from the response text, as { $numberLong })', async () => {
    const raw = new Response('[{"_id":"a","big":9007199254740993}]', { headers: { 'x-pagination-count-rows': '1' } })
    mockDocumentApi.searchDocumentsRaw.mockResolvedValueOnce({ raw, value: () => raw.clone().json() })

    const result = await useMongocampFetchAll().fetchAllDocuments('c')

    expect(result.rows).toEqual([{ _id: 'a', big: { $numberLong: '9007199254740993' } }])
  })

  it('honours maxRows and says it truncated', async () => {
    mockDocumentApi.searchDocumentsRaw.mockImplementation(serve(100))

    const result = await useMongocampFetchAll().fetchAllDocuments('c', { pageSize: 10, maxRows: 25 })

    expect(result.rows).toHaveLength(25)
    expect(result.truncated).toBe(true)
  })

  it('reports progress and stops on abort, also during a request', async () => {
    const controller = new AbortController()
    mockDocumentApi.searchDocumentsRaw.mockImplementation(async (params: { after: string, rowsPerPage: number, count?: string }) => {
      const response = await serve(100)(params)
      if (params.after === '10') controller.abort()
      return response
    })
    const onProgress = vi.fn()

    await expect(useMongocampFetchAll().fetchAllDocuments('c', { pageSize: 10, signal: controller.signal, onProgress })).rejects.toMatchObject({ name: 'AbortError' })
    expect(onProgress).toHaveBeenCalledTimes(1) // page 2 was in flight when the abort came: nothing is reported for it
    expect(mockDocumentApi.searchDocumentsRaw).toHaveBeenCalledTimes(2)
  })

  it('hands the caller\'s signal to the request, combined with a timeout', async () => {
    mockDocumentApi.searchDocumentsRaw.mockImplementation(serve(1))
    const controller = new AbortController()

    await useMongocampFetchAll().fetchAllDocuments('c', { signal: controller.signal })

    const init = mockDocumentApi.searchDocumentsRaw.mock.calls[0]![1] as RequestInit
    expect(init.signal).not.toBe(controller.signal) // a combined signal
    controller.abort()
    expect(init.signal!.aborted).toBe(true)
  })

  it('stops when a page has no next cursor, and lets a request error through', async () => {
    mockDocumentApi.searchDocumentsRaw.mockImplementation(async () => apiResponse([{ a: 1 }], undefined))
    expect((await useMongocampFetchAll().fetchAllDocuments('c', { pageSize: 5 })).rows).toEqual([{ a: 1 }])
    expect(mockDocumentApi.searchDocumentsRaw).toHaveBeenCalledTimes(1)

    mockDocumentApi.searchDocumentsRaw.mockRejectedValueOnce(new Error('boom'))
    await expect(useMongocampFetchAll().fetchAllDocuments('c')).rejects.toThrow('boom')
  })
})

describe('fetchAllFiles', () => {
  it('reads every page of a bucket with the string sort and projection the file list takes', async () => {
    mockFileApi.listFilesRaw.mockImplementation(serve(12, i => ({ _id: `f${i}`, filename: `f${i}.txt` })))

    const result = await useMongocampFetchAll().fetchAllFiles('images', { pageSize: 5, filter: '{"filename":{"$regex":"\\\\.png$"}}', sort: '-uploadDate', projection: 'filename' })

    expect(result.rows).toHaveLength(12)
    expect(mockFileApi.listFilesRaw).toHaveBeenCalledWith(
      { bucketName: 'images', filter: '{"filename":{"$regex":"\\\\.png$"}}', sort: '-uploadDate', projection: 'filename', after: '', count: 'exact', rowsPerPage: 5 },
      { signal: expect.any(AbortSignal) },
    )
    expect(mockFileApi.listFilesRaw).toHaveBeenCalledTimes(3)
  })
})
