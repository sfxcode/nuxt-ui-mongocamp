import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h } from 'vue'
import { DOMWrapper, enableAutoUnmount } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { UApp } from '#components'
import MongocampCollectionHistory from '../../src/runtime/components/MongocampCollectionHistory.vue'

enableAutoUnmount(afterEach)

const mockCollectionHistoryRaw = vi.fn()
const mockDocumentHistoryRaw = vi.fn()

mockNuxtImport('useMongocampApi', () => () => ({
  documentApi: { getDocumentHistoryRaw: mockDocumentHistoryRaw },
  collectionApi: { getCollectionHistoryRaw: mockCollectionHistoryRaw },
}))

function wait(ms = 50) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

const ENTRIES = [
  { _id: { $oid: '1'.repeat(24) }, operation: 'restore', user: 'ann', at: { $date: '2026-11-30T10:00:00Z' }, documentId: { $oid: 'd'.repeat(24) }, before: { n: 1, deletedAt: { $date: '2026-11-29T10:00:00Z' } }, after: { n: 1 } },
  { _id: { $oid: '2'.repeat(24) }, operation: 'update', user: 'bob', at: { $date: '2026-11-29T10:00:00Z' }, documentId: null, summary: { matched: 20000 } },
]
const page = (entries: unknown[], total: number) => ({ raw: new Response(JSON.stringify(entries), { headers: { 'x-pagination-count-rows': String(total) } }), value: () => Promise.resolve(entries) })

async function mountHistory() {
  const component = await mountSuspended(defineComponent({
    setup: () => () => h(UApp, () => h(MongocampCollectionHistory, { collection: 'orders' })),
  }), { route: '/' })
  await wait()
  return component
}

beforeEach(() => {
  vi.clearAllMocks()
  mockCollectionHistoryRaw.mockResolvedValue(page(ENTRIES, 2))
  mockDocumentHistoryRaw.mockResolvedValue(page([], 0))
})

describe('MongocampCollectionHistory', () => {
  it('asks nothing until opened, then shows the records with their documents and a summary record', async () => {
    const component = await mountHistory()
    expect(mockCollectionHistoryRaw).not.toHaveBeenCalled()

    await component.find('[data-test="history-open"]').trigger('click')
    await wait()
    expect(mockCollectionHistoryRaw.mock.calls[0]![0]).toMatchObject({ collectionName: 'orders', page: 1 })
    expect(mockCollectionHistoryRaw.mock.calls[0]![0]).not.toHaveProperty('since')
    const entries = component.findAll('[data-test="history-entry"]')
    expect(entries).toHaveLength(2)
    expect(entries[0]!.find('[data-test="history-document"]').text()).toBe('d'.repeat(24))
    expect(entries[1]!.text()).toContain('A write of many documents')
    expect(entries[1]!.find('[data-test="history-document"]').exists()).toBe(false)
  })

  it('sends the chosen day as since, from midnight UTC', async () => {
    const component = await mountHistory()
    await component.find('[data-test="history-open"]').trigger('click')
    await wait()
    await component.find('[data-test="history-since"]').setValue('2026-11-01')
    await wait()
    expect(mockCollectionHistoryRaw.mock.calls.at(-1)![0]).toMatchObject({ since: '2026-11-01T00:00:00.000Z' })
  })

  it('a 403 is a note, not an error', async () => {
    mockCollectionHistoryRaw.mockRejectedValue(Object.assign(new Error('x'), { response: new Response('{"code":4011,"msg":"user not authorized for collection"}', { status: 403 }) }))
    const component = await mountHistory()
    await component.find('[data-test="history-open"]').trigger('click')
    await wait()
    expect(component.find('[data-test="history-forbidden"]').text()).toContain('Only administrators of the collection')
  })

  it('opens the history of a record\'s document', async () => {
    const component = await mountHistory()
    await component.find('[data-test="history-open"]').trigger('click')
    await wait()
    await component.find('[data-test="history-document"]').trigger('click')
    await wait()
    expect(mockDocumentHistoryRaw.mock.calls[0]![0]).toMatchObject({ collectionName: 'orders', documentId: 'd'.repeat(24) })
    expect(new DOMWrapper(document.body).find('.mongocamp-document-history').exists()).toBe(true)
  })
})
