import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockExportDocumentsByBodyRaw = vi.fn()
const mockDownloadBlob = vi.hoisted(() => vi.fn())

vi.mock('#imports', () => ({
  useMongocampClientApi: () => ({ documentApi: { exportDocumentsByBodyRaw: mockExportDocumentsByBodyRaw } }),
}))

vi.mock('../src/runtime/utils/exportRows', async importOriginal => ({
  ...await importOriginal<typeof import('../src/runtime/utils/exportRows')>(),
  downloadBlob: mockDownloadBlob,
}))

const { useMongocampExportAll } = await import('../src/runtime/composables/useMongocampExportAll')

// the server streams: the body arrives in chunks
function serve(text: string, chunkSize = 7, headers: Record<string, string> = {}) {
  const bytes = new TextEncoder().encode(text)
  mockExportDocumentsByBodyRaw.mockImplementation(async () => ({
    raw: new Response(new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += chunkSize) controller.enqueue(bytes.slice(i, i + chunkSize))
        controller.close()
      },
    }), { headers }),
  }))
}

const request = (call = 0) => mockExportDocumentsByBodyRaw.mock.calls[call]![0]

const NDJSON = '{"_id":"a","n":1}\n{"_id":"b","n":2}\n{"big":9007199254740993,"_id":"c"}\n'
// what the server sends with trailer=true (server 2.2)
const NDJSON_COMPLETE = `${NDJSON}{"$end":true,"count":3}\n`

beforeEach(() => {
  vi.clearAllMocks()
})

