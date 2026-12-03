import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockFileApi = {
  getFileInformation: vi.fn(),
  getFile: vi.fn(),
  insertFile: vi.fn(),
  listFilesRaw: vi.fn(),
  searchFilesRaw: vi.fn(),
  deleteFile: vi.fn(),
  updateFileInformation: vi.fn(),
  createFileLink: vi.fn(),
}

const mockBucketApi = {
  listBuckets: vi.fn(),
  getBucket: vi.fn(),
  clearBucket: vi.fn(),
  deleteBucket: vi.fn(),
  revokeFileLinks: vi.fn(),
}

const mockToastAdd = vi.fn()

vi.mock('../src/runtime/composables/useMongocampProxyMode', () => ({ useMongocampProxyMode: () => mockProxyMode() }))
const mockProxyMode = vi.fn(() => false)
const mockRuntimeConfig = vi.fn(() => ({ public: { mongocamp: { url: '/api/mongocamp-server' }, nuxtUiMongocampOptions: { serverProxyPath: '/api/_mongocamp' } } }))

vi.mock('#imports', () => ({
  useI18n: () => ({ t: (key: string) => key }),
  useMongocampClientApi: () => ({ fileApi: mockFileApi, bucketApi: mockBucketApi }),
  useToast: () => ({ add: mockToastAdd }),
  useRuntimeConfig: () => mockRuntimeConfig(),
}))

const { useMongocampFiles } = await import('../src/runtime/composables/useMongocampFiles')

