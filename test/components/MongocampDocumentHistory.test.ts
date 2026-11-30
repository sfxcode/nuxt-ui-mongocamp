import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { DOMWrapper, enableAutoUnmount } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { UApp } from '#components'
import MongocampDocumentHistory from '../../src/runtime/components/MongocampDocumentHistory.vue'

enableAutoUnmount(afterEach)

const mockHistoryRaw = vi.fn()

mockNuxtImport('useMongocampApi', () => () => ({
  documentApi: { getDocumentHistoryRaw: mockHistoryRaw },
  collectionApi: {},
}))

function wait(ms = 50) {
  return new Promise(resolve => setTimeout(resolve, ms))
}
const drawer = () => new DOMWrapper(document.body)

function entry(n: number, operation = 'update') {
  return {
    _id: { $oid: String(n).padStart(24, '0') },
    operation,
    user: `user${n}`,
    at: { $date: `2026-11-${String(10 + n).padStart(2, '0')}T10:00:00Z` },
    documentId: { $oid: 'd'.repeat(24) },
    before: { name: `v${n - 1}` },
    after: { name: `v${n}` },
  }
}
function page(entries: unknown[], total: number) {
  return { raw: new Response(JSON.stringify(entries), { headers: { 'x-pagination-count-rows': String(total) } }), value: () => Promise.resolve(entries) }
}

async function mountHistory(open = true) {
  const isOpen = ref(open)
  const component = await mountSuspended(defineComponent({
    setup: () => () => h(UApp, () => h(MongocampDocumentHistory, {
      'collection': 'orders',
      'documentId': 'd'.repeat(24),
      'pageSize': 2,
      'open': isOpen.value,
      'onUpdate:open': (value: boolean) => (isOpen.value = value),
    })),
  }), { route: '/' })
  await wait()
  return { component, isOpen }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('MongocampDocumentHistory', () => {
  it('asks nothing while closed', async () => {
    mockHistoryRaw.mockResolvedValue(page([], 0))
    await mountHistory(false)
    expect(mockHistoryRaw).not.toHaveBeenCalled()
  })

  it('shows the newest records with operation, user and changed fields; a record opens into a compare', async () => {
    mockHistoryRaw.mockResolvedValue(page([entry(3), entry(2, 'insert')], 2))
    await mountHistory()

    expect(mockHistoryRaw.mock.calls[0]![0]).toMatchObject({ collectionName: 'orders', documentId: 'd'.repeat(24), page: 1, rowsPerPage: 2 })
    const entries = drawer().findAll('[data-test="history-entry"]')
    expect(entries).toHaveLength(2)
    expect(entries[0]!.find('[data-test="history-operation"]').text()).toBe('Updated')
    expect(entries[0]!.text()).toContain('user3')
    expect(entries[0]!.text()).toContain('name')
    expect(entries[1]!.find('[data-test="history-operation"]').text()).toBe('Inserted')

    expect(entries[0]!.find('[data-test="history-details"]').exists()).toBe(false)
    await entries[0]!.find('[data-test="history-toggle"]').trigger('click')
    await wait()
    const details = drawer().findAll('[data-test="history-entry"]')[0]!.find('[data-test="history-details"]')
    expect(details.text()).toContain('v2')
    expect(details.text()).toContain('v3')
  })

  it('loads older records and appends them', async () => {
    mockHistoryRaw.mockResolvedValueOnce(page([entry(5), entry(4)], 3)).mockResolvedValueOnce(page([entry(3)], 3))
    await mountHistory()
    await drawer().find('[data-test="history-load-older"]').trigger('click')
    await wait()

    expect(mockHistoryRaw.mock.calls[1]![0]).toMatchObject({ page: 2 })
    expect(drawer().findAll('[data-test="history-entry"]')).toHaveLength(3)
    expect(drawer().find('[data-test="history-load-older"]').exists()).toBe(false)
  })

  it('says when a collection is not audited (404) instead of showing an error', async () => {
    mockHistoryRaw.mockRejectedValue(Object.assign(new Error('x'), { response: new Response('{}', { status: 404 }) }))
    await mountHistory()
    expect(drawer().text()).toContain('No history: the collection is not audited')
  })
})