describe('exportCollection', () => {
  it('POSTs filter, sort, fields and limit in the body, asks for the end marker, and hands the blob to the browser', async () => {
    serve(NDJSON_COMPLETE)
    const { exportCollection } = useMongocampExportAll()

    const result = await exportCollection({ collection: 'customers', format: 'ndjson', filter: 'a:1', filterCaseInsensitive: true, sort: ['-n'], projection: ['n'], maxRows: 10, filename: 'all.ndjson' })

    expect(mockExportDocumentsByBodyRaw).toHaveBeenCalledTimes(1)
    expect(request()).toEqual({
      collectionName: 'customers',
      exportRequest: { filter: 'a:1', sort: ['-n'], projection: ['n'], limit: 10 },
      format: 'ndjson',
      filterCaseInsensitive: true,
      extendedJson: 'relaxed',
      trailer: true,
    })
    expect(mockDownloadBlob).toHaveBeenCalledWith('all.ndjson', result.blob)
    expect(result).toMatchObject({ filename: 'all.ndjson', mimeType: 'application/x-ndjson', format: 'ndjson', bytes: NDJSON.length, documents: 3, incomplete: false })
  })

  it('expands references in JSON and NDJSON, never in CSV (server 2.4, a csv export with expand is a 400)', async () => {
    serve(NDJSON_COMPLETE)
    const { exportCollection } = useMongocampExportAll()
    await exportCollection({ collection: 'orders', format: 'ndjson', expand: ['customerId'], download: false })
    serve('_id\r\n# end 0\r\n')
    await exportCollection({ collection: 'orders', format: 'csv', expand: ['customerId'], download: false })
    expect(request(0).exportRequest.expand).toEqual(['customerId'])
    expect(request(1).exportRequest).not.toHaveProperty('expand')
  })

  it('exports the deleted documents of a soft-delete collection only when asked (server 2.3)', async () => {
    serve(NDJSON_COMPLETE)
    const { exportCollection } = useMongocampExportAll()
    await exportCollection({ collection: 'orders', format: 'ndjson', withDeleted: true, download: false })
    await exportCollection({ collection: 'orders', format: 'ndjson', download: false })
    expect(request(0).withDeleted).toBe(true)
    expect(request(1)).not.toHaveProperty('withDeleted')
  })

  it('takes a filter of any length — it travels in the body', async () => {
    serve('[]')
    const filter = `name:(${'x'.repeat(10_000)})`
    await useMongocampExportAll().exportCollection({ collection: 'c', format: 'json', filter, download: false })

    expect(request().exportRequest.filter).toBe(filter)
  })

  it('keeps the documents exactly as the server wrote them, without the end marker — a long beyond 2^53 keeps every digit', async () => {
    serve(NDJSON_COMPLETE)
    const result = await useMongocampExportAll().exportCollection({ collection: 'c', format: 'ndjson', download: false })

    expect(await result.blob.text()).toBe(NDJSON)
    expect(mockDownloadBlob).not.toHaveBeenCalled()
  })

  it('has no cap: nothing is sent as a limit unless asked, and an empty projection or filter is left out', async () => {
    serve('[]')
    await useMongocampExportAll().exportCollection({ collection: 'c', format: 'json', filter: '  ', filterCaseInsensitive: true, sort: [], projection: [], download: false })

    expect(request()).toEqual({
      collectionName: 'c',
      exportRequest: { filter: undefined, sort: undefined, projection: undefined, limit: undefined },
      format: 'json',
      filterCaseInsensitive: undefined,
      extendedJson: 'relaxed',
      trailer: undefined,
    })
  })

  it('asks for canonical JSON when exact number types are wanted', async () => {
    serve('{"$end":true,"count":0}\n')
    await useMongocampExportAll().exportCollection({ collection: 'c', format: 'ndjson', extendedJson: 'canonical', download: false })
    expect(request().extendedJson).toBe('canonical')
  })

  it('takes `columns` as the projection of a CSV when no projection is given', async () => {
    serve('b,a\r\n2,1\r\n# end 1\r\n')
    await useMongocampExportAll().exportCollection({ collection: 'c', format: 'csv', columns: ['b', 'a'], extendedJson: 'canonical', download: false })

    expect(request().exportRequest.projection).toEqual(['b', 'a'])
    // a CSV stays plain text: no extended JSON asked for, even when canonical is asked for
    expect(request().extendedJson).toBeUndefined()
    expect(request().trailer).toBe(true)
  })

  it('reports progress per chunk: bytes and lines', async () => {
    serve(NDJSON, 10)
    const seen: Array<{ bytes: number, lines: number }> = []
    await useMongocampExportAll().exportCollection({ collection: 'c', format: 'ndjson', download: false, onProgress: p => seen.push(p) })

    expect(seen.length).toBeGreaterThan(2)
    expect(seen.at(-1)).toEqual({ bytes: NDJSON.length, lines: 3 })
    expect(seen.map(p => p.bytes)).toEqual([...seen.map(p => p.bytes)].sort((a, b) => a - b))
  })

  it('reads a marker without a final line break', async () => {
    serve('{"a":1}\n{"a":2}\n{"$end":true,"count":2}')
    const result = await useMongocampExportAll().exportCollection({ collection: 'c', format: 'ndjson', download: false })

    expect(result).toMatchObject({ documents: 2, incomplete: false })
    expect(await result.blob.text()).toBe('{"a":1}\n{"a":2}\n')
  })

  it('an empty export is just the marker: an empty, complete file', async () => {
    serve('{"$end":true,"count":0}\n')
    const result = await useMongocampExportAll().exportCollection({ collection: 'c', format: 'ndjson', download: false })

    expect(result).toMatchObject({ documents: 0, incomplete: false, bytes: 0 })
  })

  describe('a file the server cut short (it ends a failing stream with a normal 200)', () => {
    it('counts the documents of a JSON file while it streams; capped from x-export-max-documents (server 2.6)', async () => {
      serve('[{"a":1},{"a":"],{"}]\n', 3, { 'x-export-max-documents': '2' })
      expect(await useMongocampExportAll().exportCollection({ collection: 'c', format: 'json', expected: 5, download: false }))
        .toMatchObject({ incomplete: false, documents: 2, capped: true })
      // the limit is on but the file holds what matched
      serve('[{"a":1},{"a":2}]', 3, { 'x-export-max-documents': '2' })
      expect((await useMongocampExportAll().exportCollection({ collection: 'c', format: 'json', expected: 2, download: false })).capped).toBe(false)
      // fewer than expected without the header: deleted meanwhile, not the server's limit
      serve('[{"a":1}]', 3)
      expect((await useMongocampExportAll().exportCollection({ collection: 'c', format: 'json', expected: 5, download: false })).capped).toBe(false)
      // at the limit without a count to compare: it may be cut
      serve('[{"a":1},{"a":2}]', 3, { 'x-export-max-documents': '2' })
      expect((await useMongocampExportAll().exportCollection({ collection: 'c', format: 'json', download: false })).capped).toBe(true)
    })

    it('NDJSON and CSV: capped exactly when the end marker says so (server 2.6), the marker never in the file', async () => {
      serve('{"a":1}\n{"$end":true,"count":1,"capped":true}\n')
      const ndjson = await useMongocampExportAll().exportCollection({ collection: 'c', format: 'ndjson', download: false })
      expect(ndjson).toMatchObject({ documents: 1, capped: true, incomplete: false })
      expect(await ndjson.blob.text()).toBe('{"a":1}\n')
      serve('a\n1\n# end 1 capped\n')
      expect(await useMongocampExportAll().exportCollection({ collection: 'c', format: 'csv', expected: 3, download: false }))
        .toMatchObject({ documents: 1, capped: true })
      // fewer than expected without the flag is not the server's limit
      serve('{"a":1}\n{"$end":true,"count":1}\n')
      expect((await useMongocampExportAll().exportCollection({ collection: 'c', format: 'ndjson', expected: 3, download: false })).capped).toBe(false)
    })

    it('is not capped when the file holds what was asked for: everything, the own limit, or nothing expected', async () => {
      serve(NDJSON_COMPLETE)
      expect((await useMongocampExportAll().exportCollection({ collection: 'c', format: 'ndjson', expected: 3, download: false })).capped).toBe(false)
      serve(NDJSON_COMPLETE)
      expect((await useMongocampExportAll().exportCollection({ collection: 'c', format: 'ndjson', expected: 10, maxRows: 3, download: false })).capped).toBe(false)
      serve(NDJSON_COMPLETE)
      expect((await useMongocampExportAll().exportCollection({ collection: 'c', format: 'ndjson', download: false })).capped).toBe(false)
      serve('{"a":1}\n{"$error":"boom"}\n')
      expect((await useMongocampExportAll().exportCollection({ collection: 'c', format: 'ndjson', expected: 3, download: false })).capped).toBe(false)
    })

    it('JSON must end with a closing bracket', async () => {
      serve('[{"a":1},{"a":2}]\n')
      expect(await useMongocampExportAll().exportCollection({ collection: 'c', format: 'json', expected: 2, download: false })).toMatchObject({ incomplete: false, documents: 2 })

      serve('[{"a":1},{"a"')
      expect(await useMongocampExportAll().exportCollection({ collection: 'c', format: 'json', expected: 2, download: false })).toMatchObject({ incomplete: true, documents: undefined })
    })

    it('NDJSON: an error marker is incomplete, and is removed from the file', async () => {
      serve('{"a":1}\n{"$error":"cursor killed"}\n')
      const result = await useMongocampExportAll().exportCollection({ collection: 'c', format: 'ndjson', download: false })

      expect(result).toMatchObject({ incomplete: true, documents: undefined })
      expect(await result.blob.text()).toBe('{"a":1}\n')
    })

    it('NDJSON: no marker at all (the connection dropped) is incomplete, and the file stays as received', async () => {
      serve('{"a":1}\n{"a":2}\n')
      const result = await useMongocampExportAll().exportCollection({ collection: 'c', format: 'ndjson', download: false })

      expect(result.incomplete).toBe(true)
      expect(await result.blob.text()).toBe('{"a":1}\n{"a":2}\n')
    })

    it('NDJSON: a document that merely starts like a marker is not one', async () => {
      serve('{"$end":"soon","count":1}\n')
      expect((await useMongocampExportAll().exportCollection({ collection: 'c', format: 'ndjson', download: false })).incomplete).toBe(true)
    })

    it('CSV: "# end n" is complete with n documents, "# error" and no marker are incomplete', async () => {
      const { exportCollection } = useMongocampExportAll()

      serve('a,b\r\n1,2\r\n# end 1\r\n')
      const complete = await exportCollection({ collection: 'c', format: 'csv', download: false })
      expect(complete).toMatchObject({ incomplete: false, documents: 1 })
      expect(await complete.blob.text()).toBe('a,b\r\n1,2\r\n')

      serve('a,b\r\n1,2\r\n# error cursor killed\r\n')
      const failed = await exportCollection({ collection: 'c', format: 'csv', download: false })
      expect(failed).toMatchObject({ incomplete: true, documents: undefined })
      expect(await failed.blob.text()).toBe('a,b\r\n1,2\r\n')

      serve('a,b\r\n1,2\r\n')
      expect((await exportCollection({ collection: 'c', format: 'csv', download: false })).incomplete).toBe(true)
    })
  })

  it('rejects with the abort and downloads nothing when aborted', async () => {
    mockExportDocumentsByBodyRaw.mockImplementation(async (_request: unknown, init: { signal: AbortSignal }) => {
      throw Object.assign(new Error('aborted'), { name: init.signal.aborted ? 'AbortError' : 'Error' })
    })
    const controller = new AbortController()
    controller.abort()

    await expect(useMongocampExportAll().exportCollection({ collection: 'c', format: 'json', signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(mockDownloadBlob).not.toHaveBeenCalled()
  })
})