function stubDom() {
  const anchor = { click: vi.fn(), href: '', download: '' }
  const appendChild = vi.fn()
  const removeChild = vi.fn()
  vi.stubGlobal('document', {
    createElement: vi.fn(() => anchor),
    body: { appendChild, removeChild },
  })
  return { anchor, appendChild, removeChild }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('isBucketCollection', () => {
  const { isBucketCollection } = useMongocampFiles()

  it('returns true for a .files collection', () => {
    expect(isBucketCollection('test_images.files')).toBe(true)
  })

  it('returns true for a .chunks collection', () => {
    expect(isBucketCollection('test_images.chunks')).toBe(true)
  })

  it('returns false for a regular collection', () => {
    expect(isBucketCollection('test_customer')).toBe(false)
  })
})

describe('bucketNameFor', () => {
  const { bucketNameFor } = useMongocampFiles()

  it('strips the .files suffix', () => {
    expect(bucketNameFor('test_images.files')).toBe('test_images')
  })

  it('strips the .chunks suffix', () => {
    expect(bucketNameFor('test_images.chunks')).toBe('test_images')
  })

  it('returns the name unchanged when there is no bucket suffix', () => {
    expect(bucketNameFor('test_customer')).toBe('test_customer')
  })
})

describe('fileIdForRow', () => {
  const { fileIdForRow } = useMongocampFiles()

  it('reads _id for a .files collection', () => {
    expect(fileIdForRow('test_images.files', { _id: 'abc' })).toBe('abc')
  })

  it('unwraps an extended-JSON $oid _id for a .files collection', () => {
    expect(fileIdForRow('test_images.files', { _id: { $oid: 'abc123' } })).toBe('abc123')
  })

  it('reads files_id (not _id) for a .chunks collection', () => {
    expect(fileIdForRow('test_images.chunks', { files_id: 'abc', _id: 'chunk-id' })).toBe('abc')
  })

  it('unwraps an extended-JSON $oid files_id for a .chunks collection', () => {
    expect(fileIdForRow('test_images.chunks', { files_id: { $oid: 'abc123' } })).toBe('abc123')
  })

  it('returns undefined when the expected id field is missing', () => {
    expect(fileIdForRow('test_images.chunks', { _id: 'abc' })).toBeUndefined()
  })
})

describe('downloadFile', () => {
  it('fetches file info and blob, then triggers a browser download', async () => {
    const { anchor, appendChild, removeChild } = stubDom()
    mockFileApi.getFileInformation.mockResolvedValueOnce({ filename: 'photo.png' })
    mockFileApi.getFile.mockResolvedValueOnce(new Blob(['data']))

    const { downloadFile, downloadingFileIds } = useMongocampFiles()
    const promise = downloadFile('test_images.files', 'file-1')
    expect(downloadingFileIds.value.has('file-1')).toBe(true)
    await promise

    expect(mockFileApi.getFileInformation).toHaveBeenCalledWith({ bucketName: 'test_images', fileId: 'file-1' })
    expect(mockFileApi.getFile).toHaveBeenCalledWith({ bucketName: 'test_images', fileId: 'file-1' })
    expect(anchor.download).toBe('photo.png')
    expect(anchor.click).toHaveBeenCalledOnce()
    expect(appendChild).toHaveBeenCalledOnce()
    expect(removeChild).toHaveBeenCalledOnce()
    expect(downloadingFileIds.value.has('file-1')).toBe(false)
  })

  it('falls back to the file id as the download name when no filename is known', async () => {
    const { anchor } = stubDom()
    mockFileApi.getFileInformation.mockResolvedValueOnce({ filename: '' })
    mockFileApi.getFile.mockResolvedValueOnce(new Blob(['data']))

    const { downloadFile } = useMongocampFiles()
    await downloadFile('test_images.files', 'file-1')

    expect(anchor.download).toBe('file-1')
  })

  it('shows an error toast and clears loading state when the API call fails', async () => {
    stubDom()
    mockFileApi.getFileInformation.mockRejectedValueOnce(new Error('boom'))

    const { downloadFile, downloadingFileIds } = useMongocampFiles()
    await downloadFile('test_images.files', 'file-1')

    expect(mockToastAdd).toHaveBeenCalledWith(expect.objectContaining({ color: 'error' }))
    expect(downloadingFileIds.value.has('file-1')).toBe(false)
  })
})

describe('uploadFile', () => {
  it('uploads via fileApi.insertFile, shows a success toast and returns true', async () => {
    mockFileApi.insertFile.mockResolvedValueOnce({})
    const file = new File(['data'], 'photo.png', { type: 'image/png' })

    const { uploadFile, uploading } = useMongocampFiles()
    const promise = uploadFile('test_images.files', file)
    expect(uploading.value).toBe(true)
    const result = await promise

    expect(result).toBe(true)
    expect(uploading.value).toBe(false)
    expect(mockFileApi.insertFile).toHaveBeenCalledWith({
      bucketName: 'test_images',
      file,
      fileName: 'photo.png',
      metaData: '{}',
    })
    expect(mockToastAdd).toHaveBeenCalledWith(expect.objectContaining({ color: 'success' }))
  })

  it('resolves the bucket name from a .chunks collection too', async () => {
    mockFileApi.insertFile.mockResolvedValueOnce({})
    const file = new File(['data'], 'photo.png')

    const { uploadFile } = useMongocampFiles()
    await uploadFile('test_images.chunks', file)

    expect(mockFileApi.insertFile).toHaveBeenCalledWith(expect.objectContaining({ bucketName: 'test_images' }))
  })

  it('shows an error toast, clears loading state and returns false when upload fails', async () => {
    mockFileApi.insertFile.mockRejectedValueOnce(new Error('boom'))
    const file = new File(['data'], 'photo.png')

    const { uploadFile, uploading } = useMongocampFiles()
    const result = await uploadFile('test_images.files', file)

    expect(result).toBe(false)
    expect(uploading.value).toBe(false)
    expect(mockToastAdd).toHaveBeenCalledWith(expect.objectContaining({ color: 'error' }))
  })
})

function mockRawResponse<T>(value: T, totalHeader?: string, rowsPerPage?: string) {
  const headers: Record<string, string | undefined> = { 'x-pagination-count-rows': totalHeader, 'x-pagination-rows-per-page': rowsPerPage }
  return {
    raw: { headers: { get: (name: string) => headers[name] ?? null } },
    value: () => Promise.resolve(value),
  }
}

describe('listFiles', () => {
  it('passes bucketName and every option through, and returns files + total from the raw response', async () => {
    const files = [{ id: 'f1', filename: 'a.png', length: 10, chunkSize: 1, uploadDate: new Date(), metadata: {} }]
    mockFileApi.listFilesRaw.mockResolvedValueOnce(mockRawResponse(files, '7'))

    const { listFiles } = useMongocampFiles()
    const result = await listFiles('test_images', { filter: '{"filename":{"$regex":"\\\\.png$"}}', sort: '-uploadDate', projection: 'filename', page: 2, rowsPerPage: 10 })

    expect(mockFileApi.listFilesRaw).toHaveBeenCalledWith({
      bucketName: 'test_images',
      filter: '{"filename":{"$regex":"\\\\.png$"}}',
      sort: '-uploadDate',
      projection: 'filename',
      page: 2,
      rowsPerPage: 10,
    })
    expect(result).toEqual({ files, total: 7, rowsPerPage: 10 })
  })

  it('server 2.6: a Lucene filter goes to POST …/files/search in the body, with the rows the server used', async () => {
    const files = [{ id: 'f1', filename: 'Report.PDF', length: 10, chunkSize: 1, uploadDate: new Date(), metadata: {} }]
    mockFileApi.searchFilesRaw.mockResolvedValueOnce(mockRawResponse(files, '3', '1'))

    const { listFiles } = useMongocampFiles()
    const result = await listFiles('docs', { lucene: 'filename:*report*', filterCaseInsensitive: true, sort: '-uploadDate,filename', page: 1, rowsPerPage: 10 })

    expect(mockFileApi.searchFilesRaw).toHaveBeenCalledWith({
      bucketName: 'docs',
      searchRequest: { filter: 'filename:*report*', sort: ['-uploadDate', 'filename'], projection: undefined },
      page: 1,
      rowsPerPage: 10,
      filterCaseInsensitive: true,
    })
    expect(mockFileApi.listFilesRaw).not.toHaveBeenCalled()
    expect(result).toEqual({ files, total: 3, rowsPerPage: 1 })
  })

  it('an empty Lucene filter lists everything through the search, without the case flag', async () => {
    mockFileApi.searchFilesRaw.mockResolvedValueOnce(mockRawResponse([], '0'))
    await useMongocampFiles().listFiles('docs', { lucene: '', filterCaseInsensitive: true })
    expect(mockFileApi.searchFilesRaw.mock.calls[0]![0]).toEqual({ bucketName: 'docs', searchRequest: { filter: undefined, sort: undefined, projection: undefined }, page: undefined, rowsPerPage: undefined })
  })

  it('refuses a filter too long for the server URI with a clear error and makes no request', async () => {
    const { listFiles } = useMongocampFiles()

    await expect(listFiles('test_images', { filter: `filename:${'a'.repeat(6100)}` })).rejects.toThrow('nuxtUiMongocamp.bucket.filterTooLong')
    expect(mockFileApi.listFilesRaw).not.toHaveBeenCalled()
  })

  it('counts the URL-encoded length: characters that expand when encoded can tip a filter over the limit', async () => {
    const { listFiles } = useMongocampFiles()
    // 2100 x '"' is 2100 characters raw but 6300 encoded (%22)
    await expect(listFiles('test_images', { filter: '"'.repeat(2100) })).rejects.toThrow('filterTooLong')

    mockFileApi.listFilesRaw.mockResolvedValueOnce(mockRawResponse([], '0'))
    await expect(listFiles('test_images', { filter: 'a'.repeat(6000) })).resolves.toEqual({ files: [], total: 0 })
  })

  it('defaults every option to undefined when omitted', async () => {
    mockFileApi.listFilesRaw.mockResolvedValueOnce(mockRawResponse([], '0'))

    const { listFiles } = useMongocampFiles()
    await listFiles('test_images')

    expect(mockFileApi.listFilesRaw).toHaveBeenCalledWith({
      bucketName: 'test_images',
      filter: undefined,
      sort: undefined,
      projection: undefined,
      page: undefined,
      rowsPerPage: undefined,
    })
  })

  it('defaults total to 0 when the pagination header is missing', async () => {
    mockFileApi.listFilesRaw.mockResolvedValueOnce(mockRawResponse([]))

    const { listFiles } = useMongocampFiles()
    const result = await listFiles('test_images')

    expect(result.total).toBe(0)
  })
})

describe('deleteFile', () => {
  it('tracks in-flight state, shows a success toast, and returns wasAcknowledged', async () => {
    mockFileApi.deleteFile.mockResolvedValueOnce({ wasAcknowledged: true, deletedCount: 1 })

    const { deleteFile, fileActionInFlight } = useMongocampFiles()
    const promise = deleteFile('test_images', 'file-1')
    expect(fileActionInFlight.value.has('file-1')).toBe(true)
    const result = await promise

    expect(mockFileApi.deleteFile).toHaveBeenCalledWith({ bucketName: 'test_images', fileId: 'file-1' })
    expect(result).toBe(true)
    expect(mockToastAdd).toHaveBeenCalledWith(expect.objectContaining({ color: 'success' }))
    expect(fileActionInFlight.value.has('file-1')).toBe(false)
  })

  it('treats a file that is already gone (404) as deleted, so the list is reloaded', async () => {
    mockFileApi.deleteFile.mockRejectedValueOnce(Object.assign(new Error('Response returned an error code'), { name: 'ResponseError', response: { status: 404 } }))
    const result = await useMongocampFiles().deleteFile('test_images', 'gone')
    expect(result).toBe(true)
    expect(mockToastAdd).toHaveBeenCalledWith(expect.objectContaining({ color: 'success' }))
  })

  it('shows an error toast, clears in-flight state and returns false when the call fails', async () => {
    mockFileApi.deleteFile.mockRejectedValueOnce(new Error('boom'))

    const { deleteFile, fileActionInFlight } = useMongocampFiles()
    const result = await deleteFile('test_images', 'file-1')

    expect(result).toBe(false)
    expect(mockToastAdd).toHaveBeenCalledWith(expect.objectContaining({ color: 'error' }))
    expect(fileActionInFlight.value.has('file-1')).toBe(false)
  })
})

describe('updateFileInformation', () => {
  it('nests filename/metadata under updateFileInformationRequest, shows a success toast, and returns wasAcknowledged', async () => {
    mockFileApi.updateFileInformation.mockResolvedValueOnce({ wasAcknowledged: true, modifiedCount: 1, matchedCount: 1 })

    const { updateFileInformation, fileActionInFlight } = useMongocampFiles()
    const promise = updateFileInformation('test_images', 'file-1', { filename: 'renamed.png', metadata: { owner: 'alice' } })
    expect(fileActionInFlight.value.has('file-1')).toBe(true)
    const result = await promise

    expect(mockFileApi.updateFileInformation).toHaveBeenCalledWith({
      bucketName: 'test_images',
      fileId: 'file-1',
      updateFileInformationRequest: { filename: 'renamed.png', metadata: { owner: 'alice' } },
    })
    expect(result).toBe(true)
    expect(mockToastAdd).toHaveBeenCalledWith(expect.objectContaining({ color: 'success' }))
    expect(fileActionInFlight.value.has('file-1')).toBe(false)
  })

  it('shows an error toast, clears in-flight state and returns false when the call fails', async () => {
    mockFileApi.updateFileInformation.mockRejectedValueOnce(new Error('boom'))

    const { updateFileInformation, fileActionInFlight } = useMongocampFiles()
    const result = await updateFileInformation('test_images', 'file-1', { filename: 'renamed.png' })

    expect(result).toBe(false)
    expect(mockToastAdd).toHaveBeenCalledWith(expect.objectContaining({ color: 'error' }))
    expect(fileActionInFlight.value.has('file-1')).toBe(false)
  })
})

describe('listBuckets', () => {
  it('passes through the bucket name list', async () => {
    mockBucketApi.listBuckets.mockResolvedValueOnce(['test_images', 'test_docs'])

    const { listBuckets } = useMongocampFiles()
    const result = await listBuckets()

    expect(mockBucketApi.listBuckets).toHaveBeenCalledWith()
    expect(result).toEqual(['test_images', 'test_docs'])
  })
})

describe('getBucketInfo', () => {
  it('calls bucketApi.getBucket with the bucket name', async () => {
    const info = { name: 'test_images', files: 3, size: 1024, avgObjectSize: 341 }
    mockBucketApi.getBucket.mockResolvedValueOnce(info)

    const { getBucketInfo } = useMongocampFiles()
    const result = await getBucketInfo('test_images')

    expect(mockBucketApi.getBucket).toHaveBeenCalledWith({ bucketName: 'test_images' })
    expect(result).toBe(info)
  })
})

describe('clearBucket', () => {
  it('tracks in-flight state, shows a success toast, and returns the API boolean', async () => {
    mockBucketApi.clearBucket.mockResolvedValueOnce({ value: true })

    const { clearBucket, bucketActionInFlight } = useMongocampFiles()
    const promise = clearBucket('test_images')
    expect(bucketActionInFlight.value.has('test_images')).toBe(true)
    const result = await promise

    expect(mockBucketApi.clearBucket).toHaveBeenCalledWith({ bucketName: 'test_images' })
    expect(result).toBe(true)
    expect(mockToastAdd).toHaveBeenCalledWith(expect.objectContaining({ color: 'success' }))
    expect(bucketActionInFlight.value.has('test_images')).toBe(false)
  })

  it('shows an error toast, clears in-flight state and returns false when the call fails', async () => {
    mockBucketApi.clearBucket.mockRejectedValueOnce(new Error('boom'))

    const { clearBucket, bucketActionInFlight } = useMongocampFiles()
    const result = await clearBucket('test_images')

    expect(result).toBe(false)
    expect(mockToastAdd).toHaveBeenCalledWith(expect.objectContaining({ color: 'error' }))
    expect(bucketActionInFlight.value.has('test_images')).toBe(false)
  })
})

describe('deleteBucket', () => {
  it('tracks in-flight state, shows a success toast, and returns the API boolean', async () => {
    mockBucketApi.deleteBucket.mockResolvedValueOnce({ value: true })

    const { deleteBucket, bucketActionInFlight } = useMongocampFiles()
    const promise = deleteBucket('test_images')
    expect(bucketActionInFlight.value.has('test_images')).toBe(true)
    const result = await promise

    expect(mockBucketApi.deleteBucket).toHaveBeenCalledWith({ bucketName: 'test_images' })
    expect(result).toBe(true)
    expect(mockToastAdd).toHaveBeenCalledWith(expect.objectContaining({ color: 'success' }))
    expect(bucketActionInFlight.value.has('test_images')).toBe(false)
  })

  it('shows an error toast, clears in-flight state and returns false when the call fails', async () => {
    mockBucketApi.deleteBucket.mockRejectedValueOnce(new Error('boom'))

    const { deleteBucket, bucketActionInFlight } = useMongocampFiles()
    const result = await deleteBucket('test_images')

    expect(result).toBe(false)
    expect(mockToastAdd).toHaveBeenCalledWith(expect.objectContaining({ color: 'error' }))
    expect(bucketActionInFlight.value.has('test_images')).toBe(false)
  })
})

describe('uploadFiles', () => {
  it('uploads every file, reports failures per file and keeps going', async () => {
    mockFileApi.insertFile.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('too big')).mockResolvedValueOnce({})
    const files = ['a.txt', 'b.txt', 'c.txt'].map(n => new File(['x'], n))
    const progress: number[] = []

    const { uploadFiles, uploading } = useMongocampFiles()
    const result = await uploadFiles('pics', files, { onProgress: done => progress.push(done) })

    expect(result).toEqual({ uploaded: ['a.txt', 'c.txt'], failed: [{ name: 'b.txt', message: 'too big' }], aborted: false })
    expect(mockFileApi.insertFile).toHaveBeenCalledWith(expect.objectContaining({ bucketName: 'pics', fileName: 'c.txt' }))
    expect(progress).toEqual([0, 1, 2, 3])
    expect(uploading.value).toBe(false)
    expect(mockToastAdd).not.toHaveBeenCalled()
  })

  // server 2.8 stores a multipart file name garbled (latin1); only the `fileName` query parameter keeps it (plan 37 phase 1)
  it('sends a non-ASCII file name as fileName, from both upload paths', async () => {
    mockFileApi.insertFile.mockResolvedValue({})
    const file = new File(['x'], 'Übersicht – März.pdf')
    const { uploadFile, uploadFiles } = useMongocampFiles()
    await uploadFile('pics.files', file)
    await uploadFiles('pics', [file])

    expect(mockFileApi.insertFile.mock.calls.map(call => call[0].fileName)).toEqual(['Übersicht – März.pdf', 'Übersicht – März.pdf'])
  })

  it('names the server limit for a file over GRIDFS_UPLOAD_MAX_BYTES (413, server 2.5)', async () => {
    mockFileApi.insertFile.mockRejectedValueOnce(Object.assign(new Error('Response returned an error code'), {
      name: 'ResponseError',
      response: new Response(JSON.stringify({ code: -1, msg: 'the file is greater than GRIDFS_UPLOAD_MAX_BYTES' }), { status: 413 }),
    }))
    const { uploadFiles } = useMongocampFiles()
    const result = await uploadFiles('pics', [new File(['x'], 'big.bin')])
    expect(result.failed).toEqual([{ name: 'big.bin', message: 'nuxtUiMongocamp.errors.tooLargeDetail' }])
  })

  it('server 2.6: the upload code 4132 has its own message', async () => {
    mockFileApi.insertFile.mockRejectedValueOnce(Object.assign(new Error('Response returned an error code'), {
      name: 'ResponseError',
      response: new Response(JSON.stringify({ code: 4132, msg: 'the file is greater than GRIDFS_UPLOAD_MAX_BYTES' }), { status: 413 }),
    }))
    const { uploadFiles } = useMongocampFiles()
    const result = await uploadFiles('pics', [new File(['x'], 'big.bin')])
    expect(result.failed).toEqual([{ name: 'big.bin', message: 'nuxtUiMongocamp.errors.tooLargeUpload' }])
  })

  it('refuses a file over the known upload limit without sending it, and uploads the others', async () => {
    mockFileApi.insertFile.mockResolvedValue({})
    const { uploadFiles } = useMongocampFiles()
    const result = await uploadFiles('pics', [new File(['0123456789ab'], 'big.bin'), new File(['x'], 'small.txt')], { maxBytes: 10 })
    expect(result.failed).toEqual([{ name: 'big.bin', message: 'nuxtUiMongocamp.bucket.fileOverLimit' }])
    expect(result.uploaded).toEqual(['small.txt'])
    expect(mockFileApi.insertFile).toHaveBeenCalledTimes(1)
  })

  it('stops before the next file when aborted', async () => {
    const controller = new AbortController()
    mockFileApi.insertFile.mockImplementation(async () => {
      controller.abort()
    })
    const files = ['a.txt', 'b.txt'].map(n => new File(['x'], n))

    const { uploadFiles } = useMongocampFiles()
    const result = await uploadFiles('pics', files, { signal: controller.signal })

    expect(result).toEqual({ uploaded: ['a.txt'], failed: [], aborted: true })
    expect(mockFileApi.insertFile).toHaveBeenCalledTimes(1)
  })
})

