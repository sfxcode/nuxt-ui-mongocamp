import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockRestoreDocument = vi.fn()

vi.mock('#imports', () => ({
  useMongocampClientApi: () => ({ documentApi: { restoreDocument: mockRestoreDocument } }),
}))

const { useMongocampSoftDelete } = await import('../src/runtime/composables/useMongocampSoftDelete')

const failure = (status: number) => Object.assign(new Error('Response returned an error code'), { response: new Response('{}', { status }) })

beforeEach(() => {
  vi.resetAllMocks()
})

describe('useMongocampSoftDelete', () => {
  it('restores a deleted document, with a timeout', async () => {
    mockRestoreDocument.mockResolvedValue({ wasAcknowledged: true, modifiedCount: 1, matchedCount: 1 })
    const { restoreDocument } = useMongocampSoftDelete()
    await expect(restoreDocument('orders', 'a'.repeat(24))).resolves.toBe('restored')
    expect(mockRestoreDocument.mock.calls[0]![0]).toEqual({ collectionName: 'orders', documentId: 'a'.repeat(24) })
    expect(mockRestoreDocument.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal)
  })

  it('reads 404 (not deleted any more, or gone) as an outcome, and rejects everything else', async () => {
    const { restoreDocument } = useMongocampSoftDelete()
    mockRestoreDocument.mockRejectedValueOnce(failure(404))
    await expect(restoreDocument('orders', 'x')).resolves.toBe('notDeleted')
    mockRestoreDocument.mockRejectedValueOnce(failure(403))
    await expect(restoreDocument('orders', 'x')).rejects.toThrow()
  })
})
