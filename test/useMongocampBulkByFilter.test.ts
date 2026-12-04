import { beforeEach, describe, expect, it, vi } from 'vitest'

const countDocumentsByBody = vi.fn()
const deleteMany = vi.fn()
const updateMany = vi.fn()

vi.mock('#imports', () => ({
  useMongocampClientApi: () => ({ documentApi: { countDocumentsByBody, deleteMany, updateMany } }),
}))

const { useMongocampBulkByFilter } = await import('../src/runtime/composables/useMongocampBulkByFilter')

beforeEach(() => vi.clearAllMocks())

describe('useMongocampBulkByFilter', () => {
  it('counts with the Lucene filter, and without one for an empty filter', async () => {
    countDocumentsByBody.mockResolvedValue({ count: 7 })
    const { countDocuments: count } = useMongocampBulkByFilter()

    expect(await count('people', 'age:[18 TO 99]')).toBe(7)
    expect(countDocumentsByBody).toHaveBeenLastCalledWith({ collectionName: 'people', countRequest: { filter: 'age:[18 TO 99]' } }, undefined)

    await count('people', '  ')
    expect(countDocumentsByBody).toHaveBeenLastCalledWith({ collectionName: 'people', countRequest: { filter: undefined } }, undefined)
  })

  it('passes filterCaseInsensitive and a signal from the options object to every call', async () => {
    countDocumentsByBody.mockResolvedValue({ count: 2 })
    deleteMany.mockResolvedValue({ deletedCount: 2 })
    updateMany.mockResolvedValue({ matchedCount: 2, modifiedCount: 2 })
    const signal = new AbortController().signal
    const bulk = useMongocampBulkByFilter()

    await bulk.countDocuments('people', 'name:ali*', { filterCaseInsensitive: true, signal })
    expect(countDocumentsByBody).toHaveBeenLastCalledWith({ collectionName: 'people', countRequest: { filter: 'name:ali*' }, filterCaseInsensitive: true }, { signal })
    await bulk.deleteByFilter('people', 'name:ali*', { filterCaseInsensitive: true })
    expect(deleteMany.mock.lastCall![0]).toMatchObject({ requestBody: { $lucene: 'name:ali*' }, filterCaseInsensitive: true })
    await bulk.updateByFilter('people', 'name:ali*', { seen: true }, { filterCaseInsensitive: true })
    expect(updateMany.mock.lastCall![0]).toMatchObject({ updateRequest: { filter: { $lucene: 'name:ali*' } }, filterCaseInsensitive: true })
  })

  it('deletes by the filter sent as $lucene in the body and no matchAll', async () => {
    deleteMany.mockResolvedValue({ deletedCount: 3 })
    const controller = new AbortController()

    expect(await useMongocampBulkByFilter().deleteByFilter('people', 'name:a*', controller.signal)).toBe(3)
    expect(deleteMany).toHaveBeenCalledWith(
      { collectionName: 'people', requestBody: { $lucene: 'name:a*' }, matchAll: undefined },
      { signal: controller.signal },
    )
  })

  it('asks for matchAll only when there is no filter at all', async () => {
    deleteMany.mockResolvedValue({ deletedCount: 9 })
    await useMongocampBulkByFilter().deleteByFilter('people', '')

    expect(deleteMany).toHaveBeenCalledWith({ collectionName: 'people', requestBody: {}, matchAll: true }, undefined)
  })

  it('updates by the filter sent as $lucene in the body and reports matched and modified', async () => {
    updateMany.mockResolvedValue({ matchedCount: 5, modifiedCount: 4 })

    const result = await useMongocampBulkByFilter().updateByFilter('people', 'active:true', { status: 'x', n: 2 })

    expect(result).toEqual({ matched: 5, modified: 4 })
    expect(updateMany).toHaveBeenCalledWith(
      { collectionName: 'people', updateRequest: { filter: { $lucene: 'active:true' }, document: { status: 'x', n: 2 } }, matchAll: undefined },
      undefined,
    )
  })
})