describe('fetchFileBlob', () => {
  it('returns the blob without downloading', async () => {
    const blob = new Blob(['x'])
    mockFileApi.getFile.mockResolvedValueOnce(blob)
    const { fetchFileBlob } = useMongocampFiles()
    expect(await fetchFileBlob('pics', 'f1')).toBe(blob)
    expect(mockFileApi.getFile).toHaveBeenCalledWith({ bucketName: 'pics', fileId: 'f1' })
  })
})

// server 2.11: signed links, answered relative to the API (plan 38 phase 1)
describe('signed file links', () => {
  const LINK = { token: 'tok', url: '/files/signed/tok', expiresAt: '2026-12-03T21:48:53.000Z' }

  it('creates a link with the duration and makes it absolute after the server address', async () => {
    vi.stubGlobal('window', { location: { origin: 'http://localhost:3000' } })
    mockFileApi.createFileLink.mockResolvedValue(LINK)
    const link = await useMongocampFiles().createFileLink('avatars', 'f'.repeat(24), { expiresIn: 3600 })
    expect(mockFileApi.createFileLink).toHaveBeenCalledWith({ bucketName: 'avatars', fileId: 'f'.repeat(24), fileLinkRequest: { expiresIn: 3600 } })
    expect(link).toEqual({ url: 'http://localhost:3000/api/mongocamp-server/files/signed/tok', expiresAt: new Date(LINK.expiresAt), token: 'tok' })
    vi.unstubAllGlobals()
  })

  it('in proxy mode the link goes through the proxy route', async () => {
    vi.stubGlobal('window', { location: { origin: 'https://app.example.com' } })
    mockProxyMode.mockReturnValueOnce(true)
    mockFileApi.createFileLink.mockResolvedValue(LINK)
    expect((await useMongocampFiles().createFileLink('avatars', 'f'.repeat(24))).url).toBe('https://app.example.com/api/_mongocamp/files/signed/tok')
    expect(mockFileApi.createFileLink.mock.calls.at(-1)![0]).toMatchObject({ fileLinkRequest: {} })
    vi.unstubAllGlobals()
  })

  it('revokes every link of a bucket', async () => {
    mockBucketApi.revokeFileLinks.mockResolvedValue({ value: true })
    await useMongocampFiles().revokeFileLinks('avatars')
    expect(mockBucketApi.revokeFileLinks).toHaveBeenCalledWith({ bucketName: 'avatars' })
  })
})
