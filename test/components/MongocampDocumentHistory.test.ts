import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { DOMWrapper, enableAutoUnmount } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { clearNuxtState } from '#imports'
import { UApp } from '#components'
import MongocampDocumentHistory from '../../src/runtime/components/MongocampDocumentHistory.vue'

enableAutoUnmount(afterEach)

const mockHistoryRaw = vi.fn()
const mockRestoreVersion = vi.fn()
const mockDeclaration = vi.fn(async (): Promise<unknown> => {
  throw Object.assign(new Error('not declared'), { response: { status: 404 } })
})

mockNuxtImport('useMongocampApi', () => () => ({
  documentApi: { getDocumentHistoryRaw: mockHistoryRaw, restoreDocumentVersion: mockRestoreVersion },
  collectionApi: { getCollectionDeclarationRaw: mockDeclaration },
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

  it('names the administrator who wrote for the user (server 3.1.1 actedBy) and accepts the 3.1.2 `id`', async () => {
    const { _id, ...rest } = entry(3)
    mockHistoryRaw.mockResolvedValue(page([{ ...rest, id: _id.$oid, actedBy: 'root' }, entry(2, 'insert')], 2))
    await mountHistory()

    const entries = drawer().findAll('[data-test="history-entry"]')
    expect(entries[0]!.find('[data-test="history-acted-by"]').text()).toBe('by administrator root')
    expect(entries[0]!.text()).toContain('user3')
    expect(entries[1]!.find('[data-test="history-acted-by"]').exists()).toBe(false)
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

  // server 2.11: restore a version from a record (plan 38 phase 1 answers)
  describe('restore a version', () => {
    async function mountRestorable(canRestore = true) {
      const restored: string[] = []
      const component = await mountSuspended(defineComponent({
        setup: () => () => h(UApp, () => h(MongocampDocumentHistory, {
          collection: 'orders',
          documentId: 'd'.repeat(24),
          open: true,
          canRestore,
          onRestored: (id: string) => restored.push(id),
        })),
      }), { route: '/' })
      await wait()
      return { component, restored }
    }
    const openFirst = async () => {
      await drawer().find('[data-test="history-toggle"]').trigger('click')
      await wait()
    }

    it('offers no restore without canRestore', async () => {
      mockHistoryRaw.mockResolvedValue(page([entry(2)], 1))
      await mountRestorable(false)
      await openFirst()
      expect(drawer().find('[data-test="history-restore-after"]').exists()).toBe(false)
    })

    it('restores the state after a record (default) after a confirmation, reloads and emits restored', async () => {
      mockHistoryRaw.mockResolvedValue(page([entry(2)], 1))
      mockRestoreVersion.mockResolvedValue({ modifiedCount: 1 })
      const { restored } = await mountRestorable()
      await openFirst()
      await drawer().find('[data-test="history-restore-after"]').trigger('click')
      await wait()
      expect(drawer().find('[data-test="history-restore-confirm"]').text()).toContain('state after this write')
      expect(mockRestoreVersion).not.toHaveBeenCalled()
      const reads = mockHistoryRaw.mock.calls.length
      await drawer().find('[data-test="history-restore-confirm-button"]').trigger('click')
      await wait()
      expect(mockRestoreVersion).toHaveBeenCalledWith({ collectionName: 'orders', documentId: 'd'.repeat(24), auditId: '2'.padStart(24, '0') }, expect.anything())
      expect(restored).toEqual(['d'.repeat(24)])
      expect(mockHistoryRaw.mock.calls.length).toBeGreaterThan(reads)
    })

    it('restores the state before with state=before; a refusal stays in the dialog', async () => {
      mockHistoryRaw.mockResolvedValue(page([entry(2)], 1))
      mockRestoreVersion.mockRejectedValue(Object.assign(new Error('Response returned an error code'), {
        name: 'ResponseError',
        response: new Response(JSON.stringify({ code: 4033, msg: 'the access rules of the collection orders do not allow to update for this user' }), { status: 403 }),
      }))
      const { restored } = await mountRestorable()
      await openFirst()
      await drawer().find('[data-test="history-restore-before"]').trigger('click')
      await wait()
      await drawer().find('[data-test="history-restore-confirm-button"]').trigger('click')
      await wait()
      expect(mockRestoreVersion.mock.calls[0]![0]).toMatchObject({ state: 'before' })
      expect(drawer().find('[data-test="history-restore-error"]').text()).toBe('The access rules of this collection do not allow this.')
      expect(restored).toEqual([])
    })

    it('a restore record names the record it came from and opens it', async () => {
      const restore = { ...entry(3, 'restore'), restoredFrom: { $oid: '1'.padStart(24, '0') } }
      mockHistoryRaw.mockResolvedValue(page([restore, entry(1)], 2))
      await mountRestorable()
      const link = drawer().find('[data-test="history-restored-from"]')
      expect(link.text()).toContain('from the record of')
      expect(drawer().findAll('[data-test="history-details"]')).toHaveLength(0)
      await link.trigger('click')
      await wait()
      expect(drawer().findAll('[data-test="history-details"]')).toHaveLength(1)
    })

    it('on a drafts collection the confirmation says the restored state waits in the working copy', async () => {
      clearNuxtState('mongocamp-declarations')
      mockDeclaration.mockImplementationOnce(async () => ({ raw: new Response(JSON.stringify({ name: 'orders', drafts: { readers: { kind: 'all' } } })) }))
      mockHistoryRaw.mockResolvedValue(page([entry(2)], 1))
      await mountRestorable()
      await openFirst()
      await drawer().find('[data-test="history-restore-after"]').trigger('click')
      await wait()
      expect(drawer().find('[data-test="history-restore-confirm"]').text()).toContain('becomes its working copy')
    })
  })
})
