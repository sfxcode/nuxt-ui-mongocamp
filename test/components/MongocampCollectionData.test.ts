import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { DOMWrapper, enableAutoUnmount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { clearNuxtState } from '#imports'
import { UApp, USelect, USelectMenu } from '#components'
import MongocampCollectionData from '../../src/runtime/components/MongocampCollectionData.vue'
import MongocampCollectionCharts from '../../src/runtime/components/MongocampCollectionCharts.vue'
import MongocampQueryBar from '../../src/runtime/components/MongocampQueryBar.vue'
import MongocampExportAll from '../../src/runtime/components/MongocampExportAll.vue'
import MongocampBulkEdit from '../../src/runtime/components/MongocampBulkEdit.vue'
import MongocampVersionConflict from '../../src/runtime/components/MongocampVersionConflict.vue'
import { emptyQueryState } from '../../src/runtime/utils/queryState'
import type { QueryState } from '../../src/runtime/utils/queryState'
import MongocampBulkDelete from '../../src/runtime/components/MongocampBulkDelete.vue'

// UModal's close transition is timer-based, so a stale modal from a previous test can still
// be in document.body (which modal() queries globally) when the next test starts — force an
// immediate unmount between tests instead of waiting out the animation.
enableAutoUnmount(afterEach)

// See test/components/MongocampRoles.test.ts for why each of these helpers is needed.
function withUApp(component: unknown) {
  return defineComponent({
    inheritAttrs: false,
    setup(_props, { attrs }) {
      return () => h(UApp, () => h(component as never, attrs))
    },
  })
}

function wait(ms = 50) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function modal() {
  return new DOMWrapper(document.body)
}

function findInputByLabel(scope: DOMWrapper<Element>, labelText: string) {
  const label = scope.findAll('label').find(l => l.text().replace(/\s*\*$/, '') === labelText)
  const id = label?.attributes('for')
  if (!id) throw new Error(`No label found with text "${labelText}"`)
  return scope.find(`#${id}`)
}

const mockDownload = vi.hoisted(() => vi.fn())

vi.mock('../../src/runtime/utils/exportRows', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/runtime/utils/exportRows')>(),
  downloadTextFile: mockDownload,
}))

const mockListDocumentsRaw = vi.fn()
const mockGetDocumentRaw = vi.fn()
const mockInsert = vi.fn()
const mockUpdate = vi.fn()
const mockUpdatePartial = vi.fn()
const mockUpdateMany = vi.fn()
const mockDistinctRaw = vi.fn()
const mockGetFieldDetails = vi.fn()
const mockDeleteMany = vi.fn()
const mockCountDocuments = vi.fn()
const mockDelete = vi.fn()
const mockRestoreDocument = vi.fn()
const mockDocumentHistoryRaw = vi.fn()
const mockGetFileInformation = vi.fn()
const mockPublish = vi.fn()
const mockUnpublish = vi.fn()
const mockDiscardDraft = vi.fn()
const mockGetFile = vi.fn()
const mockInsertFile = vi.fn()
const mockCreateIndexForField = vi.fn()
// server 2.3: the declaration of a collection; by default none is declared (404)
const mockGetDeclarationRaw = vi.fn()
const mockCapabilities = vi.fn()
const notDeclared = () => Promise.reject(Object.assign(new Error('not declared'), { response: new Response('{}', { status: 404 }) }))
function declare(declaration: Record<string, unknown>) {
  mockGetDeclarationRaw.mockImplementation(async () => ({ raw: new Response(JSON.stringify({ name: 'customers', database: 'db', validation: 'warn', protectedFields: [], indexes: [], refs: [], ...declaration })) }))
}
// `grants` = the rows `GET /auth/permissions` knows; undefined ⇒ the request fails (fail-open)
type PermissionRow = { name: string, read: boolean, write: boolean, administrate: boolean }
const session: { isAdmin: boolean, grants?: PermissionRow[] } = { isAdmin: false }
// like the server: one row per asked collection (name ignoring case, all false without a grant)
const mockUserPermissions = vi.fn(async (request: { collection?: string }) => {
  if (!session.grants) throw new Error('permissions not available')
  if (!request.collection) return session.grants
  const wanted = request.collection.toLowerCase()
  const found = session.grants.filter(row => row.name.toLowerCase() === wanted)
  return found.length ? found : [{ name: request.collection, read: false, write: false, administrate: false }]
})

function mockRawResponse<T>(value: T, totalHeader?: string) {
  return {
    raw: { headers: { get: (name: string) => (name === 'x-pagination-count-rows' ? (totalHeader ?? null) : null) } },
    value: () => Promise.resolve(value),
  }
}

// what `getDocumentRaw` answers for an `extendedJson=canonical` read: a fresh response per call (a body can be read once)
function serveTyped(doc: unknown) {
  mockGetDocumentRaw.mockImplementation(async () => ({ raw: new Response(JSON.stringify(doc)), value: () => Promise.resolve({}) }))
}

// useMongocampApi is a genuine Nuxt auto-import (from '#imports', re-exported by
// @sfxcode/nuxt-mongocamp-server) — unlike this module's own composables (imported via
// relative paths, mocked with plain vi.mock elsewhere), so mockNuxtImport is the right tool
// here. It also covers useMongocampFiles's internal useMongocampApi() call, since both
// resolve through the same auto-import binding.
mockNuxtImport('useMongocampApi', () => {
  return () => ({
    documentApi: {
      listDocumentsRaw: mockListDocumentsRaw,
      // the table POSTs the search; the assertions keep reading the flat `{ filter, sort, projection, page }` shape
      searchDocumentsRaw: (request: { collectionName: string, searchRequest: object, page?: number, after?: string, rowsPerPage?: number, extendedJson?: string, filterCaseInsensitive?: boolean, withDeleted?: boolean, q?: string, drafts?: boolean }, init?: unknown) =>
        (init === undefined ? mockListDocumentsRaw : (r: object) => mockListDocumentsRaw(r, init))({ collectionName: request.collectionName, ...request.searchRequest, page: request.page, ...(request.after !== undefined ? { after: request.after } : {}), rowsPerPage: request.rowsPerPage, extendedJson: request.extendedJson, ...(request.filterCaseInsensitive ? { filterCaseInsensitive: true } : {}), ...(request.withDeleted ? { withDeleted: true } : {}), ...(request.q ? { q: request.q } : {}), ...(request.drafts ? { drafts: true } : {}) }),
      getDocumentRaw: mockGetDocumentRaw,
      insert: mockInsert,
      update: mockUpdate,
      updateDocumentPartial: mockUpdatePartial,
      updateMany: mockUpdateMany,
      deleteMany: mockDeleteMany,
      countDocumentsByBody: mockCountDocuments,
      _delete: mockDelete,
      restoreDocument: mockRestoreDocument,
      publishDocument: mockPublish,
      unpublishDocument: mockUnpublish,
      discardDocumentDraft: mockDiscardDraft,
      getDocumentHistoryRaw: mockDocumentHistoryRaw,
    },
    fileApi: {
      getFileInformation: mockGetFileInformation,
      getFile: mockGetFile,
      insertFile: mockInsertFile,
    },
    bucketApi: {},
    collectionApi: { distinctRaw: mockDistinctRaw, getFieldDetails: mockGetFieldDetails, getCollectionDeclarationRaw: mockGetDeclarationRaw },
    indexApi: { createIndexForField: mockCreateIndexForField },
    authApi: { userPermissions: mockUserPermissions },
    systemApi: { systemCapabilities: mockCapabilities },
  })
})

// who is signed in decides whether the header index menu is offered
mockNuxtImport('useMongocampStorage', () => () => ({ value: { profile: { user: 'alice@example.com', isAdmin: session.isAdmin, roles: [] } } }))

beforeEach(() => {
  vi.clearAllMocks()
  mockGetDocumentRaw.mockReset() // a typed read set by one test must not answer the next
  mockGetFieldDetails.mockReset()
  mockGetFieldDetails.mockRejectedValue(new Error('no field analysis')) // the page's own fields are the fallback unless a test serves details
  localStorage.clear() // remembered table state must not leak between tests
  session.isAdmin = false
  session.grants = undefined
  clearNuxtState('mongocamp-permissions') // answers of one test must not answer the next
  clearNuxtState('mongocamp-declarations')
  clearNuxtState('mongocamp-limits')
  clearNuxtState('mongocamp-reference-labels')
  mockCapabilities.mockResolvedValue({ serverVersion: '2.6.0', limits: { importMaxBytes: 1073741824, bodyMaxBytes: 67108864, pagingMaxRows: 0, exportMaxDocuments: 0, gridfsUploadMaxBytes: 0, grantDeniedStatus: 403 } })
  mockGetDeclarationRaw.mockReset()
  mockGetDeclarationRaw.mockImplementation(notDeclared)
  mockListDocumentsRaw.mockResolvedValue(mockRawResponse([], '0'))
  mockUpdatePartial.mockResolvedValue({ wasAcknowledged: true, matchedCount: 1, modifiedCount: 1 })
})

describe('MongocampCollectionData', () => {
  it('hideRefresh removes the reload button; the toolbar slot and refresh() are there for the page', async () => {
    const exposed: { current: { refresh?: () => unknown } | null } = { current: null }
    const mountWith = (hideRefresh: boolean) => mountSuspended(defineComponent({
      setup: () => () => h(UApp, () => h(
        MongocampCollectionData,
        { collectionName: 'customers', hideRefresh, ref: (el: unknown) => { exposed.current = el as typeof exposed.current } },
        { toolbar: () => h('button', { 'data-test': 'page-button' }, 'Mine') },
      )),
    }), { route: '/' })

    const shown = await mountWith(false)
    await new Promise(resolve => setTimeout(resolve, 50))
    const reloadButtons = shown.findAll('button').filter(button => button.find('[class*="refresh-cw"]').exists()).length
    expect(reloadButtons).toBeGreaterThan(0)

    const hidden = await mountWith(true)
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(hidden.findAll('button').filter(button => button.find('[class*="refresh-cw"]').exists())).toHaveLength(reloadButtons - 1)
    expect(hidden.find('[data-test="page-button"]').exists()).toBe(true)
    expect(typeof exposed.current?.refresh).toBe('function')
  })

  describe('export all matching', () => {
    it('hands the list\'s filter, sort, fields and match count to the export dialog', async () => {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse([{ _id: 'a'.repeat(24), name: 'Alice', age: 30 }], '45'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      component.findComponent(MongocampQueryBar).vm.$emit('apply', { filterGroup: { match: 'all', conditions: [] }, lucene: 'name:"Alice"', sort: ['-age'], projection: ['name'] })
      await wait()

      const dialog = component.findComponent(MongocampExportAll)
      expect(dialog.exists()).toBe(true)
      expect(dialog.props()).toMatchObject({ collection: 'customers', filter: 'name:"Alice"', sort: ['-age'], projection: ['name'], total: 45, open: false })
    })
  })

  describe('chart this filter', () => {
    const rows = [
      { _id: { $oid: 'doc-1' }, name: 'Alice', age: 30 },
      { _id: { $oid: 'doc-2' }, name: 'Bob', age: 25 },
    ]
    async function mountRows(collectionName = 'customers') {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse(rows, '2'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName } })
      await wait()
      return component
    }
    const chartButton = (c: Awaited<ReturnType<typeof mountRows>>) => c.find('[aria-label="Chart a field"]')

    it('opens a dialog with the fields that can be charted and charts the field over the applied filter', async () => {
      const component = await mountRows()
      await component.find('input[placeholder="Filter rows..."]').setValue('ali')
      await wait(450)
      await chartButton(component).trigger('click')
      await wait()

      const dialog = modal().find('[data-test="chart-dialog"]')
      expect(dialog.exists()).toBe(true)
      expect(dialog.text()).toContain('documents that match the current filter')
      const charts = component.findComponent(MongocampCollectionCharts)
      expect(charts.exists()).toBe(true)
      expect(charts.props()).toMatchObject({ collectionName: 'customers', field: 'age' })
      expect(charts.props('filter')).toContain('ali')
    })

    it('charts the whole collection when nothing is filtered', async () => {
      const component = await mountRows()
      await chartButton(component).trigger('click')
      await wait()

      expect(modal().find('[data-test="chart-dialog"]').text()).toContain('All 2 documents of the collection')
      expect(component.findComponent(MongocampCollectionCharts).props('filter')).toBeUndefined()
    })

    it('offers only fields that have something to count — no _id, no objects or arrays', async () => {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse([{ _id: { $oid: 'doc-1' }, name: 'Alice', tags: ['a'], address: { city: 'X' } }], '1'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      await chartButton(component).trigger('click')
      await wait()

      const select = component.findAllComponents(USelect).find(s => s.html().includes('aria-label="Field"'))!
      expect((select.vm.$props as unknown as { items: { value: string }[] }).items.map(i => i.value)).toEqual(['name'])
    })

    it('links to the aggregation page with the applied filter when an aggregatePath is given, and has no link without one', async () => {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse(rows, '2'))
      const without = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      expect(without.find('[data-test="aggregate-link"]').exists()).toBe(false)

      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers', aggregatePath: '/admin/collections' } })
      await wait()
      await component.find('input[placeholder="Filter rows..."]').setValue('ali')
      await wait(450)
      const href = component.find('[data-test="aggregate-link"]').attributes('href') ?? ''
      expect(href).toContain('/admin/collections/customers/aggregate')
      expect(decodeURIComponent(href)).toContain('filter=')
      expect(decodeURIComponent(href)).toContain('ali')
    })

    it('has no chart button for a GridFS collection', async () => {
      const component = await mountRows('photos.files')
      expect(chartButton(component).exists()).toBe(false)
    })

    it('charts a filter of any length — the server takes it in the aggregate body (2.2)', async () => {
      const component = await mountRows()
      await component.find('input[placeholder="Filter rows..."]').setValue('x'.repeat(6200))
      await wait(450)
      await chartButton(component).trigger('click')
      await wait()

      const charts = component.findComponent(MongocampCollectionCharts)
      expect(charts.exists()).toBe(true)
      expect(charts.props('filter')).toContain('x'.repeat(6200))
    })
  })

  describe('compare two documents', () => {
    const rows = [1, 2, 3].map(n => ({ _id: n.toString(16).padStart(24, '0'), name: `n${n}`, age: n }))
    async function mountWithRows() {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse(rows, '3'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      return component
    }
    const compareButton = (c: Awaited<ReturnType<typeof mountWithRows>>) => c.find('[data-testid="compare-selected"]')

    it('offers Compare selected for exactly two ticked rows and shows their differences', async () => {
      const component = await mountWithRows()
      const boxes = component.findAll('[aria-label="Select row"]')
      await boxes[0]!.trigger('click')
      expect(compareButton(component).exists()).toBe(false)
      await boxes[1]!.trigger('click')
      expect(compareButton(component).exists()).toBe(true)

      await compareButton(component).trigger('click')
      await wait()
      const compare = document.body.querySelector('[data-testid="document-compare"]')
      expect(compare?.querySelector('[data-path="name"]')?.getAttribute('data-status')).toBe('changed')
    })

    it('labels the two documents with their ids when the rows carry { $oid }', async () => {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse(rows.map(r => ({ ...r, _id: { $oid: r._id } })), '3'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      const boxes = component.findAll('[aria-label="Select row"]')
      await boxes[0]!.trigger('click')
      await boxes[1]!.trigger('click')
      await compareButton(component).trigger('click')
      await wait()
      const compareText = document.body.querySelector('[data-testid="document-compare"]')?.textContent ?? ''
      expect(compareText).toContain(rows[0]!._id)
      expect(compareText).not.toContain('[object Object]')
    })

    describe('with the typed documents', () => {
      const compareData = async (serve: () => void) => {
        mockGetDocumentRaw.mockReset()
        serve()
        const component = await mountWithRows()
        const boxes = component.findAll('[aria-label="Select row"]')
        await boxes[0]!.trigger('click')
        await boxes[1]!.trigger('click')
        await compareButton(component).trigger('click')
        await wait(120)
        return component
      }
      const rowOf = (path: string) => document.body.querySelector(`[data-testid="document-compare"] [data-path="${path}"]`)

      it('reads both documents canonically and shows a change of type when the text of the value is the same', async () => {
        await compareData(() => {
          mockGetDocumentRaw.mockImplementation(async ({ documentId }: { documentId: string }) => ({
            raw: new Response(JSON.stringify({ _id: { $oid: documentId }, name: 'same', age: documentId.endsWith('1') ? { $numberInt: '5' } : { $numberLong: '5' } })),
            value: () => Promise.resolve({}),
          }))
        })

        expect(mockGetDocumentRaw).toHaveBeenCalledTimes(2)
        expect(mockGetDocumentRaw.mock.calls.every(c => c[0].extendedJson === 'canonical')).toBe(true)
        expect(rowOf('name')?.getAttribute('data-status')).toBe('same')
        expect(rowOf('age')?.getAttribute('data-status')).toBe('changed')
        expect(rowOf('age')?.textContent).toContain('int')
        expect(rowOf('age')?.textContent).toContain('long')
        expect(document.body.querySelector('[data-test="compare-untyped"]')).toBeNull()
      })

      it('compares the table rows and says the types were not compared when a read fails', async () => {
        await compareData(() => mockGetDocumentRaw.mockRejectedValue(new Error('down')))

        expect(document.body.querySelector('[data-test="compare-untyped"]')?.textContent).toContain('could not be read with their types')
        expect(rowOf('name')?.getAttribute('data-status')).toBe('changed')
      })
    })

    it('hides it again with three rows ticked', async () => {
      const component = await mountWithRows()
      for (const box of component.findAll('[aria-label="Select row"]')) await box.trigger('click')
      expect(compareButton(component).exists()).toBe(false)
    })
  })

  describe('select all matching', () => {
    const hex = (n: number) => n.toString(16).padStart(24, '0')
    const pageRows = [1, 2, 3].map(n => ({ _id: hex(n), name: `n${n}` }))

    // the table shows 3 rows of `total` matches; the count endpoint answers `counted`
    function serve(total: number, counted = total) {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse(pageRows, String(total)))
      mockCountDocuments.mockResolvedValue({ count: counted })
    }

    async function mountAndSelectPage() {
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      await component.find('[aria-label="Select all rows on this page"]').trigger('click')
      return component
    }
    const button = (c: Awaited<ReturnType<typeof mountAndSelectPage>>, label: string) => c.findAll('button').find(b => b.text() === label)

    it('offers it only when the whole page is selected and more documents match', async () => {
      serve(45)
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      await component.findAll('[aria-label="Select row"]')[0]!.trigger('click')
      expect(component.find('[data-test="select-all-banner"]').exists()).toBe(false)

      await component.find('[aria-label="Select all rows on this page"]').trigger('click')
      expect(component.find('[data-test="select-all-banner"]').text()).toContain('All 3 documents on this page are selected.')
      expect(component.text()).toContain('Select all 45 matching documents')
    })

    it('does not offer it when the page already holds everything', async () => {
      serve(3)
      const component = await mountAndSelectPage()
      expect(component.text()).toContain('3 selected')
      expect(component.find('[data-test="select-all-banner"]').exists()).toBe(false)
    })

    it('counts with the filter the table is showing — one request, no ids read', async () => {
      serve(45)
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      await component.find('input[placeholder="Filter rows..."]').setValue('ali')
      await wait(450)
      await component.find('[aria-label="Select all rows on this page"]').trigger('click')
      mockListDocumentsRaw.mockClear()
      await button(component as never, 'Select all 45 matching documents')!.trigger('click')
      await wait()

      expect(mockCountDocuments).toHaveBeenCalledTimes(1)
      expect(mockCountDocuments.mock.calls[0]![0]).toMatchObject({ collectionName: 'customers' })
      expect(mockCountDocuments.mock.calls[0]![0].countRequest.filter).toContain('ali')
      expect(mockListDocumentsRaw).not.toHaveBeenCalled()
      expect(component.text()).toContain('All 45 matching documents are selected.')
      expect(component.find('[data-test="select-all-banner"]').exists()).toBe(false)
    })

    it('has no cap: more than 10 000 matches are selected like any other count', async () => {
      serve(250_000)
      const component = await mountAndSelectPage()
      await button(component, 'Select all 250000 matching documents')!.trigger('click')
      await wait()
      expect(component.text()).toContain('All 250000 matching documents are selected.')
    })

    it('says so when the count differs from what the list reported', async () => {
      serve(45, 40)
      const component = await mountAndSelectPage()
      await button(component, 'Select all 45 matching documents')!.trigger('click')
      await wait()
      expect(component.text()).toContain('All 40 matching documents are selected.')
      expect(component.find('[data-test="bulk-note"]').text()).toContain('40 documents match now; the list showed 45')
    })

    it('shows the server message when counting fails and selects nothing', async () => {
      serve(45)
      mockCountDocuments.mockRejectedValue(new Error('down'))
      const component = await mountAndSelectPage()
      await button(component, 'Select all 45 matching documents')!.trigger('click')
      await wait()
      expect(component.text()).not.toContain('matching documents are selected')
      expect(component.find('[data-test="bulk-note"]').exists()).toBe(true)
    })

    it('does not keep the selection when the list is reloaded', async () => {
      serve(45)
      const component = await mountAndSelectPage()
      await button(component, 'Select all 45 matching documents')!.trigger('click')
      await wait()
      await component.find('[aria-label="Reload"]').trigger('click')
      await wait()
      expect(component.text()).not.toContain('matching documents are selected')
    })

    describe('deleting', () => {
      async function selectAll(total: number) {
        serve(total)
        const component = await mountAndSelectPage()
        await button(component, `Select all ${total} matching documents`)!.trigger('click')
        await wait()
        await button(component, 'Delete selected')!.trigger('click')
        await wait()
        return component
      }
      const confirm = (total: number) => modal().findAll('button').find(b => b.text() === `Delete ${total}`)!

      it('needs the collection name typed, then deletes everything with ONE request by the filter', async () => {
        mockDeleteMany.mockResolvedValue({ deletedCount: 250 })
        const component = await selectAll(250)
        expect(modal().text()).toContain('type the collection name customers')
        expect(confirm(250).attributes('disabled')).toBeDefined()
        await confirm(250).trigger('click')
        expect(mockDeleteMany).not.toHaveBeenCalled()

        await modal().find('input[aria-label="Collection name"]').setValue('wrong')
        expect(confirm(250).attributes('disabled')).toBeDefined()
        await modal().find('input[aria-label="Collection name"]').setValue('customers')
        await wait()
        expect(confirm(250).attributes('disabled')).toBeUndefined()
        await confirm(250).trigger('click')
        await wait(150)

        expect(mockDeleteMany).toHaveBeenCalledTimes(1)
        expect(mockDeleteMany.mock.calls[0]![0]).toMatchObject({ collectionName: 'customers', requestBody: {}, matchAll: true })
        expect(mockDelete).not.toHaveBeenCalled()
        expect(component.text()).not.toContain('matching documents are selected')
      })

      it('sends the Lucene filter instead of ids when the table is filtered', async () => {
        mockDeleteMany.mockResolvedValue({ deletedCount: 45 })
        serve(45)
        const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
        await wait()
        await component.find('input[placeholder="Filter rows..."]').setValue('ali')
        await wait(450)
        await component.find('[aria-label="Select all rows on this page"]').trigger('click')
        await button(component as never, 'Select all 45 matching documents')!.trigger('click')
        await wait()
        await button(component as never, 'Delete selected')!.trigger('click')
        await wait()
        await modal().find('input[aria-label="Collection name"]').setValue('customers')
        await wait()
        await confirm(45).trigger('click')
        await wait(150)

        const request = mockDeleteMany.mock.calls[0]![0]
        expect(request.filter).toBeUndefined()
        expect(request.matchAll).toBeUndefined()
        expect(request.requestBody.$lucene).toContain('ali')
      })

      it('does not ask for the name when only the rows on screen are selected', async () => {
        serve(45)
        mockDeleteMany.mockResolvedValue({ deletedCount: 3 })
        const component = await mountAndSelectPage()
        await button(component, 'Delete selected')!.trigger('click')
        await wait()
        expect(modal().find('input[aria-label="Collection name"]').exists()).toBe(false)
        expect(modal().findAll('button').find(b => b.text() === 'Delete 3')!.attributes('disabled')).toBeUndefined()
      })

      it('keeps the dialog open with the server message when the request fails', async () => {
        const component = await selectAll(150)
        mockDeleteMany.mockRejectedValue(new Error('forbidden'))
        await modal().find('input[aria-label="Collection name"]').setValue('customers')
        await wait()
        await confirm(150).trigger('click')
        await wait(150)
        expect(modal().text()).toContain('forbidden')
        expect(component.text()).toContain('All 150 matching documents are selected.')
      })
    })

    describe('editing', () => {
      it('updates everything with ONE request by the filter', async () => {
        serve(250)
        mockUpdateMany.mockResolvedValue({ matchedCount: 250, modifiedCount: 250 })
        const component = await mountAndSelectPage()
        await button(component, 'Select all 250 matching documents')!.trigger('click')
        await wait()
        await button(component, 'Edit selected')!.trigger('click')
        await wait()
        await modal().find('input[aria-label="Value"]').setValue('X')
        await wait()
        await modal().findAll('button').find(b => b.text() === 'Update 250')!.trigger('click')
        await wait(150)
        expect(mockUpdateMany).toHaveBeenCalledTimes(1)
        expect(mockUpdateMany.mock.calls[0]![0]).toMatchObject({ collectionName: 'customers', matchAll: true, updateRequest: { filter: {} } })
        expect(mockUpdateMany.mock.calls[0]![0].updateRequest.document).toEqual(expect.any(Object))
      })
    })
  })

  describe('query bar: sort and fields to load', () => {
    const rows = [
      { _id: { $oid: 'a'.repeat(24) }, name: 'Alice', age: 30, city: 'X' },
      { _id: { $oid: 'b'.repeat(24) }, name: 'Bob', age: 25, city: 'Y' },
    ]
    const stateWith = (patch: Record<string, unknown>) => ({ filterGroup: { match: 'all', conditions: [] }, lucene: '', sort: [], projection: [], ...patch })

    async function mountRows() {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse(rows, '2'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      return component
    }
    const apply = async (component: Awaited<ReturnType<typeof mountRows>>, patch: Record<string, unknown>) => {
      component.findComponent(MongocampQueryBar).vm.$emit('apply', stateWith(patch))
      await wait()
    }

    it('matches wildcard filters case-insensitively unless Match case is on, and never flags an exact filter', async () => {
      const component = await mountRows()
      mockListDocumentsRaw.mockClear()
      await apply(component, { lucene: 'name:ali*' })
      expect(mockListDocumentsRaw.mock.lastCall![0]).toMatchObject({ filter: 'name:ali*', filterCaseInsensitive: true })

      await apply(component, { lucene: 'name:ali*', matchCase: true })
      expect(mockListDocumentsRaw.mock.lastCall![0].filterCaseInsensitive).toBeUndefined()

      await apply(component, { lucene: 'name:"Alice"' })
      expect(mockListDocumentsRaw.mock.lastCall![0].filterCaseInsensitive).toBeUndefined()
    })

    it('sends the sort the bar applied and goes back to page 1', async () => {
      const component = await mountRows()
      mockListDocumentsRaw.mockClear()
      await apply(component, { sort: ['-age'] })
      expect(mockListDocumentsRaw).toHaveBeenCalledTimes(1)
      expect(mockListDocumentsRaw.mock.calls[0]![0]).toMatchObject({ sort: ['-age', '_id'], after: '' })
    })

    it('loads only the chosen fields and hides the others, but never sends an empty projection', async () => {
      const component = await mountRows()
      expect(mockListDocumentsRaw.mock.calls[0]![0].projection).toBeUndefined()
      mockListDocumentsRaw.mockClear()
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse(rows.map(r => ({ _id: r._id, name: r.name })), '2'))
      await apply(component, { projection: ['name'] })
      expect(mockListDocumentsRaw.mock.calls[0]![0].projection).toEqual(['name'])
      const headers = component.findAll('th').map(th => th.text())
      expect(headers).toContain('name')
      expect(headers).toContain('_id')
      expect(headers).not.toContain('age')
      expect(headers).not.toContain('city')

      mockListDocumentsRaw.mockClear()
      await apply(component, { projection: [] })
      expect(mockListDocumentsRaw.mock.calls[0]![0].projection).toBeUndefined()
      expect(component.findAll('th').map(th => th.text())).toContain('age')
    })

    it('ignores fields of a restored query that the collection does not have', async () => {
      const component = await mountRows()
      mockListDocumentsRaw.mockClear()
      await apply(component, { projection: ['name', 'ghost'] })
      expect(mockListDocumentsRaw.mock.calls[0]![0].projection).toEqual(['name'])
      mockListDocumentsRaw.mockClear()
      await apply(component, { projection: ['ghost'] })
      expect(mockListDocumentsRaw.mock.calls[0]![0].projection).toBeUndefined()
    })

    it('does not remember projected-out columns as hidden', async () => {
      const component = await mountRows()
      await apply(component, { projection: ['name'] })
      expect(localStorage.getItem('nuxt-ui-mongocamp:collectionData:customers') ?? '').not.toContain('city')
    })

    it('edits a projected row from the full document, not from the partial one', async () => {
      const component = await mountRows()
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse([{ _id: rows[0]!._id, name: 'Alice' }], '1'))
      await apply(component, { projection: ['name'] })
      mockGetDocumentRaw.mockResolvedValue({ raw: new Response(JSON.stringify({ _id: 'a'.repeat(24), name: 'Alice', age: 30, city: 'X' })), value: () => Promise.resolve({}) })

      await component.find('[aria-label="Edit document"]').trigger('click')
      await wait()

      expect(mockGetDocumentRaw).toHaveBeenCalledWith({ collectionName: 'customers', documentId: 'a'.repeat(24), extendedJson: 'canonical' })
      expect((findInputByLabel(modal(), 'Age').element as HTMLInputElement).value).toBe('30')
      expect((findInputByLabel(modal(), 'City').element as HTMLInputElement).value).toBe('X')
    })

    it('does not open the edit form when the full document cannot be loaded', async () => {
      const component = await mountRows()
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse([{ _id: rows[0]!._id, name: 'Alice' }], '1'))
      await apply(component, { projection: ['name'] })
      mockGetDocumentRaw.mockRejectedValue(new Error('boom'))
      await component.find('[aria-label="Edit document"]').trigger('click')
      await wait()
      expect(modal().find('button[type="submit"]').exists()).toBe(false)
    })

    it('edits an ordinary row from the typed (canonical) read of the document too, never from the plain table row', async () => {
      serveTyped({ _id: { $oid: 'a'.repeat(24) }, name: 'Alice', age: { $numberInt: '30' }, city: 'X' })
      const component = await mountRows()
      await component.find('[aria-label="Edit document"]').trigger('click')
      await wait()
      expect(mockGetDocumentRaw).toHaveBeenCalledWith({ collectionName: 'customers', documentId: 'a'.repeat(24), extendedJson: 'canonical' })
      expect((findInputByLabel(modal(), 'Age').element as HTMLInputElement).value).toBe('30')
    })

    describe('unsaved changes', () => {
      async function openEdit() {
        serveTyped({ _id: { $oid: 'a'.repeat(24) }, name: 'Alice', age: { $numberInt: '30' }, city: 'X' })
        const component = await mountRows()
        await component.find('[aria-label="Edit document"]').trigger('click')
        await wait(150)
        return component
      }
      const typeCity = async (value: string) => {
        await findInputByLabel(modal(), 'City').setValue(value)
        await wait(100)
      }
      // stale teleported dialogs of earlier tests can still be in the body: use the one that holds the form
      const editDialog = () => modal().findAll('[role="dialog"]').find(d => d.find('form').exists())!
      const close = async () => {
        await editDialog().find('button[aria-label="Close"]').trigger('click')
        await wait(500)
      }
      const question = () => modal().find('[data-test="edit-discard-confirm"]')

      it('closes an untouched dialog without a question', async () => {
        await openEdit()
        await close()
        expect(question().exists()).toBe(false)
        expect(modal().findAll('[role="dialog"]').some(d => d.find('form').exists())).toBe(false)
      })

      it('asks before closing a changed dialog; Keep editing returns to the form with the typed value', async () => {
        await openEdit()
        await typeCity('Y')
        await close()
        expect(question().exists()).toBe(true)
        expect(modal().findAll('[role="dialog"]').some(d => d.find('form').exists())).toBe(true)

        await modal().find('[data-test="edit-discard-keep"]').trigger('click')
        await wait(50)
        expect(question().exists()).toBe(false)
        expect((findInputByLabel(modal(), 'City').element as HTMLInputElement).value).toBe('Y')
      })

      it('Discard closes the dialog without saving', async () => {
        await openEdit()
        await typeCity('Y')
        await close()
        await modal().find('[data-test="edit-discard"]').trigger('click')
        await wait(500)
        expect(modal().findAll('[role="dialog"]').some(d => d.find('form').exists())).toBe(false)
        expect(mockUpdatePartial).not.toHaveBeenCalled()
      })

      it('a value changed back is no change', async () => {
        await openEdit()
        await typeCity('Y')
        await typeCity('X')
        await close()
        expect(question().exists()).toBe(false)
        expect(modal().findAll('[role="dialog"]').some(d => d.find('form').exists())).toBe(false)
      })
    })
  })

  describe('document view', () => {
    const rows = [
      { _id: { $oid: 'a'.repeat(24) }, name: 'Alice', big: { $numberLong: '9007199254740993' }, nested: { city: 'X' } },
      { _id: { $oid: 'b'.repeat(24) }, name: 'Bob', big: 1, nested: { city: 'Y' } },
    ]

    async function mountRows() {
      mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse(rows, '2'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      return component
    }

    it('offers View on a row, also without a write grant, and opens the typed document in a drawer', async () => {
      session.grants = [{ name: 'customers', read: true, write: false, administrate: false }]
      const component = await mountRows()
      expect(component.findAll('[aria-label="Edit document"]')).toHaveLength(0)

      await component.findAll('[aria-label="View document"]')[0]!.trigger('click')
      await wait()
      const drawer = modal().text()
      expect(drawer).toContain('objectId')
      expect(drawer).toContain('9007199254740993')
    })

    it('replaces the row by the typed read of the document: int, long, double, decimal, date and text that looks like a date', async () => {
      serveTyped({
        _id: { $oid: 'a'.repeat(24) },
        i: { $numberInt: '5' },
        db: { $numberDouble: '1.5' },
        dc: { $numberDecimal: '2.50' },
        when: { $date: { $numberLong: '1772496000000' } },
        label: { $string: '2026-01-01T00:00:00.000Z' },
        name: 'Alice',
      })
      const component = await mountRows()
      await component.findAll('[aria-label="View document"]')[0]!.trigger('click')
      await wait()

      expect(mockGetDocumentRaw).toHaveBeenCalledWith({ collectionName: 'customers', documentId: 'a'.repeat(24), extendedJson: 'canonical' })
      const drawer = modal().text()
      for (const type of ['objectId', 'int', 'double', 'decimal', 'date']) expect(drawer).toContain(type)
      expect(drawer).toContain('2026-03-03T00:00:00.000Z') // the canonical date, written as the instant it is
      expect(drawer).toContain('2026-01-01T00:00:00.000Z') // the text that looks like a date, still text
    })

    it('keeps the row from the table when the typed read fails', async () => {
      mockGetDocumentRaw.mockRejectedValue(new Error('down'))
      const component = await mountRows()
      await component.findAll('[aria-label="View document"]')[0]!.trigger('click')
      await wait()
      expect(modal().text()).toContain('9007199254740993')
    })

    it('shows the page as JSON with exact longs and back as a table', async () => {
      const component = await mountRows()
      await component.findAll('button').find(b => b.text() === 'JSON')!.trigger('click')
      const json = component.find('[data-test="page-json"]').text()
      expect(json).toContain('"big": 9007199254740993')
      expect(json).toContain('"name": "Bob"')
      expect(component.find('table').exists()).toBe(false)

      await component.findAll('button').find(b => b.text() === 'Table')!.trigger('click')
      expect(component.find('table').exists()).toBe(true)
      expect(component.find('[data-test="page-json"]').exists()).toBe(false)
    })
  })

  describe('sticky actions column', () => {
    async function mountData(props: Record<string, unknown> = {}) {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse([{ _id: { $oid: 'doc-1' }, name: 'Alice' }], '1'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), {
        route: '/',
        props: { collectionName: 'customers', ...props },
      })
      await wait()
      return component
    }

    it('pins the actions column to the right edge by default', async () => {
      const component = await mountData()
      const headers = component.findAll('th')
      expect(headers[headers.length - 1]!.classes()).toEqual(expect.arrayContaining(['sticky', 'right-0']))
      const cells = component.find('tbody tr').findAll('td')
      expect(cells[cells.length - 1]!.classes()).toEqual(expect.arrayContaining(['sticky', 'right-0']))
    })

    it('lets it scroll with the table when stickyActions is false', async () => {
      const component = await mountData({ stickyActions: false })
      const headers = component.findAll('th')
      expect(headers[headers.length - 1]!.classes()).not.toContain('sticky')
      const cells = component.find('tbody tr').findAll('td')
      expect(cells[cells.length - 1]!.classes()).not.toContain('sticky')
    })
  })

  describe('sticky id column', () => {
    async function firstDataHeader(props: Record<string, unknown> = {}) {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse([{ _id: { $oid: 'doc-1' }, name: 'Alice' }], '1'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), {
        route: '/',
        props: { collectionName: 'customers', ...props },
      })
      await wait()
      return component.findAll('th').find(th => th.text() === '_id')!
    }

    it('scrolls with the table by default', async () => {
      expect((await firstDataHeader()).classes()).not.toContain('sticky')
    })

    it('is pinned to the left edge with stickyId', async () => {
      expect((await firstDataHeader({ stickyId: true })).classes()).toEqual(expect.arrayContaining(['sticky', 'left-0']))
    })
  })

  describe('remembered table state', () => {
    async function mountData(props: Record<string, unknown> = {}) {
      const component = await mountSuspended(withUApp(MongocampCollectionData), {
        route: '/',
        props: { collectionName: 'customers', ...props },
      })
      await wait()
      return component
    }

    it('keeps the page size across a remount', async () => {
      const first = await mountData()
      first.findComponent(USelect).vm.$emit('update:modelValue', 50)
      await wait()
      first.unmount()

      mockListDocumentsRaw.mockClear()
      await mountData()
      expect(mockListDocumentsRaw.mock.calls[0]![0].rowsPerPage).toBe(50)
    })

    it('keeps it per collection', async () => {
      const first = await mountData()
      first.findComponent(USelect).vm.$emit('update:modelValue', 50)
      await wait()
      first.unmount()

      mockListDocumentsRaw.mockClear()
      await mountData({ collectionName: 'orders' })
      expect(mockListDocumentsRaw.mock.calls[0]![0].rowsPerPage).toBe(20)
    })

    it('does not remember anything with persistState off', async () => {
      const first = await mountData({ persistState: false })
      first.findComponent(USelect).vm.$emit('update:modelValue', 50)
      await wait()
      first.unmount()

      expect(localStorage.length).toBe(0)
      mockListDocumentsRaw.mockClear()
      await mountData({ persistState: false })
      expect(mockListDocumentsRaw.mock.calls[0]![0].rowsPerPage).toBe(20)
    })

    it('separates two tables over one collection by stateKey', async () => {
      const first = await mountData({ stateKey: 'a' })
      first.findComponent(USelect).vm.$emit('update:modelValue', 100)
      await wait()
      first.unmount()

      mockListDocumentsRaw.mockClear()
      await mountData({ stateKey: 'b' })
      expect(mockListDocumentsRaw.mock.calls[0]![0].rowsPerPage).toBe(20)
    })

    it('restores a remembered sort and ignores a malformed entry', async () => {
      localStorage.setItem('nuxt-ui-mongocamp:collectionData:customers', JSON.stringify({ v: 1, data: { pageSize: 50, sort: [{ id: 'name', desc: true }, 7, { id: '' }] } }))
      await mountData()
      expect(mockListDocumentsRaw.mock.calls[0]![0]).toMatchObject({ rowsPerPage: 50, sort: ['-name', '_id'] })
    })

    it('restores hidden columns', async () => {
      localStorage.setItem('nuxt-ui-mongocamp:collectionData:customers', JSON.stringify({ v: 1, data: { hidden: ['age'] } }))
      mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse([{ _id: 'doc-1', name: 'Alice', age: 30 }], '1'))
      const component = await mountData()
      const headers = component.findAll('th').map(th => th.text())
      expect(headers).toContain('name')
      expect(headers).not.toContain('age')
    })

    it('falls back to the defaults for an unusable page size or corrupt JSON', async () => {
      localStorage.setItem('nuxt-ui-mongocamp:collectionData:customers', JSON.stringify({ v: 1, data: { pageSize: 7, sort: 'x', hidden: 3 } }))
      await mountData()
      expect(mockListDocumentsRaw.mock.calls[0]![0]).toMatchObject({ rowsPerPage: 20, sort: ['_id'] })

      localStorage.setItem('nuxt-ui-mongocamp:collectionData:customers', '{not json')
      mockListDocumentsRaw.mockClear()
      await mountData()
      expect(mockListDocumentsRaw.mock.calls[0]![0].rowsPerPage).toBe(20)
    })

    it('offers the host\'s page sizes and opens with its default size', async () => {
      const component = await mountData({ pageSizes: [25, 250, 0, 25, 1000], defaultPageSize: 250 })
      expect((component.findComponent(USelect).props() as { items?: unknown }).items).toEqual([25, 250, 1000])
      expect(mockListDocumentsRaw.mock.calls[0]![0].rowsPerPage).toBe(250)
    })

    it('keeps a remembered size only while the host still offers it', async () => {
      localStorage.setItem('nuxt-ui-mongocamp:collectionData:customers', JSON.stringify({ v: 1, data: { pageSize: 50 } }))
      await mountData({ pageSizes: [25, 100], defaultPageSize: 100 })
      expect(mockListDocumentsRaw.mock.calls[0]![0].rowsPerPage).toBe(100)

      mockListDocumentsRaw.mockClear()
      await mountData({ pageSizes: [25, 50, 100], defaultPageSize: 100 })
      expect(mockListDocumentsRaw.mock.calls[0]![0].rowsPerPage).toBe(50)
    })
  })

  it('fetches the first page on mount and derives columns from the first row\'s keys', async () => {
    mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse([
      { _id: 'doc-1', name: 'Alice', age: 30, metaData: { created: '2024-01-01T00:00:00.000Z' } },
      { _id: 'doc-2', name: 'Bob', age: 25, metaData: { created: '2024-01-02T00:00:00.000Z' } },
    ], '2'))

    const component = await mountSuspended(withUApp(MongocampCollectionData), {
      route: '/',
      props: { collectionName: 'customers' },
    })
    await wait()

    expect(mockListDocumentsRaw).toHaveBeenCalledWith({
      collectionName: 'customers',
      rowsPerPage: 20,
      // page 1 by cursor (server 2.0): `after` empty, no page number
      after: '',
      page: undefined,
      sort: ['_id'],
      filter: undefined,
      projection: undefined,
      // the server's default, asked for by name
      extendedJson: 'relaxed',
    })
    expect(component.text()).toContain('Alice')
    expect(component.text()).toContain('Bob')
    expect(component.text()).toContain('2 documents')

    // column order: _id first, alphabetical, metaData last (brain/patterns/schema-driven-table.md)
    const headers = component.findAll('th').map(th => th.text())
    expect(headers.indexOf('_id')).toBeLessThan(headers.indexOf('age'))
    expect(headers.indexOf('age')).toBeLessThan(headers.indexOf('name'))
    expect(headers.indexOf('name')).toBeLessThan(headers.indexOf('metaData'))
  })

  it('offers document import for an ordinary collection', async () => {
    const component = await mountSuspended(withUApp(MongocampCollectionData), {
      route: '/',
      props: { collectionName: 'customers' },
    })
    await wait()

    expect(component.find('[aria-label="Import documents"]').exists()).toBe(true)
  })

  it('formats ISO date strings in the first row as localized dates, not raw ISO text', async () => {
    mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse([
      { _id: 'doc-1', name: 'Alice', dateCreated: '2016-11-28T15:19:07.021Z' },
    ], '1'))

    const component = await mountSuspended(withUApp(MongocampCollectionData), {
      route: '/',
      props: { collectionName: 'customers' },
    })
    await wait()

    expect(component.text()).not.toContain('2016-11-28T15:19:07.021Z')
    expect(component.text()).toContain(new Date('2016-11-28T15:19:07.021Z').toLocaleString())
  })

  it('shows a relaxed row: $date as a date, $string as its text, binary and regex readably', async () => {
    mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse([{
      _id: { $oid: '64b000000000000000000001' },
      at: { $date: '2016-11-28T15:19:07.021Z' },
      note: { $string: '2024-06-15T12:00:00Z' },
      blob: { $binary: { base64: 'AAECAwQFBgcICQoL', subType: '00' } },
      re: { $regularExpression: { pattern: 'a.c', options: 'i' } },
    }], '1'))

    const component = await mountSuspended(withUApp(MongocampCollectionData), {
      route: '/',
      props: { collectionName: 'customers' },
    })
    await wait()

    const text = component.text()
    expect(text).toContain('64b000000000000000000001')
    expect(text).toContain(new Date('2016-11-28T15:19:07.021Z').toLocaleString())
    // text the server keeps as text is never turned into a localised date
    expect(text).toContain('2024-06-15T12:00:00Z')
    expect(text).not.toContain(new Date('2024-06-15T12:00:00Z').toLocaleString())
    expect(text).toContain('Binary(00, 12 bytes)')
    expect(text).toContain('/a.c/i')
  })

  it('re-fetches page 1 with the chosen rowsPerPage when the page size changes', async () => {
    mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse([{ _id: 'doc-1', name: 'Alice' }], '1'))
    const component = await mountSuspended(withUApp(MongocampCollectionData), {
      route: '/',
      props: { collectionName: 'customers' },
    })
    await wait()

    // Reka UI's select commits via pointer events that happy-dom doesn't reproduce faithfully, so
    // drive the component's own v-model contract instead; the real interaction is checked in a browser.
    const select = component.findComponent(USelect)
    expect(select.exists()).toBe(true)
    select.vm.$emit('update:modelValue', 50)
    await wait()

    const lastCallArgs = mockListDocumentsRaw.mock.calls.at(-1)![0]
    expect(lastCallArgs.rowsPerPage).toBe(50)
    expect(lastCallArgs.after).toBe('') // page 1, by cursor
  })

  it('debounces the filter input and re-fetches page 1 with a Lucene filter over string columns', async () => {
    mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse([{ _id: 'doc-1', name: 'Alice' }], '1'))
    const component = await mountSuspended(withUApp(MongocampCollectionData), {
      route: '/',
      props: { collectionName: 'customers' },
    })
    await wait()
    mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse([{ _id: 'doc-1', name: 'Alice' }], '1'))

    await component.find('input[placeholder="Filter rows..."]').setValue('ali')
    await wait(400) // filter is debounced 300ms

    expect(mockListDocumentsRaw).toHaveBeenCalledTimes(2)
    const secondCallArgs = mockListDocumentsRaw.mock.calls[1]![0]
    expect(secondCallArgs.after).toBe('') // page 1, by cursor
    expect(secondCallArgs.filter).toContain('ali')
  })

  it('re-fetches with a sort parameter when a sortable column header is clicked', async () => {
    mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse([{ _id: 'doc-1', name: 'Alice' }], '1'))
    const component = await mountSuspended(withUApp(MongocampCollectionData), {
      route: '/',
      props: { collectionName: 'customers' },
    })
    await wait()
    mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse([{ _id: 'doc-1', name: 'Alice' }], '1'))

    const nameHeaderButton = component.findAll('button').find(b => b.text().includes('name'))
    await nameHeaderButton?.trigger('click')
    await wait()

    const lastCallArgs = mockListDocumentsRaw.mock.calls.at(-1)![0]
    // the sort, then `_id`: a total order, so cursor and page-number pages agree
    expect(lastCallArgs.sort).toEqual(['name', '_id'])
  })

  it('re-fetches the requested page when pagination changes', async () => {
    mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse(
      Array.from({ length: 20 }, (_, i) => ({ _id: `doc-${i}`, name: `Row ${i}` })),
      '45',
    ))
    const component = await mountSuspended(withUApp(MongocampCollectionData), {
      route: '/',
      props: { collectionName: 'customers' },
    })
    await wait()
    mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse([{ _id: 'doc-20', name: 'Row 20' }], '45'))

    const page2Button = component.findAll('button').find(b => b.text().trim() === '2')
    await page2Button?.trigger('click')
    await wait()

    const lastCallArgs = mockListDocumentsRaw.mock.calls.at(-1)![0]
    expect(lastCallArgs.page).toBe(2)
  })

  describe('mc_users', () => {
    const users = [
      { _id: { $oid: 'a'.repeat(24) }, userId: 'tom', password: 'secret-hash', apiKey: 'secret-key', roles: ['adminRole'] },
      { _id: { $oid: 'b'.repeat(24) }, userId: 'ann', password: 'other-hash', apiKey: null, roles: [] },
    ]

    it('never shows the password hash or the API key, and is read-only with a note', async () => {
      mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse(users, '2'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'mc_users' } })
      await wait()

      const html = component.html()
      expect(component.text()).toContain('tom')
      expect(html).not.toContain('secret-hash')
      expect(html).not.toContain('secret-key')
      expect(component.findAll('th').map(th => th.text())).not.toContain('password')
      expect(component.findAll('[aria-label="Edit document"]')).toHaveLength(0)
      expect(component.find('[aria-label="Insert document"]').exists()).toBe(false)
      expect(component.find('[data-test="sensitive-fields-note"]').exists()).toBe(true)
    })

    it('hides them in the View drawer as well', async () => {
      mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse(users, '2'))
      serveTyped(users[0])
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'mc_users' } })
      await wait()
      await component.findAll('[aria-label="View document"]')[0]!.trigger('click')
      await wait(120)

      expect(modal().text()).toContain('tom')
      expect(modal().text()).not.toContain('secret-hash')
      expect(modal().text()).not.toContain('secret-key')
    })
  })

  describe('paging by cursor (server 2.0)', () => {
    const page = (n: number, next?: string) => ({
      raw: { headers: { get: (name: string) => (name === 'x-pagination-count-rows' ? '100' : name === 'x-pagination-next' ? (next ?? null) : null) } },
      value: () => Promise.resolve(Array.from({ length: 20 }, (_, i) => ({ _id: `p${n}-${i}`, name: `Row ${n}.${i}` }))),
    })
    const clickPage = async (component: { findAll: (selector: string) => Array<{ text: () => string, trigger: (event: string) => Promise<void> }> }, label: string) => {
      await component.findAll('button').find(b => b.text().trim() === label)?.trigger('click')
      await wait()
    }

    it('steps forward and back by cursor and jumps to an unvisited page by its number', async () => {
      mockListDocumentsRaw.mockResolvedValueOnce(page(1, 'c2'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      expect(mockListDocumentsRaw.mock.calls.at(-1)![0]).toMatchObject({ after: '', page: undefined })

      mockListDocumentsRaw.mockResolvedValueOnce(page(2, 'c3'))
      await clickPage(component, '2')
      expect(mockListDocumentsRaw.mock.calls.at(-1)![0]).toMatchObject({ after: 'c2', page: undefined })

      mockListDocumentsRaw.mockResolvedValueOnce(page(1, 'c2'))
      await clickPage(component, '1')
      expect(mockListDocumentsRaw.mock.calls.at(-1)![0]).toMatchObject({ after: '' })

      mockListDocumentsRaw.mockResolvedValueOnce(page(5))
      await clickPage(component, '5')
      const jump = mockListDocumentsRaw.mock.calls.at(-1)![0]
      expect(jump.page).toBe(5)
      expect(jump.after).toBeUndefined()
    })

    it('forgets the cursors when the list changes (sort, filter, page size)', async () => {
      mockListDocumentsRaw.mockResolvedValueOnce(page(1, 'c2'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()

      // another sort: page 1 again, and its next cursor is not known yet when page 2 is asked without one
      mockListDocumentsRaw.mockResolvedValueOnce(page(1))
      component.findComponent(MongocampQueryBar).vm.$emit('apply', { filterGroup: { match: 'all', conditions: [] }, lucene: '', sort: ['-name'], projection: [], matchCase: false })
      await wait()
      mockListDocumentsRaw.mockResolvedValueOnce(page(2))
      await clickPage(component, '2')
      const second = mockListDocumentsRaw.mock.calls.at(-1)![0]
      expect(second.page).toBe(2)
      expect(second.after).toBeUndefined()
    })
  })

  describe('insert', () => {
    it('infers a form from the loaded page, stamps metaData, and never sends _id', async () => {
      // A string-only sample keeps this test focused on _id-stripping/metaData-stamping —
      // driving Nuxt UI's number-stepper input is a separate, unrelated interaction concern.
      mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse([{ _id: { $oid: 'doc-1' }, name: 'Alice' }], '1'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), {
        route: '/',
        props: { collectionName: 'customers' },
      })
      await wait()

      await component.find('[aria-label="Insert document"]').trigger('click')
      await wait()

      await findInputByLabel(modal(), 'Name').setValue('Charlie')
      await wait()
      await modal().find('button[type="submit"]').trigger('click')
      await wait()

      expect(mockInsert).toHaveBeenCalledTimes(1)
      const { collectionName, requestBody } = mockInsert.mock.calls[0]![0]
      expect(collectionName).toBe('customers')
      expect(requestBody._id).toBeUndefined()
      expect(requestBody.name).toBe('Charlie')
      expect(requestBody.metaData.createdBy).toBeDefined()
      expect(requestBody.metaData.updatedBy).toBeDefined()
      // FormKit's internal `slots` entry must not leak into the stored document
      expect(requestBody).not.toHaveProperty('slots')
    })
  })

  describe('insert with the collection\'s field types', () => {
    it('keeps a text field that holds timestamp-shaped text as text ($string) instead of letting the server make it a date', async () => {
      mockGetFieldDetails.mockReset()
      mockGetFieldDetails.mockResolvedValue([
        { path: '_id', types: [{ type: 'objectId', count: 1 }] },
        { path: 'name', types: [{ type: 'string', count: 1 }] },
        { path: 'code', types: [{ type: 'string', count: 1 }] },
      ])
      mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse([{ _id: { $oid: 'doc-1' }, name: 'Alice', code: 'A' }], '1'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      await component.find('[aria-label="Insert document"]').trigger('click')
      await wait()

      await findInputByLabel(modal(), 'Name').setValue('Charlie')
      await findInputByLabel(modal(), 'Code').setValue('2026-01-01T00:00:00.000Z')
      await wait()
      await modal().find('button[type="submit"]').trigger('click')
      await wait()

      const { requestBody } = mockInsert.mock.calls[0]![0]
      expect(requestBody.name).toBe('Charlie')
      expect(requestBody.code).toEqual({ $string: '2026-01-01T00:00:00.000Z' })
    })

    it('without the field analysis a timestamp-shaped text is a date, as before', async () => {
      mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse([{ _id: { $oid: 'doc-1' }, name: 'Alice', code: 'A' }], '1'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      await component.find('[aria-label="Insert document"]').trigger('click')
      await wait()

      await findInputByLabel(modal(), 'Name').setValue('Charlie')
      await findInputByLabel(modal(), 'Code').setValue('2026-01-01T00:00:00.000Z')
      await wait()
      await modal().find('button[type="submit"]').trigger('click')
      await wait()

      expect(mockInsert.mock.calls[0]![0].requestBody.code).toEqual({ $date: '2026-01-01T00:00:00.000Z' })
    })
  })

  describe('edit', () => {
    async function openEdit(rows: unknown[]) {
      mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse(rows, String(rows.length)))
      serveTyped(rows[0])
      const component = await mountSuspended(withUApp(MongocampCollectionData), {
        route: '/',
        props: { collectionName: 'customers' },
      })
      await wait()
      await component.find('[aria-label="Edit document"]').trigger('click')
      await wait()
      return component
    }
    const submit = async () => {
      await modal().find('button[type="submit"]').trigger('click')
      await wait()
    }

    it('pre-fills the form from the row and sends only the changed field as a partial update', async () => {
      await openEdit([{ _id: { $oid: 'doc-1' }, name: 'Alice', age: 30, legacyFlag: true, metaData: { createdBy: 'bob', updatedBy: 'bob', created: '2024-01-01T00:00:00.000Z', updated: '2024-01-01T00:00:00.000Z' } }])

      expect((findInputByLabel(modal(), 'Name').element as HTMLInputElement).value).toBe('Alice')

      await findInputByLabel(modal(), 'Name').setValue('Alice Updated')
      await wait()
      await submit()

      expect(mockUpdate).not.toHaveBeenCalled()
      expect(mockUpdatePartial).toHaveBeenCalledTimes(1)
      const { collectionName, documentId, requestBody } = mockUpdatePartial.mock.calls[0]![0]
      expect(collectionName).toBe('customers')
      expect(documentId).toBe('doc-1')
      // fields the user did not touch (age, legacyFlag, _id) are not part of the request at all
      expect(requestBody.name).toBe('Alice Updated')
      expect(requestBody).not.toHaveProperty('age')
      expect(requestBody).not.toHaveProperty('legacyFlag')
      expect(requestBody).not.toHaveProperty('_id')
      expect(requestBody).not.toHaveProperty('slots')
      // the stamp goes in as dotted leaves, so createdBy/created are left alone
      expect(requestBody['metaData.updatedBy']).toBe('alice@example.com')
      expect(requestBody['metaData.updated']).toBeDefined()
      expect(requestBody).not.toHaveProperty('metaData')
      expect(requestBody).not.toHaveProperty('metaData.createdBy')
    })

    // playground test_cart (2026-12-01): another row has an address, so the form makes `shippingAddress` a group — FormKit
    // refused `null` for it and the dialog did not open; its fields were required. nuxt-ui-formkit 1.6 handles both.
    it('edits a document whose group field is null while another row has an object there, and keeps it null', async () => {
      await openEdit([
        { _id: { $oid: 'doc-1' }, status: 'active', shippingAddress: null },
        { _id: { $oid: 'doc-2' }, status: 'paid', shippingAddress: { line1: 'Main St 1', city: 'Berlin' } },
      ])
      const line1 = findInputByLabel(modal(), 'Line1').element as HTMLInputElement
      expect(line1.value).toBe('')
      expect(line1.required).toBe(false)

      await findInputByLabel(modal(), 'Status').setValue('paid')
      await wait()
      await submit()

      expect(modal().text()).not.toContain('is required')
      const { requestBody } = mockUpdatePartial.mock.calls[0]![0]
      expect(requestBody.status).toBe('paid')
      expect(requestBody).not.toHaveProperty('shippingAddress')
      expect(Object.keys(requestBody).some(key => key.startsWith('shippingAddress'))).toBe(false)
    })

    it('writes an edited int back as an int, and leaves date-looking text and untouched typed fields alone', async () => {
      await openEdit([{ _id: { $oid: 'doc-1' }, name: 'Alice', age: { $numberInt: '30' }, label: { $string: '2026-01-01T00:00:00.000Z' }, price: { $numberDecimal: '2.50' } }])

      // a number field commits on blur
      await findInputByLabel(modal(), 'Age').setValue('31')
      await findInputByLabel(modal(), 'Age').trigger('blur')
      await wait()
      await submit()

      const { requestBody } = mockUpdatePartial.mock.calls[0]![0]
      expect(requestBody.age).toEqual({ $numberInt: '31' })
      expect(requestBody).not.toHaveProperty('label') // the text that looks like a date is not touched, so it is not sent
      expect(requestBody).not.toHaveProperty('price')
      expect(requestBody).not.toHaveProperty('name')
    })

    describe('declared collection (server 2.3)', () => {
      const VERSIONED = { systemFields: ['_v'], versioned: { mode: 'counter', field: '_v', required: true } }

      it('sends the version the edit was based on with a partial update, exactly as it was read', async () => {
        declare(VERSIONED)
        await openEdit([{ _id: { $oid: 'doc-1' }, name: 'Alice', _v: { $numberInt: '3' } }])
        await findInputByLabel(modal(), 'Name').setValue('Alice 2')
        await wait()
        await submit()

        expect(mockGetDeclarationRaw).toHaveBeenCalledTimes(1)
        const { requestBody } = mockUpdatePartial.mock.calls[0]![0]
        expect(requestBody.name).toBe('Alice 2')
        expect(requestBody._v).toEqual({ $numberInt: '3' })
      })

      it('sends the nested update time of mode timestamp as a dotted key', async () => {
        declare({ systemFields: ['meta.updated'], versioned: { mode: 'timestamp', field: 'meta.updated', required: false } })
        const updated = { $date: { $numberLong: '1796059603654' } }
        await openEdit([{ _id: { $oid: 'doc-1' }, name: 'Alice', meta: { updated } }])
        await findInputByLabel(modal(), 'Name').setValue('Alice 2')
        await wait()
        await submit()

        const { requestBody } = mockUpdatePartial.mock.calls[0]![0]
        expect(requestBody['meta.updated']).toEqual(updated)
        expect(requestBody).not.toHaveProperty('meta')
      })

      it('leaves an undeclared collection\'s body as it was: no version added', async () => {
        await openEdit([{ _id: { $oid: 'doc-1' }, name: 'Alice', _v: { $numberInt: '3' } }])
        await findInputByLabel(modal(), 'Name').setValue('Alice 2')
        await wait()
        await submit()

        const { requestBody } = mockUpdatePartial.mock.calls[0]![0]
        expect(requestBody).not.toHaveProperty('_v')
      })

      const TIMESTAMPED = {
        systemFields: ['createdAt', 'updatedAt', '_v'],
        protectedFields: ['approved'],
        timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
        versioned: { mode: 'counter', field: '_v', required: true },
      }

      it('shows system and protected fields read-only, names them, and never sends them or a metaData stamp', async () => {
        declare(TIMESTAMPED)
        await openEdit([{ _id: { $oid: 'doc-1' }, name: 'Alice', note: 'n', approved: 'yes', createdAt: 'c', updatedAt: 'u', _v: 2 }])

        expect(modal().find('[data-test="server-owned-note"]').text()).toContain('createdAt, updatedAt, _v, approved')
        const disabled = modal().findAll('input').filter(input => (input.element as HTMLInputElement).disabled).map(input => (input.element as HTMLInputElement).value)
        expect(disabled.sort()).toEqual(['2', 'c', 'u', 'yes'])
        expect((findInputByLabel(modal(), 'Name').element as HTMLInputElement).disabled).toBe(false)

        await findInputByLabel(modal(), 'Name').setValue('Alice 2')
        await wait()
        await submit()

        const { requestBody } = mockUpdatePartial.mock.calls[0]![0]
        expect(requestBody).toEqual({ name: 'Alice 2', _v: 2 })
      })

      it('leaves server-owned fields out of an insert and does not stamp metaData', async () => {
        declare(TIMESTAMPED)
        mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse([{ _id: { $oid: 'doc-1' }, name: 'Alice', createdAt: 'c', _v: 2 }], '1'))
        const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
        await wait()
        await component.find('[aria-label="Insert document"]').trigger('click')
        await wait()

        expect(modal().findAll('input').some(input => (input.element as HTMLInputElement).disabled)).toBe(false)
        await findInputByLabel(modal(), 'Name').setValue('Charlie')
        await wait()
        await modal().find('button[type="submit"]').trigger('click')
        await wait()

        expect(mockInsert.mock.calls[0]![0].requestBody).toEqual({ name: 'Charlie' })
      })

      it('offers no server-owned field to bulk edit', async () => {
        declare(TIMESTAMPED)
        mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse([{ _id: { $oid: 'doc-1' }, name: 'Alice', approved: 'yes', createdAt: 'c', _v: 2 }], '1'))
        const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
        await wait()

        const keys = (component.findComponent(MongocampBulkEdit).props('fields') as Array<{ key: string }>).map(field => field.key)
        expect(keys).toContain('name')
        expect(keys).not.toContain('_v')
        expect(keys).not.toContain('createdAt')
        expect(keys).not.toContain('approved')
      })

      describe('version conflict (409)', () => {
        const conflictError = (current: Record<string, unknown>) => Object.assign(new Error('x'), {
          response: new Response(JSON.stringify({ code: 4092, msg: 'the document was changed in the meantime: read it again (current) and repeat the change', additionalInfo: '', current }), { status: 409 }),
        })
        const conflictDialog = () => modal().find('.mongocamp-version-conflict')

        async function editAndConflict(current: Record<string, unknown>) {
          declare(VERSIONED)
          mockUpdatePartial.mockRejectedValueOnce(conflictError(current))
          const component = await openEdit([{ _id: { $oid: 'doc-1' }, name: 'Alice', city: 'Paris', _v: { $numberInt: '3' } }])
          await findInputByLabel(modal(), 'Name').setValue('Alice 2')
          await wait()
          await submit()
          return component
        }

        it('opens the merge dialog with the overlap instead of an error, the edit form still behind it', async () => {
          await editAndConflict({ _id: { $oid: 'doc-1' }, name: 'Alicia', city: 'Rome', _v: 5 })

          expect(conflictDialog().exists()).toBe(true)
          expect(modal().find('[data-test="conflict-summary"]').text()).toContain('You both changed: name.')
          expect(modal().text()).not.toContain('Someone else changed this document since it was loaded')
          expect(findInputByLabel(modal(), 'Name').exists()).toBe(true)
        })

        it('says when the changes do not overlap', async () => {
          await editAndConflict({ _id: { $oid: 'doc-1' }, name: 'Alice', city: 'Rome', _v: 4 })
          expect(modal().find('[data-test="conflict-summary"]').text()).toContain('do not touch what they changed')
        })

        it('apply sends my changes with the stored version, then reloads and emits changed', async () => {
          const component = await editAndConflict({ _id: { $oid: 'doc-1' }, name: 'Alicia', city: 'Rome', _v: 5 })
          const reloadsBefore = mockListDocumentsRaw.mock.calls.length
          await modal().find('[data-test="conflict-apply"]').trigger('click')
          await wait()

          expect(mockUpdatePartial).toHaveBeenCalledTimes(2)
          expect(mockUpdatePartial.mock.calls[1]![0]).toMatchObject({ documentId: 'doc-1', requestBody: { name: 'Alice 2', _v: 5 } })
          expect(mockUpdatePartial.mock.calls[1]![0].requestBody).not.toHaveProperty('city')
          expect(conflictDialog().exists()).toBe(false)
          expect(mockListDocumentsRaw.mock.calls.length).toBeGreaterThan(reloadsBefore)
          expect(component.findComponent(MongocampCollectionData).emitted('changed')).toHaveLength(1)
        })

        it('a second conflict on apply shows the newer stored document, and apply then uses its version', async () => {
          await editAndConflict({ _id: { $oid: 'doc-1' }, name: 'Alice', city: 'Rome', _v: 5 })
          mockUpdatePartial.mockRejectedValueOnce(conflictError({ _id: { $oid: 'doc-1' }, name: 'Al', city: 'Rome', _v: 6 }))
          await modal().find('[data-test="conflict-apply"]').trigger('click')
          await wait()
          expect(modal().find('[data-test="conflict-summary"]').text()).toContain('You both changed: name.')

          await modal().find('[data-test="conflict-apply"]').trigger('click')
          await wait()
          // (plus the module's own metaData stamp: this declaration has no timestamps)
          expect(mockUpdatePartial.mock.calls[2]![0].requestBody).toMatchObject({ name: 'Alice 2', _v: 6 })
          expect(mockUpdatePartial.mock.calls[2]![0].requestBody).not.toHaveProperty('city')
        })

        // plan 37 phase 4 (server 2.8: `extendedJson` on the update calls): the conflict document arrives canonical
        it('asks the stored document canonical with every edit write, and the apply too', async () => {
          await editAndConflict({ _id: { $oid: 'doc-1' }, name: 'Alicia', city: 'Rome', _v: { $numberInt: '5' } })
          await modal().find('[data-test="conflict-apply"]').trigger('click')
          await wait()

          expect(mockUpdatePartial.mock.calls.map(call => call[0].extendedJson)).toEqual(['canonical', 'canonical'])
        })

        it('keeps the canonical types of the stored document: an exact long in the dialog, the typed version in the apply', async () => {
          const component = await editAndConflict({ _id: { $oid: 'doc-1' }, name: 'Alicia', city: 'Rome', big: { $numberLong: '9007199254740993' }, _v: { $numberInt: '5' } })
          const dialog = component.findComponent(MongocampVersionConflict)
          expect(dialog.props('stored')).toMatchObject({ big: { $numberLong: '9007199254740993' }, _v: { $numberInt: '5' } })
          expect(dialog.props('merged')).toMatchObject({ name: 'Alice 2', big: { $numberLong: '9007199254740993' }, _v: { $numberInt: '5' } })

          await modal().find('[data-test="conflict-apply"]').trigger('click')
          await wait()
          expect(mockUpdatePartial.mock.calls[1]![0].requestBody).toMatchObject({ name: 'Alice 2', _v: { $numberInt: '5' } })
          expect(mockUpdatePartial.mock.calls[1]![0].requestBody).not.toHaveProperty('big')
        })

        it('discard closes everything and reloads without writing', async () => {
          await editAndConflict({ _id: { $oid: 'doc-1' }, name: 'Alicia', city: 'Rome', _v: 5 })
          const reloadsBefore = mockListDocumentsRaw.mock.calls.length
          await modal().find('[data-test="conflict-discard"]').trigger('click')
          await wait(400)

          expect(mockUpdatePartial).toHaveBeenCalledTimes(1)
          expect(mockListDocumentsRaw.mock.calls.length).toBeGreaterThan(reloadsBefore)
          expect(conflictDialog().exists()).toBe(false)
        })

        it('keep editing closes only the merge dialog', async () => {
          await editAndConflict({ _id: { $oid: 'doc-1' }, name: 'Alicia', city: 'Rome', _v: 5 })
          await modal().find('[data-test="conflict-keep-editing"]').trigger('click')
          await wait(400)

          expect(conflictDialog().exists()).toBe(false)
          expect((findInputByLabel(modal(), 'Name').element as HTMLInputElement).value).toBe('Alice 2')
        })
      })

      it('a full update (a key the partial update cannot address) asks the conflict document canonical too', async () => {
        declare(VERSIONED)
        await openEdit([{ '_id': { $oid: 'doc-1' }, 'name': 'Alice', 'a.b': 'x', '_v': { $numberInt: '3' } }])
        await findInputByLabel(modal(), 'Name').setValue('Alice 2')
        await wait()
        await submit()

        expect(mockUpdatePartial).not.toHaveBeenCalled()
        expect(mockUpdate.mock.calls[0]![0]).toMatchObject({ documentId: 'doc-1', extendedJson: 'canonical', requestBody: { name: 'Alice 2', _v: { $numberInt: '3' } } })
      })

      it('explains a 428 (the version was not sent) instead of the raw server text', async () => {
        declare(VERSIONED)
        mockUpdatePartial.mockRejectedValueOnce(Object.assign(new Error('x'), {
          response: new Response(JSON.stringify({ code: 4281, msg: 'send the version (_v) of the document you changed', additionalInfo: '' }), { status: 428 }),
        }))
        // a document stored before the behaviour has no version
        await openEdit([{ _id: { $oid: 'doc-1' }, name: 'Alice' }])
        await findInputByLabel(modal(), 'Name').setValue('Alice 2')
        await wait()
        await submit()

        expect(modal().text()).toContain('The collection needs the version of the document with every change')
      })
    })

    it('keeps edited date-looking text as text with $string instead of letting the server turn it into a date', async () => {
      await openEdit([{ _id: { $oid: 'doc-1' }, name: 'Alice', label: { $string: '2026-01-01T00:00:00.000Z' } }])

      await findInputByLabel(modal(), 'Name').setValue('Alice 2')
      await wait()
      await submit()

      const { requestBody } = mockUpdatePartial.mock.calls[0]![0]
      expect(requestBody.name).toBe('Alice 2')
      expect(requestBody).not.toHaveProperty('label')
    })

    it('closes without any request when nothing was changed', async () => {
      await openEdit([{ _id: { $oid: 'doc-1' }, name: 'Alice' }])

      await submit()

      expect(mockUpdatePartial).not.toHaveBeenCalled()
      expect(mockUpdate).not.toHaveBeenCalled()
      // (the dialog's close transition keeps it in the DOM for a moment, so only the absence of an error is checked)
      expect(modal().text()).not.toContain('Error saving document')
    })

    it('shows an error and keeps the dialog open when the document no longer exists (matchedCount 0)', async () => {
      mockUpdatePartial.mockResolvedValueOnce({ wasAcknowledged: true, matchedCount: 0, modifiedCount: 0 })
      await openEdit([{ _id: { $oid: 'doc-1' }, name: 'Alice' }])

      await findInputByLabel(modal(), 'Name').setValue('Alice Updated')
      await wait()
      await submit()

      expect(modal().text()).toContain('The document no longer exists.')
    })

    it('says the document no longer exists when the server answers 404 (server 2.0)', async () => {
      mockUpdatePartial.mockRejectedValueOnce(Object.assign(new Error('Response returned an error code'), { name: 'ResponseError', response: { status: 404 } }))
      await openEdit([{ _id: { $oid: 'doc-1' }, name: 'Alice' }])

      await findInputByLabel(modal(), 'Name').setValue('Alice Updated')
      await wait()
      await submit()

      expect(modal().text()).toContain('The document no longer exists.')
    })

    it('shows the server error and keeps the dialog open when the request fails', async () => {
      mockUpdatePartial.mockRejectedValueOnce(new Error('boom'))
      await openEdit([{ _id: { $oid: 'doc-1' }, name: 'Alice' }])

      await findInputByLabel(modal(), 'Name').setValue('Alice Updated')
      await wait()
      await submit()

      expect(modal().text()).toContain('boom')
    })
  })

  describe('without a write grant (UI-level, from GET /auth/permissions)', () => {
    const grant = (name: string, write: boolean) => ({ name, read: true, write, administrate: false })

    async function mountCustomers() {
      mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse([{ _id: { $oid: 'doc-1' }, name: 'Alice' }], '1'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      return component
    }
    const writeControls = (component: Awaited<ReturnType<typeof mountCustomers>>) => ({
      insert: component.find('[aria-label="Insert document"]').exists(),
      import: component.find('[aria-label="Import documents"]').exists() || component.text().includes('Import documents'),
      edit: component.find('[aria-label="Edit document"]').exists(),
      remove: component.find('[aria-label="Delete document"]').exists(),
      select: component.find('[aria-label="Select row"]').exists(),
    })

    it('a read-only grant: rows are shown, but no insert, import, edit, delete or selection', async () => {
      session.grants = [grant('customers', false)]
      const component = await mountCustomers()

      expect(component.text()).toContain('Alice')
      expect(writeControls(component)).toEqual({ insert: false, import: false, edit: false, remove: false, select: false })
    })

    it('a write grant: every write control is there', async () => {
      session.grants = [grant('customers', true)]
      const component = await mountCustomers()

      expect(writeControls(component)).toEqual({ insert: true, import: true, edit: true, remove: true, select: true })
    })

    it('the grant name is matched like the server does: ignoring case, exact otherwise', async () => {
      session.grants = [grant('CUSTOMERS', true)]
      expect(writeControls(await mountCustomers()).insert).toBe(true)

      session.grants = [grant('cust*', true), grant('customers_archive', true)]
      expect(writeControls(await mountCustomers()).insert).toBe(false)
    })

    it('an administrator keeps every control, whatever the grants say', async () => {
      session.isAdmin = true
      session.grants = []
      const component = await mountCustomers()

      expect(writeControls(component)).toEqual({ insert: true, import: true, edit: true, remove: true, select: true })
    })

    it('shows everything when the permissions cannot be loaded — fail open, the server decides', async () => {
      session.grants = undefined
      const component = await mountCustomers()

      expect(writeControls(component)).toEqual({ insert: true, import: true, edit: true, remove: true, select: true })
    })
  })

  describe('export of the page on screen', () => {
    async function openExportMenu(rows: string) {
      const raw = new Response(rows, { headers: { 'x-pagination-count-rows': '2' } })
      mockListDocumentsRaw.mockResolvedValueOnce({ raw, value: () => raw.json() })
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      await component.find('[aria-label="Export this page"]').trigger('click')
      await wait()
      return component
    }
    const menuItem = (label: string) => Array.from(document.body.querySelectorAll('[role="menuitem"]')).find(el => el.textContent?.includes(label)) as HTMLElement | undefined

    it('JSON: the documents as the table shows them, indented, with an exact long written as a bare number', async () => {
      await openExportMenu('[{"_id":"a","name":"Alice","big":9007199254740993},{"_id":"b","name":"Bob","big":5}]')

      menuItem('Export page as JSON')!.click()
      await wait()

      expect(mockDownload).toHaveBeenCalledTimes(1)
      const [filename, content, mime] = mockDownload.mock.calls[0]!
      expect(filename).toBe('customers.json')
      expect(mime).toBe('application/json')
      expect(content).toContain('"big": 9007199254740993')
      expect(content).toBe('[\n  {\n    "_id": "a",\n    "name": "Alice",\n    "big": 9007199254740993\n  },\n  {\n    "_id": "b",\n    "name": "Bob",\n    "big": 5\n  }\n]')
    })

    it('CSV: a header, the visible columns and the digits of an exact long', async () => {
      await openExportMenu('[{"_id":"a","name":"Alice","big":9007199254740993}]')

      menuItem('Export page as CSV')!.click()
      await wait()

      const [filename, content, mime] = mockDownload.mock.calls[0]!
      expect(filename).toBe('customers.csv')
      expect(mime).toBe('text/csv')
      expect(content).toContain('9007199254740993')
      expect(content).toContain('Alice')
    })
  })

  describe('64-bit integers beyond 2^53', () => {
    // a real Response: the generated client's own value() would round the digits, the component reads the text instead
    function longResponse(text: string) {
      const raw = new Response(text, { headers: { 'x-pagination-count-rows': '1' } })
      return { raw, value: () => raw.json() }
    }

    async function mountWithLong() {
      mockListDocumentsRaw.mockResolvedValueOnce(longResponse('[{"_id":"doc-1","name":"Alice","big":9007199254740993}]'))
      serveTyped({ _id: { $oid: 'doc-1' }, name: 'Alice', big: { $numberLong: '9007199254740993' } })
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      return component
    }

    it('shows the exact digits in the table', async () => {
      const component = await mountWithLong()

      expect(component.text()).toContain('9007199254740993')
      expect(component.text()).not.toContain('9007199254740992')
    })

    it('shows the exact digits in the edit form and leaves the long out of the request when another field is edited', async () => {
      const component = await mountWithLong()
      await component.find('[aria-label="Edit document"]').trigger('click')
      await wait()

      expect((findInputByLabel(modal(), 'Big').element as HTMLInputElement).value).toBe('9007199254740993')

      await findInputByLabel(modal(), 'Name').setValue('Alice Updated')
      await wait()
      await modal().find('button[type="submit"]').trigger('click')
      await wait()

      const { requestBody } = mockUpdatePartial.mock.calls[0]![0]
      expect(requestBody.name).toBe('Alice Updated')
      expect(requestBody).not.toHaveProperty('big')
    })

    it('sends an edited long as a $numberLong wrapper, so it stays a 64-bit integer', async () => {
      const component = await mountWithLong()
      await component.find('[aria-label="Edit document"]').trigger('click')
      await wait()

      await findInputByLabel(modal(), 'Big').setValue('9007199254740995')
      await wait()
      await modal().find('button[type="submit"]').trigger('click')
      await wait()

      const { requestBody } = mockUpdatePartial.mock.calls[0]![0]
      expect(requestBody.big).toEqual({ $numberLong: '9007199254740995' })
      expect(requestBody).not.toHaveProperty('name')
    })
  })

  describe('a failed page load', () => {
    it('shows the error alone — no "No documents found" under it — and the empty state once a retry loads nothing', async () => {
      mockListDocumentsRaw.mockRejectedValueOnce(new Error('forbidden'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), {
        route: '/',
        props: { collectionName: 'customers' },
      })
      await wait()
      expect(component.find('[data-mongocamp-part="error"]').exists()).toBe(true)
      expect(component.text()).not.toContain('No documents found')

      await component.findAll('button').find(b => b.text() === 'Retry')!.trigger('click')
      await wait()
      expect(component.find('[data-mongocamp-part="error"]').exists()).toBe(false)
      expect(component.text()).toContain('No documents found')
    })
  })

  describe('empty collection fallback', () => {
    it('falls back to a raw-JSON textarea when no rows are loaded, and inserts the parsed JSON', async () => {
      // beforeEach already defaults listDocumentsRaw to an empty page
      const component = await mountSuspended(withUApp(MongocampCollectionData), {
        route: '/',
        props: { collectionName: 'customers' },
      })
      await wait()

      await component.find('[aria-label="Insert document"]').trigger('click')
      await wait()

      expect(modal().find('textarea').exists()).toBe(true)
      await modal().find('textarea').setValue('{"name": "Dana"}')

      const insertFooterButton = modal().findAll('button').find(b => b.text() === 'Insert')
      await insertFooterButton?.trigger('click')
      await wait()

      // ensureMetaData stamps metaData even on the raw-JSON fallback path, so requestBody has
      // more than just what was typed — only assert the parsed JSON's own field made it through.
      expect(mockInsert).toHaveBeenCalledTimes(1)
      const { collectionName, requestBody } = mockInsert.mock.calls[0]![0]
      expect(collectionName).toBe('customers')
      expect(requestBody.name).toBe('Dana')
    })
  })

  describe('delete', () => {
    it('confirming the modal calls documentApi._delete with the row id', async () => {
      mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse([{ _id: { $oid: 'doc-1' }, name: 'Alice' }], '1'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), {
        route: '/',
        props: { collectionName: 'customers' },
      })
      await wait()

      await component.find('[aria-label="Delete document"]').trigger('click')
      await wait()
      expect(modal().text()).toContain('Are you sure you want to delete this document')

      const confirmButton = modal().findAll('button').find(b => b.text() === 'Delete')
      await confirmButton?.trigger('click')
      await wait()

      expect(mockDelete).toHaveBeenCalledWith({ collectionName: 'customers', documentId: 'doc-1' })
      expect(component.findComponent(MongocampCollectionData).emitted('changed')).toHaveLength(1)
    })

    it('counts a document someone else already deleted (404) as deleted: no error, the list is reloaded', async () => {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse([{ _id: { $oid: 'doc-1' }, name: 'Alice' }], '1'))
      mockDelete.mockRejectedValueOnce(Object.assign(new Error('Response returned an error code'), { name: 'ResponseError', response: { status: 404 } }))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      await component.find('[aria-label="Delete document"]').trigger('click')
      await wait()
      await modal().findAll('button').find(b => b.text() === 'Delete')?.trigger('click')
      await wait()

      expect(modal().text()).not.toContain('Response returned an error code')
      expect(component.findComponent(MongocampCollectionData).emitted('changed')).toHaveLength(1)
    })
  })

  describe('bulk delete', () => {
    const rows = [
      { _id: { $oid: 'doc-1' }, name: 'Alice' },
      { _id: { $oid: 'doc-2' }, name: 'Bob' },
      { _id: { $oid: 'doc-3' }, name: 'Carol' },
    ]

    async function mountAndSelectFirstTwo() {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse(rows, '3'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), {
        route: '/',
        props: { collectionName: 'customers' },
      })
      await wait()
      const boxes = component.findAll('[aria-label="Select row"]')
      await boxes[0]!.trigger('click')
      await boxes[1]!.trigger('click')
      return component
    }

    it('deletes exactly the selected documents by id after confirming, then reloads the page', async () => {
      const component = await mountAndSelectFirstTwo()
      expect(component.text()).toContain('2 selected')

      await component.findAll('button').find(b => b.text() === 'Delete selected')?.trigger('click')
      await wait()
      expect(mockDelete).not.toHaveBeenCalled()

      await modal().findAll('button').find(b => b.text() === 'Delete 2')?.trigger('click')
      await wait()

      expect(mockDelete.mock.calls.map(c => c[0].documentId).sort()).toEqual(['doc-1', 'doc-2'])
      expect(mockDelete.mock.calls.every(c => c[0].collectionName === 'customers')).toBe(true)
      expect(mockListDocumentsRaw).toHaveBeenCalledTimes(2)
    })

    describe('with ids the server can address (24-hex)', () => {
      const hex = (n: number) => n.toString(16).padStart(24, '0')
      const hexRows = [
        { _id: hex(1), name: 'Alice' },
        { _id: hex(2), name: 'Bob' },
        { _id: hex(3), name: 'Carol' },
      ]

      // clearAllMocks keeps implementations, so the rejections set below must not leak into other tests
      afterEach(() => {
        mockDeleteMany.mockReset()
        mockDelete.mockReset()
      })

      async function selectFirstTwoAndConfirm() {
        mockListDocumentsRaw.mockResolvedValue(mockRawResponse(hexRows, '3'))
        const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
        await wait()
        const boxes = component.findAll('[aria-label="Select row"]')
        await boxes[0]!.trigger('click')
        await boxes[1]!.trigger('click')
        await component.findAll('button').find(b => b.text() === 'Delete selected')?.trigger('click')
        await wait()
        await modal().findAll('button').find(b => b.text() === 'Delete 2')?.trigger('click')
        await wait()
        return component
      }

      it('deletes the selection with one deleteMany over an $or of the ids, not one request per document', async () => {
        mockDeleteMany.mockResolvedValue({ wasAcknowledged: true, deletedCount: 2 })
        await selectFirstTwoAndConfirm()

        expect(mockDeleteMany).toHaveBeenCalledTimes(1)
        expect(mockDeleteMany).toHaveBeenCalledWith({ collectionName: 'customers', requestBody: { $or: [{ _id: hex(1) }, { _id: hex(2) }] } })
        expect(mockDelete).not.toHaveBeenCalled()
        expect(mockListDocumentsRaw).toHaveBeenCalledTimes(2)
      })

      it('re-deletes one by one when deleteMany reports fewer deletions than ids, instead of claiming success', async () => {
        mockDeleteMany.mockResolvedValue({ wasAcknowledged: true, deletedCount: 1 })
        await selectFirstTwoAndConfirm()

        expect(mockDelete.mock.calls.map(c => c[0].documentId).sort()).toEqual([hex(1), hex(2)])
      })

      it('counts ids a short deleteMany left behind that are already gone (404) as deleted', async () => {
        mockDeleteMany.mockResolvedValue({ wasAcknowledged: true, deletedCount: 1 })
        mockDelete.mockImplementation(async (p: { documentId: string }) => {
          if (p.documentId === hex(1)) throw Object.assign(new Error('Response returned an error code'), { name: 'ResponseError', response: { status: 404 } })
        })
        await selectFirstTwoAndConfirm()

        expect(modal().text()).not.toContain('could not be deleted')
      })

      it('falls back to single deletes when deleteMany fails, and reports what those could not delete', async () => {
        mockDeleteMany.mockRejectedValue(new Error('fast path down'))
        mockDelete.mockImplementation(async (p: { documentId: string }) => {
          if (p.documentId === hex(2)) throw new Error('forbidden')
        })
        await selectFirstTwoAndConfirm()

        expect(mockDelete).toHaveBeenCalledTimes(2)
        expect(modal().text()).toContain('1 of 2 could not be deleted: forbidden')
      })
    })

    it('drops the selection when another page is fetched, so off-screen rows can never be deleted', async () => {
      const component = await mountAndSelectFirstTwo()
      expect(component.text()).toContain('2 selected')

      await component.find('[aria-label="Reload"]').trigger('click')
      await wait()

      expect(component.text()).not.toContain('selected')
    })

    it('offers no selection on GridFS bucket collections, where documents are managed through the bucket', async () => {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse([{ _id: { $oid: 'file-1' }, filename: 'a.png' }], '1'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), {
        route: '/',
        props: { collectionName: 'images.files' },
      })
      await wait()

      expect(component.text()).toContain('a.png')
      expect(component.find('[aria-label="Select row"]').exists()).toBe(false)
    })
  })

  describe('filter builder', () => {
    const rows = [
      { _id: { $oid: 'doc-1' }, name: 'Alice', age: 30 },
      { _id: { $oid: 'doc-2' }, name: 'Bob', age: 25 },
    ]

    async function mountWithRows() {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse(rows, '2'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), {
        route: '/',
        props: { collectionName: 'customers' },
      })
      await wait()
      return component
    }

    async function applyNameContains(component: Awaited<ReturnType<typeof mountWithRows>>, value: string, negate = false) {
      await component.find('[aria-label="Filters"]').trigger('click')
      await wait()
      await component.findAll('button').find(b => b.text() === 'Add condition')?.trigger('click')
      await wait()
      // the new row starts on the first field ("age", a number — `_id` is not offered); point it at "name" with "contains"
      const selectByLabel = (label: string) => component.findAllComponents(USelect).find(select => select.html().includes(`aria-label="${label}"`))!
      selectByLabel('Field').vm.$emit('update:modelValue', 'name')
      await wait()
      selectByLabel('Operator').vm.$emit('update:modelValue', 'contains')
      await wait()
      await component.find('input[aria-label="Value"]').setValue(value)
      if (negate) {
        await component.find('[role="checkbox"]').trigger('click')
        await wait()
      }
      await component.findAll('button').find(b => b.text() === 'Apply filters')?.trigger('click')
      await wait()
    }

    describe('value suggestions', () => {
      const distinctResponse = (values: unknown[], total = values.length) => ({
        raw: { headers: { get: (name: string) => (name === 'x-pagination-count-rows' ? String(total) : null) } },
        value: () => Promise.resolve(values),
      })

      // opens the panel and makes a "name equals" condition, leaving the value input ready to focus
      async function openNameEquals(component: Awaited<ReturnType<typeof mountWithRows>>) {
        await component.find('[aria-label="Filters"]').trigger('click')
        await wait()
        await component.findAll('button').find(b => b.text() === 'Add condition')?.trigger('click')
        await wait()
        const selectByLabel = (label: string) => component.findAllComponents(USelect).find(select => select.html().includes(`aria-label="${label}"`))!
        selectByLabel('Field').vm.$emit('update:modelValue', 'name')
        await wait()
        selectByLabel('Operator').vm.$emit('update:modelValue', 'equals')
        await wait()
        return component.find('input[aria-label="Value"]')
      }

      const optionLabels = (component: Awaited<ReturnType<typeof mountWithRows>>) => component.findAll('datalist option').map(o => o.attributes('label'))

      afterEach(() => {
        mockDistinctRaw.mockReset()
      })

      it('suggests the field\'s distinct values, sorted, when the value input of an exact-match condition is focused', async () => {
        mockDistinctRaw.mockResolvedValue(distinctResponse(['Carol', 'alice', 'Bob', 'Bob']))
        const component = await mountWithRows()
        const input = await openNameEquals(component)
        expect(mockDistinctRaw).not.toHaveBeenCalled()

        await input.trigger('focus')
        await wait()

        expect(mockDistinctRaw).toHaveBeenCalledWith({ collectionName: 'customers', field: 'name', rowsPerPage: 100, page: 1 }, expect.objectContaining({ signal: expect.any(AbortSignal) }))
        expect(optionLabels(component)).toEqual(['alice', 'Bob', 'Carol'])
      })

      it('asks the server once per field, not on every focus', async () => {
        mockDistinctRaw.mockResolvedValue(distinctResponse(['Alice', 'Bob']))
        const component = await mountWithRows()
        const input = await openNameEquals(component)

        await input.trigger('focus')
        await wait()
        await input.trigger('focus')
        await wait()

        expect(mockDistinctRaw).toHaveBeenCalledTimes(1)
      })

      it('asks again after the table is reloaded', async () => {
        mockDistinctRaw.mockResolvedValue(distinctResponse(['Alice']))
        const component = await mountWithRows()
        const input = await openNameEquals(component)
        await input.trigger('focus')
        await wait()
        expect(mockDistinctRaw).toHaveBeenCalledTimes(1)

        await component.find('[aria-label="Reload"]').trigger('click')
        await wait()
        const again = await openNameEquals(component)
        await again.trigger('focus')
        await wait()

        expect(mockDistinctRaw).toHaveBeenCalledTimes(2)
      })

      it('offers nothing for a field with more distinct values than fit in one page — an arbitrary hundred would mislead', async () => {
        mockDistinctRaw.mockResolvedValue(distinctResponse(Array.from({ length: 100 }, (_, i) => `name${i}`), 1000))
        const component = await mountWithRows()
        const input = await openNameEquals(component)

        await input.trigger('focus')
        await wait()

        expect(optionLabels(component)).toEqual([])
      })

      it('keeps working as a plain input when the lookup fails, and does not hammer a failing server', async () => {
        mockDistinctRaw.mockRejectedValue(new Error('server down'))
        const component = await mountWithRows()
        const input = await openNameEquals(component)

        await input.trigger('focus')
        await wait()
        await input.trigger('focus')
        await wait()

        expect(optionLabels(component)).toEqual([])
        expect(component.text()).not.toContain('server down')
        expect(mockDistinctRaw).toHaveBeenCalledTimes(1)
        await input.setValue('Alice')
        expect((input.element as HTMLInputElement).value).toBe('Alice')
      })
    })

    it('is unavailable until the collection has rows to learn the fields from', async () => {
      const component = await mountSuspended(withUApp(MongocampCollectionData), {
        route: '/',
        props: { collectionName: 'customers' },
      })
      await wait()

      expect(component.find('[aria-label="Filters"]').attributes('disabled')).toBeDefined()
    })

    it('offers _id (exact operators only) and arrays and objects (exists / does not exist) in the field list', async () => {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse([
        { _id: { $oid: 'doc-1' }, name: 'Alice', age: 30, tags: ['a'], address: { city: 'X' } },
      ], '1'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), {
        route: '/',
        props: { collectionName: 'customers' },
      })
      await wait()
      await component.find('[aria-label="Filters"]').trigger('click')
      await wait()
      await component.findAll('button').find(b => b.text() === 'Add condition')?.trigger('click')
      await wait()

      const fieldSelect = component.findAllComponents(USelect).find(select => select.html().includes('aria-label="Field"'))!
      const offered = (fieldSelect.vm.$props as unknown as { items: { value: string }[] }).items.map(item => item.value)
      expect(offered).toEqual(['_id', 'address', 'age', 'name', 'tags'])
    })

    describe('field types from the server (fields/detail)', () => {
      const DETAILS = [
        { path: '_id', types: [{ type: 'objectId', count: 2 }] },
        { path: 'name', types: [{ type: 'string', count: 2 }] },
        { path: 'age', types: [{ type: 'long', count: 2 }] },
        { path: 'nickname', types: [{ type: 'string', count: 1 }, { type: 'null', count: 1 }] }, // not on the page
        { path: 'address', types: [{ type: 'object', count: 1 }] },
        { path: 'address.city', types: [{ type: 'string', count: 1 }] },
        { path: 'tags', types: [{ type: 'array', count: 1 }] },
        { path: 'tags[]', types: [{ type: 'string', count: 2 }] },
        { path: 'joined', types: [{ type: 'date', count: 2 }] },
        { path: 'blob', types: [{ type: 'binData', count: 1 }] },
      ]

      async function openFieldSelect(component: Awaited<ReturnType<typeof mountWithRows>>) {
        await component.find('[aria-label="Filters"]').trigger('click')
        await wait()
        await component.findAll('button').find(b => b.text() === 'Add condition')?.trigger('click')
        await wait()
        const select = component.findAllComponents(USelect).find(s => s.html().includes('aria-label="Field"'))!
        return (select.vm.$props as unknown as { items: { value: string }[] }).items.map(item => item.value)
      }

      it('offers every field of the collection — also those the loaded page lacks, and nested paths — and none without an operator', async () => {
        mockGetFieldDetails.mockReset()
        mockGetFieldDetails.mockResolvedValue(DETAILS)
        const component = await mountWithRows()

        expect(mockGetFieldDetails).toHaveBeenCalledWith({ collectionName: 'customers' }, expect.anything())
        // arrays and objects can be tested for existence (server 2.0); a binary field has no operator
        expect(await openFieldSelect(component)).toEqual(['_id', 'name', 'age', 'nickname', 'address', 'address.city', 'tags', 'joined'])
      })

      it('falls back to the page\'s own fields when the analysis fails', async () => {
        const component = await mountWithRows()
        expect(await openFieldSelect(component)).toEqual(['_id', 'age', 'name']) // the request failed: the page's fields
      })
    })

    it('never offers _id as a bulk-edit target, even though the filter builder knows it', async () => {
      const component = await mountWithRows()
      await wait()
      const fields = (component.findComponent({ name: 'MongocampBulkEdit' }).props() as { fields: { key: string }[] }).fields
      expect(fields.map(f => f.key)).not.toContain('_id')
    })

    it('applies the built filter from page 1 and shows it as a removable chip', async () => {
      const component = await mountWithRows()
      await applyNameContains(component, 'ali')

      const lastCall = mockListDocumentsRaw.mock.calls.at(-1)![0]
      expect(lastCall.filter).toBe('name:*ali*')
      expect(lastCall.after).toBe('') // page 1, by cursor
      expect(component.text()).toContain('name contains ali')
    })

    it('an excluded filter is sent negated, marked above the table, and combined with the quick search', async () => {
      const component = await mountWithRows()
      await applyNameContains(component, 'ali', true)

      expect(mockListDocumentsRaw.mock.calls.at(-1)![0].filter).toBe('-name:*ali*')
      expect(component.text()).toContain('Excluding documents that match')
      expect(component.text()).toContain('name contains ali')

      await component.find('input[placeholder="Filter rows..."]').setValue('bo')
      await wait(400) // the quick filter is debounced

      expect(mockListDocumentsRaw.mock.calls.at(-1)![0].filter).toBe('(name:*bo* AND (-name:*ali*))')
    })

    it('combines the builder filter with the quick search using AND', async () => {
      const component = await mountWithRows()
      await applyNameContains(component, 'ali')

      await component.find('input[placeholder="Filter rows..."]').setValue('bo')
      await wait(400) // the quick filter is debounced

      expect(mockListDocumentsRaw.mock.calls.at(-1)![0].filter).toBe('(name:*bo* AND name:*ali*)')
    })

    it('removing a chip drops that filter and reloads', async () => {
      const component = await mountWithRows()
      await applyNameContains(component, 'ali')

      await component.find('[aria-label="Remove filter name contains ali"]').trigger('click')
      await wait()

      expect(mockListDocumentsRaw.mock.calls.at(-1)![0].filter).toBeUndefined()
      expect(component.text()).not.toContain('name contains ali')
    })

    describe('when the server rejects the request', () => {
      const fetchError = Object.assign(new Error('The request failed'), { name: 'FetchError' })

      // the server answers a filtered request with a plain 400 — what a rejected filter looks like
      function rejectFilteredRequests() {
        mockListDocumentsRaw.mockImplementation(async (args: { filter?: string }) => {
          if (args.filter) throw { name: 'ResponseError', response: { status: 400 } }
          return mockRawResponse(rows, '2')
        })
      }

      function clearButtons(component: Awaited<ReturnType<typeof mountWithRows>>) {
        return component.findAll('button').filter(b => b.text() === 'Clear filters')
      }

      it('recognises a rejected filter by the 400, without a second request', async () => {
        const component = await mountWithRows()
        rejectFilteredRequests()
        const callsBefore = mockListDocumentsRaw.mock.calls.length
        await applyNameContains(component, 'ali')

        expect(component.text()).toContain('The filter could not be applied')
        expect(component.text()).not.toContain('could not be reached')
        expect(mockListDocumentsRaw.mock.calls.length - callsBefore).toBe(1)
      })

      // server 2.10: fields/detail lists a field a field rule hides, and a filter on it is a 403 code 4033
      it('treats a filter on a field hidden by a field rule (403, 4033) as a rejected filter and names the field', async () => {
        const component = await mountWithRows()
        mockListDocumentsRaw.mockImplementation(async (args: { filter?: string }) => {
          if (args.filter) {
            throw Object.assign(new Error('Response returned an error code'), {
              name: 'ResponseError',
              response: new Response(JSON.stringify({ code: 4033, msg: 'the field name is not readable for this user: it cannot be used in filters, sorts or projections' }), { status: 403 }),
            })
          }
          return mockRawResponse(rows, '2')
        })
        await applyNameContains(component, 'ali')
        await wait()

        expect(component.text()).toContain('The filter could not be applied')
        expect(component.text()).toContain('You may not read the field name')
        expect(clearButtons(component).length).toBeGreaterThan(0)
      })

      it('an access rule refusal (403, 4033) without an unreadable field is no filter problem', async () => {
        const component = await mountWithRows()
        mockListDocumentsRaw.mockImplementation(async (args: { filter?: string }) => {
          if (args.filter) {
            throw Object.assign(new Error('Response returned an error code'), {
              name: 'ResponseError',
              response: new Response(JSON.stringify({ code: 4033, msg: 'the access rules of the collection customers do not allow to read for this user' }), { status: 403 }),
            })
          }
          return mockRawResponse(rows, '2')
        })
        await applyNameContains(component, 'ali')
        await wait()

        expect(component.text()).not.toContain('The filter could not be applied')
        expect(component.text()).toContain('The access rules of this collection do not allow this.')
      })

      it('keeps the generic message for a network failure, even with a filter', async () => {
        const component = await mountWithRows()
        mockListDocumentsRaw.mockImplementation(async () => {
          throw fetchError
        })
        await applyNameContains(component, 'ali')

        expect(component.text()).toContain('could not be reached')
        expect(component.text()).not.toContain('The filter could not be applied')
      })

      it('does not blame the filter when the session has expired (401)', async () => {
        const component = await mountWithRows()
        mockListDocumentsRaw.mockImplementation(async (args: { filter?: string }) => {
          if (args.filter) throw { name: 'ResponseError', response: { status: 401 } }
          return mockRawResponse(rows, '2')
        })
        await applyNameContains(component, 'ali')

        expect(component.text()).toContain('session has expired')
        expect(component.text()).not.toContain('The filter could not be applied')
      })

      it('does not blame a filter when none was in use', async () => {
        mockListDocumentsRaw.mockImplementation(async () => {
          throw fetchError
        })
        const component = await mountSuspended(withUApp(MongocampCollectionData), {
          route: '/',
          props: { collectionName: 'customers' },
        })
        await wait()

        expect(component.text()).toContain('could not be reached')
        expect(mockListDocumentsRaw).toHaveBeenCalledTimes(1)
      })

      it('"Clear filters" in the alert drops the search and every condition and reloads from page 1', async () => {
        const component = await mountWithRows()
        rejectFilteredRequests()
        await applyNameContains(component, 'ali')
        expect(component.text()).toContain('The filter could not be applied')

        await clearButtons(component).at(-1)!.trigger('click')
        await wait()

        expect(component.text()).not.toContain('The filter could not be applied')
        expect(component.text()).not.toContain('name contains ali')
        const reload = mockListDocumentsRaw.mock.calls.at(-1)![0]
        expect(reload.after).toBe('') // page 1, by cursor
        expect(reload.filter).toBeUndefined()
        expect(reload.rowsPerPage).toBe(20)
      })
    })

    it('forgets the filters, and closes the panel, when the collection changes', async () => {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse(rows, '2'))
      // a host that owns the collectionName prop, so it can be changed after mount like a router param would
      const collectionName = ref('customers')
      const Host = defineComponent({
        setup: () => () => h(UApp, () => h(MongocampCollectionData, { collectionName: collectionName.value })),
      })
      const component = await mountSuspended(Host, { route: '/' })
      await wait()
      await applyNameContains(component as never, 'ali')
      expect(component.text()).toContain('name contains ali')

      collectionName.value = 'orders'
      await wait()

      expect(component.text()).not.toContain('name contains ali')
      expect(component.text()).not.toContain('Apply filters')
      expect(mockListDocumentsRaw.mock.calls.at(-1)![0]).toMatchObject({ collectionName: 'orders', filter: undefined })
    })
  })

  describe('bulk edit', () => {
    const hex = (n: number) => n.toString(16).padStart(24, '0')
    const rows = [
      { _id: hex(1), name: 'Alice', age: 30, metaData: { createdBy: 'x' } },
      { _id: hex(2), name: 'Bob', age: 25, metaData: { createdBy: 'x' } },
      { _id: hex(3), name: 'Carol', age: 41, metaData: { createdBy: 'x' } },
    ]

    async function mountAndSelectFirstTwo(data: Record<string, unknown>[] = rows) {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse(data, String(data.length)))
      mockUpdateMany.mockImplementation(async (p: { updateRequest: { filter: { $or: unknown[] } } }) => ({ matchedCount: p.updateRequest.filter.$or.length, modifiedCount: p.updateRequest.filter.$or.length }))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      const boxes = component.findAll('[aria-label="Select row"]')
      await boxes[0]!.trigger('click')
      await boxes[1]!.trigger('click')
      await component.findAll('button').find(b => b.text() === 'Edit selected')?.trigger('click')
      await wait()
      return component
    }

    const selectByLabel = (component: Awaited<ReturnType<typeof mountAndSelectFirstTwo>>, label: string) =>
      component.findAllComponents(USelect).find(select => select.html().includes(`aria-label="${label}"`))!

    it('offers only scalar fields of the rows — never _id or the metaData object', async () => {
      const component = await mountAndSelectFirstTwo()

      const offered = (selectByLabel(component, 'Field').vm.$props as unknown as { items: { value: string }[] }).items.map(i => i.value)
      expect(offered).toEqual(['age', 'name'])
    })

    it('updates the selected documents with one updateMany over an $or of their ids, then reloads', async () => {
      const component = await mountAndSelectFirstTwo()

      selectByLabel(component, 'Field').vm.$emit('update:modelValue', 'age')
      await wait()
      await modal().find('input[aria-label="Value"]').setValue('31')
      await wait()
      await modal().findAll('button').find(b => b.text() === 'Update 2')?.trigger('click')
      await wait()

      expect(mockUpdateMany).toHaveBeenCalledTimes(1)
      expect(mockUpdateMany).toHaveBeenCalledWith({
        collectionName: 'customers',
        updateRequest: { filter: { $or: [{ _id: hex(1) }, { _id: hex(2) }] }, document: { age: 31 } },
      })
      expect(mockListDocumentsRaw).toHaveBeenCalledTimes(2)
    })

    describe('writes the field\'s real type (server field analysis)', () => {
      const typedRows = [
        { _id: hex(1), name: 'Alice', age: 30, code: 'A', big: 5, mix: 1 },
        { _id: hex(2), name: 'Bob', age: 25, code: 'B', big: 6, mix: 'x' },
      ]
      const DETAILS = [
        { path: '_id', types: [{ type: 'objectId', count: 2 }] },
        { path: 'name', types: [{ type: 'string', count: 2 }] },
        { path: 'age', types: [{ type: 'int', count: 2 }] },
        { path: 'code', types: [{ type: 'string', count: 2 }] },
        { path: 'big', types: [{ type: 'long', count: 2 }] },
        { path: 'mix', types: [{ type: 'long', count: 1 }, { type: 'string', count: 1 }] },
      ]

      async function openTyped() {
        mockGetFieldDetails.mockReset()
        mockGetFieldDetails.mockResolvedValue(DETAILS)
        const component = await mountAndSelectFirstTwo(typedRows)
        return component
      }
      const applyText = async (component: Awaited<ReturnType<typeof openTyped>>, field: string, value: string) => {
        selectByLabel(component, 'Field').vm.$emit('update:modelValue', field)
        await wait()
        await modal().find('input[aria-label="Value"]').setValue(value)
        await wait()
        await modal().findAll('button').find(b => b.text() === 'Update 2')?.trigger('click')
        await wait()
      }

      it('preselects the field\'s own type, so an int stays an int', async () => {
        const component = await openTyped()
        selectByLabel(component, 'Field').vm.$emit('update:modelValue', 'age')
        await wait()
        expect((selectByLabel(component, 'Value type').vm.$props as unknown as { modelValue: string }).modelValue).toBe('int')

        await applyText(component, 'age', '31')

        expect(mockUpdateMany.mock.calls[0]![0].updateRequest.document).toEqual({ age: { $numberInt: '31' } })
      })

      it('keeps every digit of a long', async () => {
        const component = await openTyped()
        await applyText(component, 'big', '9007199254740995')
        expect(mockUpdateMany.mock.calls[0]![0].updateRequest.document).toEqual({ big: { $numberLong: '9007199254740995' } })
      })

      it('writes text that looks like a date as text, not as a date', async () => {
        const component = await openTyped()
        await applyText(component, 'code', '2026-01-01T00:00:00.000Z')
        expect(mockUpdateMany.mock.calls[0]![0].updateRequest.document).toEqual({ code: { $string: '2026-01-01T00:00:00.000Z' } })
      })

      it('blocks a value that does not fit the type (2.5 as an int, a long as an int beyond int32)', async () => {
        const component = await openTyped()
        selectByLabel(component, 'Field').vm.$emit('update:modelValue', 'age')
        await wait()
        for (const bad of ['2.5', '3000000000', 'abc']) {
          await modal().find('input[aria-label="Value"]').setValue(bad)
          await wait()
          expect(modal().text()).toContain('Not a valid number')
          expect(modal().findAll('button').find(b => b.text() === 'Update 2')?.attributes('disabled')).toBeDefined()
        }
        expect(mockUpdateMany).not.toHaveBeenCalled()
      })

      it('says so when the field holds more than one kind of value', async () => {
        const component = await openTyped()
        selectByLabel(component, 'Field').vm.$emit('update:modelValue', 'mix')
        await wait()
        expect(modal().find('[data-test="mixed-note"]').exists()).toBe(true)
        selectByLabel(component, 'Field').vm.$emit('update:modelValue', 'age')
        await wait()
        expect(modal().find('[data-test="mixed-note"]').exists()).toBe(false)
      })

      it('without the field analysis the plain number is sent as before', async () => {
        const component = await mountAndSelectFirstTwo()
        selectByLabel(component, 'Field').vm.$emit('update:modelValue', 'age')
        await wait()
        await modal().find('input[aria-label="Value"]').setValue('31')
        await wait()
        await modal().findAll('button').find(b => b.text() === 'Update 2')?.trigger('click')
        await wait()
        expect(mockUpdateMany.mock.calls[0]![0].updateRequest.document).toEqual({ age: 31 })
      })
    })

    it('blocks an invalid value instead of sending it', async () => {
      const component = await mountAndSelectFirstTwo()

      selectByLabel(component, 'Field').vm.$emit('update:modelValue', 'age')
      await wait()
      await modal().find('input[aria-label="Value"]').setValue('abc')
      await wait()

      expect(modal().text()).toContain('Not a valid number')
      expect(modal().findAll('button').find(b => b.text() === 'Update 2')?.attributes('disabled')).toBeDefined()
      expect(mockUpdateMany).not.toHaveBeenCalled()
    })

    it('refuses ids the server cannot address, without a request, and keeps those rows selected', async () => {
      const component = await mountAndSelectFirstTwo([
        { _id: { $oid: 'doc-1' }, name: 'Alice', age: 30 },
        { _id: { $oid: 'doc-2' }, name: 'Bob', age: 25 },
      ])

      selectByLabel(component, 'Field').vm.$emit('update:modelValue', 'name')
      await wait()
      await modal().find('input[aria-label="Value"]').setValue('Zed')
      await wait()
      await modal().findAll('button').find(b => b.text() === 'Update 2')?.trigger('click')
      await wait()

      expect(mockUpdateMany).not.toHaveBeenCalled()
      expect(modal().text()).toContain('2 of 2 could not be updated: this document id cannot be updated in bulk')
      expect(component.text()).toContain('2 selected')
    })

    it('keeps the dialog open and the rows selected when the update fails, and says so', async () => {
      const component = await mountAndSelectFirstTwo()
      mockUpdateMany.mockRejectedValueOnce(new Error('server said no'))

      selectByLabel(component, 'Field').vm.$emit('update:modelValue', 'age')
      await wait()
      await modal().find('input[aria-label="Value"]').setValue('31')
      await wait()
      await modal().findAll('button').find(b => b.text() === 'Update 2')?.trigger('click')
      await wait()

      expect(modal().text()).toContain('2 of 2 could not be updated: server said no')
      expect(component.text()).toContain('2 selected')
    })

    it('does not call fewer matches a success', async () => {
      const component = await mountAndSelectFirstTwo()
      mockUpdateMany.mockResolvedValueOnce({ matchedCount: 1, modifiedCount: 1 })

      selectByLabel(component, 'Field').vm.$emit('update:modelValue', 'age')
      await wait()
      await modal().find('input[aria-label="Value"]').setValue('31')
      await wait()
      await modal().findAll('button').find(b => b.text() === 'Update 2')?.trigger('click')
      await wait()

      expect(modal().text()).toContain('only 1 of 2 selected documents were found')
    })
  })

  describe('GridFS bucket collections', () => {
    it('shows an upload button instead of insert, and a download button per row', async () => {
      mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse([{ _id: { $oid: 'file-1' }, filename: 'a.png' }], '1'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), {
        route: '/',
        props: { collectionName: 'images.files' },
      })
      await wait()

      expect(component.find('[aria-label="Insert document"]').exists()).toBe(false)
      expect(component.find('[aria-label="Upload file"]').exists()).toBe(true)
      expect(component.find('[aria-label="Download file"]').exists()).toBe(true)
    })

    it('offers no document import (a file\'s chunks must never be imported as plain documents)', async () => {
      const component = await mountSuspended(withUApp(MongocampCollectionData), {
        route: '/',
        props: { collectionName: 'images.files' },
      })
      await wait()

      expect(component.find('[aria-label="Import documents"]').exists()).toBe(false)
    })

    it('downloading a row triggers fileApi against the bucket name derived from the collection', async () => {
      mockListDocumentsRaw.mockResolvedValueOnce(mockRawResponse([{ _id: { $oid: 'file-1' }, filename: 'a.png' }], '1'))
      mockGetFileInformation.mockResolvedValueOnce({ filename: 'a.png' })
      mockGetFile.mockResolvedValueOnce(new Blob(['data']))

      const component = await mountSuspended(withUApp(MongocampCollectionData), {
        route: '/',
        props: { collectionName: 'images.files' },
      })
      await wait()

      await component.find('[aria-label="Download file"]').trigger('click')
      await wait()

      expect(mockGetFileInformation).toHaveBeenCalledWith({ bucketName: 'images', fileId: 'file-1' })
    })
  })

  describe('index this field', () => {
    const rows = [{ _id: 'doc-1', email: 'a@x.de', age: 3, metaData: { created: '2024-01-01T00:00:00.000Z' } }]

    async function mountData(collectionName = 'customers') {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse(rows, '1'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName } })
      await wait()
      return component
    }

    const indexButtons = (component: Awaited<ReturnType<typeof mountData>>) => component.findAll('button').filter(b => (b.attributes('aria-label') ?? '').startsWith('Index '))

    async function choose(component: Awaited<ReturnType<typeof mountData>>, field: string, item: string) {
      const trigger = component.find(`button[aria-label="Index ${field}"]`)
      await trigger.trigger('keydown', { key: 'Enter' })
      await wait()
      await modal().findAll('[role="menuitem"]').find(i => i.text() === item)!.trigger('click')
      await wait()
    }

    it('offers nothing to someone who is not a manager', async () => {
      const component = await mountData()

      expect(indexButtons(component)).toHaveLength(0)
    })

    it('offers it for data fields to a manager, but not for _id or metaData', async () => {
      session.isAdmin = true
      const component = await mountData()

      expect(indexButtons(component).map(b => b.attributes('aria-label')).sort()).toEqual(['Index age', 'Index email'])
    })

    it('offers nothing on a GridFS bucket collection', async () => {
      session.isAdmin = true
      const component = await mountData('images.files')

      expect(indexButtons(component)).toHaveLength(0)
    })

    it('creates an ascending index for the field and reports it with a link to the index panel', async () => {
      session.isAdmin = true
      mockCreateIndexForField.mockResolvedValueOnce({ name: 'email_1' })
      const component = await mountData()

      await choose(component, 'email', 'Create ascending index')

      expect(mockCreateIndexForField).toHaveBeenCalledWith({ collectionName: 'customers', fieldName: 'email', sortAscending: true }, { signal: expect.any(AbortSignal) })
      expect(document.body.textContent).toContain('Index email_1 on customers was created.')
      expect(document.body.querySelector('a[href="/secured/admin/collections/customers"]')).not.toBeNull()
    })

    it('creates a descending index when asked', async () => {
      session.isAdmin = true
      mockCreateIndexForField.mockResolvedValueOnce({ name: 'age_-1' })
      const component = await mountData()

      await choose(component, 'age', 'Create descending index')

      expect(mockCreateIndexForField).toHaveBeenCalledWith({ collectionName: 'customers', fieldName: 'age', sortAscending: false }, { signal: expect.any(AbortSignal) })
    })

    it('shows the server\'s refusal without its database address', async () => {
      session.isAdmin = true
      const body = { code: -1, msg: 'Command failed with error 85 (IndexOptionsConflict): \'Index already exists with a different name\' on server 10.1.2.3:27017. The full response is {}' }
      mockCreateIndexForField.mockRejectedValueOnce(Object.assign(new Error('x'), { response: new Response(JSON.stringify(body), { status: 500 }) }))
      const component = await mountData()
      const createdBefore = document.body.textContent!.match(/was created/g)?.length ?? 0

      await choose(component, 'email', 'Create ascending index')

      expect(document.body.textContent!.match(/was created/g)?.length ?? 0).toBe(createdBefore)
      expect(document.body.textContent).toContain('Could not index email')
      expect(document.body.textContent).toContain('Index already exists with a different name')
      expect(document.body.textContent).not.toContain('10.1.2.3')
    })
  })
  describe('soft delete (server 2.3)', () => {
    const SOFT = { systemFields: ['deletedAt'], softDelete: { field: 'deletedAt' } }
    const LIVE = { _id: { $oid: 'a'.repeat(24) }, name: 'Live' }
    const GONE = { _id: { $oid: 'b'.repeat(24) }, name: 'Gone', deletedAt: { $date: '2026-11-30T17:24:25.436Z' } }

    async function mountSoft(rows: unknown[] = [LIVE]) {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse(rows, String(rows.length)))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      return component
    }
    const toggle = (component: Awaited<ReturnType<typeof mountSoft>>) => component.find('[data-test="show-deleted"]')

    it('offers "Show deleted" for a soft-delete collection the user administers', async () => {
      session.isAdmin = true
      declare(SOFT)
      expect(toggle(await mountSoft()).exists()).toBe(true)
    })

    it('has no "Show deleted" without soft delete', async () => {
      session.isAdmin = true
      expect(toggle(await mountSoft()).exists()).toBe(false)
    })

    it('has no "Show deleted" without the administrate grant (the server would answer 403)', async () => {
      declare(SOFT)
      session.grants = [{ name: 'customers', read: true, write: true, administrate: false }]
      expect(toggle(await mountSoft()).exists()).toBe(false)
    })

    it('lists the deleted documents with withDeleted, from the start of the list', async () => {
      session.isAdmin = true
      declare(SOFT)
      const component = await mountSoft()
      expect(mockListDocumentsRaw.mock.calls.at(-1)![0]).not.toHaveProperty('withDeleted')

      await toggle(component).trigger('click')
      await wait()
      // the first page of a list loads by cursor from its start (`after: ''`)
      expect(mockListDocumentsRaw.mock.calls.at(-1)![0]).toMatchObject({ withDeleted: true, after: '' })
    })

    it('marks a deleted row, offers only View, and does not let it be selected', async () => {
      session.isAdmin = true
      declare(SOFT)
      const component = await mountSoft([LIVE, GONE])
      const rows = component.findAll('tbody tr')
      const goneRow = rows.find(row => row.text().includes('Gone'))!
      const liveRow = rows.find(row => row.text().includes('Live'))!

      expect(goneRow.find('[data-test="deleted-badge"]').text()).toBe('Deleted')
      expect(goneRow.find('[aria-label="Edit document"]').exists()).toBe(false)
      expect(goneRow.find('[aria-label="Delete document"]').exists()).toBe(false)
      expect(goneRow.find('[aria-label="View document"]').exists()).toBe(true)
      expect(goneRow.find('button[role="checkbox"]').attributes('disabled')).toBeDefined()
      expect(liveRow.find('[data-test="deleted-badge"]').exists()).toBe(false)
      expect(liveRow.find('[aria-label="Edit document"]').exists()).toBe(true)
    })

    it('restores a deleted row, reloads and emits changed', async () => {
      session.isAdmin = true
      declare(SOFT)
      mockRestoreDocument.mockResolvedValue({ wasAcknowledged: true, modifiedCount: 1, matchedCount: 1 })
      const component = await mountSoft([LIVE, GONE])
      const reloadsBefore = mockListDocumentsRaw.mock.calls.length
      expect(component.findAll('[aria-label="Restore document"]')).toHaveLength(1)

      await component.find('[aria-label="Restore document"]').trigger('click')
      await wait()
      expect(mockRestoreDocument.mock.calls[0]![0]).toEqual({ collectionName: 'customers', documentId: 'b'.repeat(24) })
      expect(mockListDocumentsRaw.mock.calls.length).toBeGreaterThan(reloadsBefore)
      expect(component.findComponent(MongocampCollectionData).emitted('changed')).toHaveLength(1)
    })

    it('a restore that finds nothing deleted reloads without changed', async () => {
      session.isAdmin = true
      declare(SOFT)
      mockRestoreDocument.mockRejectedValue(Object.assign(new Error('x'), { response: new Response('{}', { status: 404 }) }))
      const component = await mountSoft([GONE])
      await component.find('[aria-label="Restore document"]').trigger('click')
      await wait()
      expect(component.findComponent(MongocampCollectionData).emitted('changed')).toBeUndefined()
    })

    it('offers no restore without the write grant', async () => {
      declare(SOFT)
      session.grants = [{ name: 'customers', read: true, write: false, administrate: true }]
      const component = await mountSoft([GONE])
      expect(component.find('[data-test="deleted-badge"]').exists()).toBe(true)
      expect(component.find('[aria-label="Restore document"]').exists()).toBe(false)
    })

    it('offers History on every row of an audited collection, deleted ones too, and opens the drawer', async () => {
      session.isAdmin = true
      declare({ ...SOFT, audit: { retentionDays: 365 } })
      mockDocumentHistoryRaw.mockResolvedValue({ raw: new Response('[]'), value: () => Promise.resolve([]) })
      const component = await mountSoft([LIVE, GONE])
      expect(component.findAll('[aria-label="History"]')).toHaveLength(2)

      await component.findAll('[aria-label="History"]')[1]!.trigger('click')
      await wait()
      expect(mockDocumentHistoryRaw.mock.calls[0]![0]).toMatchObject({ collectionName: 'customers', documentId: 'b'.repeat(24) })
      expect(modal().find('.mongocamp-document-history').exists()).toBe(true)
    })

    it('offers no History without audit', async () => {
      session.isAdmin = true
      declare(SOFT)
      const component = await mountSoft([LIVE])
      expect(component.find('[aria-label="History"]').exists()).toBe(false)
    })

    it('says that a delete can be undone', async () => {
      session.isAdmin = true
      declare(SOFT)
      const component = await mountSoft()
      await component.find('[aria-label="Delete document"]').trigger('click')
      await wait()
      expect(modal().text()).toContain('moves the document to the deleted documents')
      expect(modal().text()).not.toContain('cannot be undone')
    })
  })
  describe('server row cap (PAGING_MAX_ROWS, server 2.5)', () => {
    function cappedResponse(rows: unknown[], total: number, perPage: number) {
      const headers: Record<string, string> = { 'x-pagination-count-rows': String(total), 'x-pagination-rows-per-page': String(perPage) }
      return { raw: { headers: { get: (name: string) => headers[name] ?? null } }, value: () => Promise.resolve(rows) }
    }

    it('pages with the size the server used, offers no larger size, and says why', async () => {
      const rows = Array.from({ length: 5 }, (_, i) => ({ _id: { $oid: String(i).padStart(24, 'a') }, name: `n${i}` }))
      mockListDocumentsRaw.mockResolvedValue(cappedResponse(rows, 12, 5))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()

      expect(component.find('[data-test="row-cap-note"]').text()).toBe('The server reads at most 5 documents per page.')
      const select = component.findComponent(USelect).props() as { items?: unknown, modelValue?: unknown }
      expect(select.items).toEqual([5])
      expect(select.modelValue).toBe(5)

      await component.findComponent(MongocampCollectionData).vm.$.exposed!.refresh()
      await wait()
      expect(mockListDocumentsRaw.mock.calls.at(-1)![0]).toMatchObject({ rowsPerPage: 5 })
    })

    it('server 2.6: knows the cap from the limits before a page came back smaller', async () => {
      mockCapabilities.mockResolvedValue({ serverVersion: '2.6.0', limits: { pagingMaxRows: 30 } })
      mockListDocumentsRaw.mockResolvedValue(cappedResponse([{ _id: { $oid: 'a'.repeat(24) }, name: 'x' }], 1, 20))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      expect(component.find('[data-test="row-cap-note"]').text()).toBe('The server reads at most 30 documents per page.')
      expect((component.findComponent(USelect).props() as { items?: unknown }).items).toEqual([10, 20, 30])
    })

    it('a cap above every size on offer changes nothing', async () => {
      mockCapabilities.mockResolvedValue({ serverVersion: '2.6.0', limits: { pagingMaxRows: 1000 } })
      mockListDocumentsRaw.mockResolvedValue(cappedResponse([{ _id: { $oid: 'a'.repeat(24) }, name: 'x' }], 1, 20))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      expect(component.find('[data-test="row-cap-note"]').exists()).toBe(false)
      expect((component.findComponent(USelect).props() as { items?: unknown }).items).toEqual([10, 20, 50, 100])
    })

    it('shows no note while the server reads what was asked for', async () => {
      mockListDocumentsRaw.mockResolvedValue(cappedResponse([{ _id: { $oid: 'a'.repeat(24) }, name: 'x' }], 1, 20))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      expect(component.find('[data-test="row-cap-note"]').exists()).toBe(false)
      expect((component.findComponent(USelect).props() as { items?: unknown }).items).toEqual([10, 20, 50, 100])
    })
  })

  describe('initialFilter (plan 32: lookup links)', () => {
    it('opens filtered: the first read carries the filter, the query bar shows it as one removable chip', async () => {
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers', initialFilter: 'customerId:6b0dfe9486b3e443811024ef' } })
      await wait()
      expect(mockListDocumentsRaw.mock.calls[0]![0]).toMatchObject({ filter: 'customerId:6b0dfe9486b3e443811024ef' })
      expect(component.findComponent(MongocampQueryBar).props('modelValue')).toMatchObject({ lucene: 'customerId:6b0dfe9486b3e443811024ef', matchCase: false })
    })

    it('a new filter from the page replaces the one on screen and starts at page 1; nothing is remembered', async () => {
      const Host = defineComponent({
        props: { filter: { type: String, default: 'status:open' } },
        setup: hostProps => () => h(UApp, () => h(MongocampCollectionData, { collectionName: 'customers', initialFilter: hostProps.filter })),
      })
      const component = await mountSuspended(Host, { route: '/' })
      await wait()
      await component.setProps({ filter: 'status:paid' })
      await wait()
      expect(mockListDocumentsRaw.mock.calls.at(-1)![0]).toMatchObject({ filter: 'status:paid' })
      expect(localStorage.getItem('nuxt-ui-mongocamp:collectionData:customers') ?? '').not.toContain('status')
    })
  })

  describe('references (server 2.4 expand)', () => {
    const REFS = { systemFields: [], refs: [{ field: 'customerId', collection: 'people', many: false }, { field: 'tagIds', collection: 'tags', many: true }] }
    const ORDER = { _id: { $oid: 'a'.repeat(24) }, name: 'o1', customerId: { $oid: 'c'.repeat(24) }, tagIds: [{ $oid: 'd'.repeat(24) }] }

    async function mountOrders() {
      declare(REFS)
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse([ORDER], '1'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      return component
    }

    it('hands the declared references to the query bar and sends expand with the page read only', async () => {
      const component = await mountOrders()
      const bar = component.findComponent(MongocampQueryBar)
      expect(bar.props('refs')).toEqual(['customerId', 'tagIds'])
      expect(mockListDocumentsRaw.mock.calls.at(-1)![0]).not.toHaveProperty('expand')

      bar.vm.$emit('apply', { ...emptyQueryState(), expand: ['customerId'] })
      await wait()
      expect(mockListDocumentsRaw.mock.calls.at(-1)![0]).toMatchObject({ expand: ['customerId'] })
    })

    it('offers only the references whose target the user may read (plan 35)', async () => {
      session.grants = [{ name: 'customers', read: true, write: true, administrate: false }, { name: 'tags', read: true, write: false, administrate: false }]
      const component = await mountOrders()
      expect(component.findComponent(MongocampQueryBar).props('refs')).toEqual(['tagIds'])
    })

    it('expands nothing that the projection leaves out', async () => {
      const component = await mountOrders()
      component.findComponent(MongocampQueryBar).vm.$emit('apply', { ...emptyQueryState(), projection: ['name'], expand: ['customerId'] })
      await wait()
      expect(mockListDocumentsRaw.mock.calls.at(-1)![0]).not.toHaveProperty('expand')
    })

    const ADA = { _id: { $oid: 'c'.repeat(24) }, name: 'Ada', email: 'ada@example.com' }
    async function mountExpanded(rows: unknown[]) {
      const component = await mountOrders()
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse(rows, String(rows.length)))
      component.findComponent(MongocampQueryBar).vm.$emit('apply', { ...emptyQueryState(), expand: ['customerId', 'tagIds'] })
      await wait()
      return component
    }

    it('shows an expanded reference by name and opens it in the view drawer without a request', async () => {
      const component = await mountExpanded([{ ...ORDER, customerId: ADA, tagIds: [{ _id: { $oid: 'd'.repeat(24) }, name: 'red' }, { _id: { $oid: 'e'.repeat(24) }, name: 'blue' }] }])
      const refs = component.findAll('[data-test="ref-cell"]')
      expect(refs.map(r => r.text())).toEqual(['Ada', 'red', 'blue'])
      const reads = mockGetDocumentRaw.mock.calls.length
      await refs[0]!.trigger('click')
      await wait()
      expect(modal().text()).toContain('Referenced document in people')
      expect(modal().text()).toContain('ada@example.com')
      expect(mockGetDocumentRaw.mock.calls.length).toBe(reads)
    })

    it('says when a reference cannot be read', async () => {
      const component = await mountExpanded([{ ...ORDER, customerId: null }])
      expect(component.find('[data-test="ref-unreadable"]').text()).toBe('not readable')
    })

    // plan 32: a declared ref is a picker over the target (`people`); the page and the picker share the mocked search
    const GRACE = { _id: { $oid: 'f'.repeat(24) }, name: 'Grace', email: 'grace@example.com' }
    const RED = { _id: { $oid: 'd'.repeat(24) }, name: 'red' }
    function serveTargets(pageRows: unknown[], people = [ADA, GRACE]) {
      mockListDocumentsRaw.mockImplementation(async (request: { collectionName: string, filter?: string }) => {
        if (request.collectionName === 'people') {
          const rows = people.filter(row => !request.filter?.startsWith('_id:') || request.filter.includes(row._id.$oid))
          return mockRawResponse(rows, String(rows.length))
        }
        if (request.collectionName === 'tags') return mockRawResponse([RED], '1')
        return mockRawResponse(pageRows, String(pageRows.length))
      })
    }
    async function openOrderEdit(pageRows: unknown[], people = [ADA, GRACE]) {
      const component = await mountExpanded(pageRows)
      serveTargets(pageRows, people)
      serveTyped(ORDER)
      await component.find('[aria-label="Edit document"]').trigger('click')
      await wait(400)
      return component
    }
    const picker = (component: Awaited<ReturnType<typeof mountExpanded>>, index = 0) => component.findAllComponents(USelectMenu)[index]! as unknown as VueWrapper
    type PickerProps = { modelValue?: unknown, items?: unknown, multiple?: boolean, searchTerm?: unknown }
    const pickerProps = (select: VueWrapper) => select.props() as PickerProps

    it('edits a reference with a picker over the target: the chosen document by name, the id as the value', async () => {
      const component = await openOrderEdit([{ ...ORDER, customerId: ADA }])
      const select = picker(component)
      expect(pickerProps(select).modelValue).toBe('c'.repeat(24))
      expect(pickerProps(select).items).toEqual(expect.arrayContaining([
        { value: 'c'.repeat(24), label: 'Ada', description: 'c'.repeat(24) },
        { value: 'f'.repeat(24), label: 'Grace', description: 'f'.repeat(24) },
      ]))
      // the name was looked up by id in the target, and the first choices listed without a filter
      const targetReads = mockListDocumentsRaw.mock.calls.filter(call => (call[0] as { collectionName: string }).collectionName === 'people').map(call => (call[0] as { filter?: string }).filter)
      expect(targetReads).toEqual(expect.arrayContaining([`_id:${'c'.repeat(24)}`, undefined]))
      expect(modal().text()).not.toContain('ada@example.com')
    })

    it('searches the target for what the user types, case-insensitive, after a short pause', async () => {
      const component = await openOrderEdit([{ ...ORDER, customerId: ADA }])
      mockListDocumentsRaw.mockClear()
      picker(component).vm.$emit('update:searchTerm', 'gra')
      await wait(450)
      // FUSelectMenu binds `search-term` from the node: it must hold what was typed, or the box empties after every key
      expect(pickerProps(picker(component)).searchTerm).toBe('gra')
      const search = mockListDocumentsRaw.mock.calls.find(call => (call[0] as { collectionName: string }).collectionName === 'people')![0] as Record<string, unknown>
      expect(search).toMatchObject({ filter: '(name:*gra* OR title:*gra* OR label:*gra* OR email:*gra*)', filterCaseInsensitive: true, rowsPerPage: 20 })
    })

    it('saves a picked document as an ObjectId with a partial update', async () => {
      const component = await openOrderEdit([{ ...ORDER, customerId: ADA }])
      picker(component).vm.$emit('update:modelValue', 'f'.repeat(24))
      await wait()
      await modal().find('button[type="submit"]').trigger('click')
      await wait()
      const { requestBody } = mockUpdatePartial.mock.calls[0]![0]
      expect(requestBody.customerId).toEqual({ $oid: 'f'.repeat(24) })
      expect(requestBody).not.toHaveProperty('tagIds')
    })

    it('an array reference is a multiple picker; an added id is written as an ObjectId too', async () => {
      const component = await openOrderEdit([{ ...ORDER, customerId: ADA }])
      const tags = picker(component, 1)
      expect(pickerProps(tags).multiple).toBe(true)
      expect(pickerProps(tags).modelValue).toEqual(['d'.repeat(24)])
      tags.vm.$emit('update:modelValue', ['d'.repeat(24), 'e'.repeat(24)])
      await wait()
      await modal().find('button[type="submit"]').trigger('click')
      await wait()
      expect(mockUpdatePartial.mock.calls[0]![0].requestBody.tagIds).toEqual([{ $oid: 'd'.repeat(24) }, { $oid: 'e'.repeat(24) }])
    })

    it('without a read grant on the target: the id as text, with a note, checked to be 24 hex characters', async () => {
      session.grants = [{ name: 'customers', read: true, write: true, administrate: false }, { name: 'tags', read: true, write: false, administrate: false }]
      const component = await openOrderEdit([{ ...ORDER, customerId: ADA }])
      // customerId (people: no grant) is a text input now; tagIds (tags: readable) keeps its picker
      expect(component.findAllComponents(USelectMenu)).toHaveLength(1)
      const input = findInputByLabel(modal(), 'Customer Id')
      expect((input.element as HTMLInputElement).value).toBe('c'.repeat(24))
      expect(modal().text()).toContain('you cannot search people here')
      await input.setValue('not-an-id')
      await input.trigger('blur')
      await modal().find('button[type="submit"]').trigger('click')
      await wait()
      expect(modal().text()).toContain('An id has 24 characters')
      expect(mockUpdatePartial).not.toHaveBeenCalled()
    })

    it('without a read grant: a reference every row holds stays required (the id check does not replace it)', async () => {
      session.grants = [{ name: 'customers', read: true, write: true, administrate: false }, { name: 'tags', read: true, write: false, administrate: false }]
      const component = await openOrderEdit([{ ...ORDER, customerId: ADA }])
      const input = findInputByLabel(modal(), 'Customer Id')
      await input.setValue('')
      await input.trigger('blur')
      await modal().find('button[type="submit"]').trigger('click')
      await wait()
      expect(modal().text()).toMatch(/Customer Id is required/i)
      expect(mockUpdatePartial).not.toHaveBeenCalled()
      expect(component.exists()).toBe(true)
    })

    it('an insert writes the picked document as an ObjectId (the declaration types it, there is no original)', async () => {
      const component = await mountExpanded([{ ...ORDER, customerId: ADA }])
      serveTargets([{ ...ORDER, customerId: ADA }])
      await component.find('[aria-label="Insert document"]').trigger('click')
      await wait(400)
      await findInputByLabel(modal(), 'Name').setValue('o9')
      picker(component).vm.$emit('update:modelValue', 'f'.repeat(24))
      await wait()
      await modal().find('button[type="submit"]').trigger('click')
      await wait()
      expect(mockInsert.mock.calls[0]![0].requestBody.customerId).toEqual({ $oid: 'f'.repeat(24) })
    })

    it('keeps a reference the user cannot read: its id, marked not readable, and saves nothing for it', async () => {
      // the target answers no document for the id (missing, or hidden by the owner behaviour)
      const component = await openOrderEdit([{ ...ORDER, customerId: null }], [GRACE])
      const select = picker(component)
      expect(pickerProps(select).modelValue).toBe('c'.repeat(24))
      expect(pickerProps(select).items).toEqual(expect.arrayContaining([{ value: 'c'.repeat(24), label: 'c'.repeat(24), description: 'not readable' }]))
      await findInputByLabel(modal(), 'Name').setValue('o2')
      await wait()
      await modal().find('button[type="submit"]').trigger('click')
      await wait()
      expect(mockUpdatePartial.mock.calls[0]![0].requestBody).toEqual(expect.not.objectContaining({ customerId: expect.anything() }))
    })

    it('narrows the table to the rows with one reference, AND the filter on screen (server 2.6 ref filter)', async () => {
      const component = await mountExpanded([{ ...ORDER, customerId: ADA }])
      component.findComponent(MongocampQueryBar).vm.$emit('apply', { ...emptyQueryState(), lucene: 'status:open', expand: ['customerId'] })
      await wait()
      await component.find('[data-test="ref-only"]').trigger('click')
      await wait()
      expect(mockListDocumentsRaw.mock.calls.at(-1)![0]).toMatchObject({ filter: `(status:open AND customerId:${'c'.repeat(24)})`, after: '' })
    })

    it('the drawer of a referenced document offers the same, and opens it in its own collection', async () => {
      const component = await mountExpanded([{ ...ORDER, customerId: ADA }])
      await component.find('[data-test="ref-cell"]').trigger('click')
      await wait()
      expect(modal().find('[data-test="reference-open"]').attributes('href')).toBe(`/secured/admin/collections/people/data?filter=_id%3A${'c'.repeat(24)}`)
      await modal().find('[data-test="reference-only"]').trigger('click')
      await wait()
      expect(mockListDocumentsRaw.mock.calls.at(-1)![0]).toMatchObject({ filter: `customerId:${'c'.repeat(24)}` })
    })

    it('the drawer of a row of the table has no reference actions', async () => {
      const component = await mountOrders()
      serveTyped(ORDER)
      await component.find('[aria-label="View document"]').trigger('click')
      await wait()
      expect(modal().find('[data-test="reference-actions"]').exists()).toBe(false)
    })

    it('a row of a referenced collection links to the rows that point to it (referencedBy, server 2.6)', async () => {
      declare({ systemFields: [], refs: [], referencedBy: [{ collection: 'orders', field: 'customerId', many: false }, { collection: 'secret', field: 'ownerId', many: false }] })
      session.grants = [{ name: 'customers', read: true, write: true, administrate: false }, { name: 'orders', read: true, write: false, administrate: false }]
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse([ADA], '1'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      serveTyped(ADA)
      await component.find('[aria-label="View document"]').trigger('click')
      await wait()
      const links = modal().find('[data-test="referenced-by"]').findAll('a')
      // `secret` is not readable for this user: no link
      expect(links.map(link => [link.text(), link.attributes('href')])).toEqual([
        ['orders · customerId', `/secured/admin/collections/orders/data?filter=customerId%3A${'c'.repeat(24)}`],
      ])
    })

    it('exports the page with references as ids again', async () => {
      const component = await mountExpanded([{ ...ORDER, customerId: ADA }])
      await component.find('[aria-label="Export this page"]').trigger('click')
      await wait()
      const item = Array.from(document.body.querySelectorAll('[role="menuitem"]')).find(el => el.textContent?.includes('Export page as JSON')) as HTMLElement
      item.click()
      await wait()
      const content = JSON.parse(mockDownload.mock.calls.at(-1)![1] as string) as Array<Record<string, unknown>>
      // the page export writes ids as plain text (like `_id`) — the id, never the referenced document
      expect(content[0]!.customerId).toBe('c'.repeat(24))
    })

    it('the view drawer can show a document with its references expanded (one read with expand)', async () => {
      const component = await mountOrders()
      serveTyped(ORDER)
      await component.find('[aria-label="View document"]').trigger('click')
      await wait()
      mockGetDocumentRaw.mockImplementation(async () => ({ raw: new Response(JSON.stringify({ ...ORDER, customerId: ADA })), value: () => Promise.resolve({}) }))
      await modal().find('[data-test="view-references"]').trigger('click')
      await wait()
      expect(mockGetDocumentRaw.mock.calls.at(-1)![0]).toMatchObject({ documentId: 'a'.repeat(24), extendedJson: 'relaxed', expand: ['customerId', 'tagIds'] })
      expect(modal().text()).toContain('ada@example.com')
    })

    it('the view drawer expands only readable references (plan 35)', async () => {
      session.grants = [{ name: 'customers', read: true, write: true, administrate: false }, { name: 'tags', read: true, write: false, administrate: false }]
      const component = await mountOrders()
      serveTyped(ORDER)
      await component.find('[aria-label="View document"]').trigger('click')
      await wait()
      mockGetDocumentRaw.mockImplementation(async () => ({ raw: new Response(JSON.stringify(ORDER)), value: () => Promise.resolve({}) }))
      await modal().find('[data-test="view-references"]').trigger('click')
      await wait()
      expect(mockGetDocumentRaw.mock.calls.at(-1)![0]).toMatchObject({ expand: ['tagIds'] })
    })

    it('no Show references when no target is readable', async () => {
      session.grants = [{ name: 'customers', read: true, write: true, administrate: false }]
      const component = await mountOrders()
      serveTyped(ORDER)
      await component.find('[aria-label="View document"]').trigger('click')
      await wait()
      expect(modal().find('[data-test="view-references"]').exists()).toBe(false)
    })

    it('has no references for an undeclared collection', async () => {
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse([ORDER], '1'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      expect(component.findComponent(MongocampQueryBar).props('refs')).toEqual([])
    })
  })

  // server 2.11: a reference to a file of a bucket (the server lists it among `refs` with `bucket`)
  describe('file references (server 2.11)', () => {
    const FILE_ID = 'b'.repeat(24)
    const FILE_REFS = { systemFields: [], refs: [{ field: 'avatarId', collection: 'avatars.files', bucket: 'avatars', many: false }, { field: 'customerId', collection: 'people', many: false }] }
    const PROFILE = { _id: { $oid: 'a'.repeat(24) }, name: 'p1', avatarId: { $oid: FILE_ID }, customerId: { $oid: 'c'.repeat(24) } }
    // as `expand=avatarId` answers it (phase 1 of plan 38)
    const EXPANDED_FILE = { _id: FILE_ID, filename: 'dot.bin', length: 70, chunkSize: 261120, uploadDate: { $string: '2026-12-03T20:48:53.559Z' }, metadata: {}, link: '/files/signed/x' }

    async function mountProfiles(rows: unknown[] = [PROFILE]) {
      declare(FILE_REFS)
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse(rows, String(rows.length)))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      return component
    }

    it('offers the file reference in the References menu even when the bucket grant is unknown', async () => {
      session.grants = [{ name: 'people', read: true, write: false, administrate: false }]
      const component = await mountProfiles()
      expect(component.findComponent(MongocampQueryBar).props('refs')).toEqual(['customerId', 'avatarId'])
    })

    it('shows the id of an unexpanded file and opens the preview after loading the file information', async () => {
      mockGetFileInformation.mockResolvedValueOnce({ id: FILE_ID, filename: 'avatar.bin', length: 70, chunkSize: 261120, uploadDate: new Date(), metadata: {} })
      const component = await mountProfiles()
      const cell = component.find('[data-test="file-ref-cell"]')
      expect(cell.text()).toBe(FILE_ID)
      await cell.trigger('click')
      await wait()
      expect(mockGetFileInformation).toHaveBeenCalledWith({ bucketName: 'avatars', fileId: FILE_ID })
      expect(modal().text()).toContain('avatar.bin')
    })

    it('shows an expanded file by name and opens the preview without a request', async () => {
      const component = await mountProfiles()
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse([{ ...PROFILE, avatarId: EXPANDED_FILE }], '1'))
      component.findComponent(MongocampQueryBar).vm.$emit('apply', { ...emptyQueryState(), expand: ['avatarId'] })
      await wait()
      expect(mockListDocumentsRaw.mock.calls.at(-1)![0]).toMatchObject({ expand: ['avatarId'] })
      const cell = component.find('[data-test="file-ref-cell"]')
      expect(cell.text()).toBe('dot.bin')
      await cell.trigger('click')
      await wait()
      expect(mockGetFileInformation).not.toHaveBeenCalled()
      expect(modal().text()).toContain('dot.bin')
    })

    it('says when a file cannot be read; a failed lookup opens no preview', async () => {
      const unreadable = await mountProfiles([{ ...PROFILE, avatarId: null }])
      expect(unreadable.find('[data-test="ref-unreadable"]').text()).toBe('not readable')

      mockGetFileInformation.mockRejectedValueOnce(Object.assign(new Error('Response returned an error code'), { name: 'ResponseError', response: new Response(JSON.stringify({ code: -1, msg: 'could not find file' }), { status: 404 }) }))
      const missing = await mountProfiles()
      await missing.find('[data-test="file-ref-cell"]').trigger('click')
      await wait()
      expect(modal().text()).not.toContain('Download')
    })

    it('the edit form takes a file id (24 hex) with the bucket named; the field is no reference picker and not bulk-editable', async () => {
      const component = await mountProfiles()
      serveTyped({ ...PROFILE, avatarId: { $oid: FILE_ID } })
      await component.find('[aria-label="Edit document"]').trigger('click')
      await wait()
      expect(modal().text()).toContain('The id of a file in the bucket avatars')
      expect((findInputByLabel(modal(), 'Avatar Id').element as HTMLInputElement).value).toBe(FILE_ID)
    })
  })

  // server 2.10: full-text search for a collection declared with `search` (plan 38 phase 1: relevance order, page numbers,
  // export / aggregate / filter-based bulk writes ignore `q`)
  describe('full-text search (server 2.10)', () => {
    const SEARCH = { systemFields: [], search: { fields: { name: 10, notes: 1 }, language: 'english' } }
    const ROWS = [{ _id: { $oid: 'a'.repeat(24) }, name: 'Apple pie' }, { _id: { $oid: 'b'.repeat(24) }, name: 'Banana' }]

    async function mountSearchable(declaration: Record<string, unknown> = SEARCH) {
      declare(declaration)
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse(ROWS, '40'))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers', aggregatePath: '/agg' } })
      await wait()
      return component
    }
    const search = async (component: Awaited<ReturnType<typeof mountSearchable>>, state: Partial<QueryState>) => {
      component.findComponent(MongocampQueryBar).vm.$emit('apply', { ...emptyQueryState(), ...state })
      await wait()
    }

    it('offers the search box only for a collection declared with search', async () => {
      expect((await mountSearchable()).findComponent(MongocampQueryBar).props('search')).toBe(true)
      clearNuxtState('mongocamp-declarations')
      expect((await mountSearchable({ systemFields: [] })).findComponent(MongocampQueryBar).props('search')).toBe(false)
    })

    it('sends q with no sort (relevance) and pages by number, not by cursor', async () => {
      const component = await mountSearchable()
      await search(component, { q: 'apple' })
      const request = mockListDocumentsRaw.mock.calls.at(-1)![0]
      expect(request).toMatchObject({ q: 'apple', page: 1 })
      expect(request.sort).toBeUndefined()
      expect(request).not.toHaveProperty('after')
    })

    it('a sort overrides the relevance order (with _id as tie-breaker)', async () => {
      const component = await mountSearchable()
      await search(component, { q: 'apple', sort: ['name'] })
      expect(mockListDocumentsRaw.mock.calls.at(-1)![0]).toMatchObject({ q: 'apple', sort: ['name', '_id'], page: 1 })
    })

    it('a q left in a query of an undeclared collection is not sent', async () => {
      const component = await mountSearchable({ systemFields: [] })
      await search(component, { q: 'apple' })
      expect(mockListDocumentsRaw.mock.calls.at(-1)![0]).not.toHaveProperty('q')
    })

    it('turns off export all, the aggregate link and the chart while searching (the server would ignore q)', async () => {
      const component = await mountSearchable()
      expect(component.find('[data-test="aggregate-link"]').attributes('aria-disabled') ?? component.find('[data-test="aggregate-link"]').attributes('disabled')).toBeUndefined()
      await search(component, { q: 'apple' })
      const link = component.find('[data-test="aggregate-link"]')
      expect(link.attributes('aria-disabled') ?? link.attributes('disabled')).toBeDefined()
      expect(link.attributes('title')).toBe('Not with a full-text search: the server would ignore it here.')
      const exportMenu = component.findAllComponents({ name: 'UDropdownMenu' }).map(m => m.props('items') as Array<{ label: string, disabled?: boolean }>).find(items => items.some(i => i.label === 'Export all matching…'))
      expect(exportMenu?.find(i => i.label === 'Export all matching…')?.disabled).toBe(true)
      expect(component.findComponent(MongocampBulkDelete).props('total')).toBeUndefined()
    })
  })

  // server 2.10: declared views run in a dialog (MongocampCollectionView)
  describe('declared views (server 2.10)', () => {
    it('offers a Views button only when the collection declares views, opening the view runner', async () => {
      declare({ systemFields: [] })
      const plain = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      expect(plain.find('[data-test="views-button"]').exists()).toBe(false)

      clearNuxtState('mongocamp-declarations')
      declare({ systemFields: [], views: [{ name: 'totals', hasParams: false }] })
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      await component.find('[data-test="views-button"]').trigger('click')
      await wait()
      expect(modal().find('.mongocamp-collection-view').exists()).toBe(true)
      expect(modal().text()).toContain('Views of customers')
    })
  })

  // server 2.11: drafts — readers see the published state, editors may list the working copies (plan 38 phase 1 answers)
  describe('drafts (server 2.11)', () => {
    const DRAFTS = { systemFields: ['_status', '_draft', '_draftReplace', 'publishedAt', 'publishedBy'], drafts: { readers: { kind: 'all' } } }
    const PUBLISHED = { _id: { $oid: 'a'.repeat(24) }, name: 'd1', qty: 1, _status: 'published', publishedAt: { $date: '2026-12-03T20:48:53.271Z' }, publishedBy: 'ann' }
    const CHANGED = { _id: { $oid: 'b'.repeat(24) }, _status: 'published', _draft: { name: 'd2', qty: 3 }, _draftReplace: true, name: 'd2', qty: 3 }
    const DRAFT = { _id: { $oid: 'c'.repeat(24) }, name: 'd3', qty: 1, _status: 'draft' }

    async function mountDrafts(rows: unknown[] = [PUBLISHED]) {
      declare(DRAFTS)
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse(rows, String(rows.length)))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      return component
    }
    const toggleDrafts = async (component: Awaited<ReturnType<typeof mountDrafts>>) => {
      await component.find('[data-test="show-drafts"]').trigger('click')
      await wait()
    }

    it('offers Drafts to a writer; it is off at first', async () => {
      const writer = await mountDrafts()
      expect(writer.find('[data-test="show-drafts"]').exists()).toBe(true)
      expect(mockListDocumentsRaw.mock.calls.at(-1)![0]).not.toHaveProperty('drafts')
    })

    it('offers no Drafts to a reader without the write grant', async () => {
      session.grants = [{ name: 'customers', read: true, write: false, administrate: false }]
      const reader = await mountDrafts()
      expect(reader.find('[data-test="show-drafts"]').exists()).toBe(false)
    })

    it('Drafts lists the working copies: drafts=true from page 1, a badge per state, no _draft column', async () => {
      const component = await mountDrafts()
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse([PUBLISHED, CHANGED, DRAFT], '3'))
      await toggleDrafts(component)
      expect(mockListDocumentsRaw.mock.calls.at(-1)![0]).toMatchObject({ drafts: true, page: undefined })
      expect(component.findAll('[data-test="draft-state"]').map(b => b.text())).toEqual(['Published', 'Unpublished changes', 'Draft'])
      expect(component.findAll('th').map(th => th.text())).not.toContain('_draft')
      expect(component.findAll('th').some(th => th.text().includes('_draftReplace'))).toBe(false)
    })

    it('the edit form starts from the working copy (drafts=true) without its bookkeeping', async () => {
      const component = await mountDrafts()
      serveTyped({ ...PUBLISHED, qty: { $numberInt: '2' }, _draft: { qty: 2 } })
      await component.find('[aria-label="Edit document"]').trigger('click')
      await wait()
      expect(mockGetDocumentRaw).toHaveBeenCalledWith({ collectionName: 'customers', documentId: 'a'.repeat(24), extendedJson: 'canonical', drafts: true })
      expect((findInputByLabel(modal(), 'Qty').element as HTMLInputElement).value).toBe('2')
      expect(modal().findAll('label').some(label => label.text().startsWith('Draft'))).toBe(false)
    })

    it('says a new document is a draft while Drafts is off', async () => {
      mockInsert.mockResolvedValue({ insertedIds: ['d'.repeat(24)] })
      const component = await mountDrafts()
      await component.find('[aria-label="Insert document"]').trigger('click')
      await wait()
      await findInputByLabel(modal(), 'Name').setValue('new one')
      await wait(200)
      await modal().find('form').trigger('submit')
      await wait(200)
      expect(mockInsert).toHaveBeenCalled()
      expect(document.body.textContent).toContain('Saved as a draft')
    })

    it('turns off export all, the aggregate link and select-all-matching while drafts are shown', async () => {
      const component = await mountDrafts()
      await toggleDrafts(component)
      const exportMenu = component.findAllComponents({ name: 'UDropdownMenu' }).map(m => m.props('items') as Array<{ label: string, disabled?: boolean }>).find(items => items.some(i => i.label === 'Export all matching…'))
      expect(exportMenu?.find(i => i.label === 'Export all matching…')?.disabled).toBe(true)
      expect(component.findComponent(MongocampBulkDelete).props('total')).toBeUndefined()
    })
  })

  // server 2.11: publish / unpublish / discard per row (the drafts menu)
  describe('drafts workflow (server 2.11)', () => {
    const DRAFTS = { systemFields: ['_status', '_draft', '_draftReplace', 'publishedAt', 'publishedBy'], drafts: { readers: { kind: 'all' } }, audit: { retentionDays: 365 } }
    const PUBLISHED = { _id: { $oid: 'a'.repeat(24) }, name: 'd1', _status: 'published' }
    const DRAFT = { _id: { $oid: 'c'.repeat(24) }, name: 'd3', _status: 'draft' }

    async function mountRows(rows: unknown[]) {
      declare(DRAFTS)
      mockListDocumentsRaw.mockResolvedValue(mockRawResponse(rows, String(rows.length)))
      const component = await mountSuspended(withUApp(MongocampCollectionData), { route: '/', props: { collectionName: 'customers' } })
      await wait()
      return component
    }
    // the items of the drafts menu of the n-th row
    const menuItems = (component: Awaited<ReturnType<typeof mountRows>>, index = 0) => {
      const menus = component.findAllComponents({ name: 'UDropdownMenu' }).filter(m => m.find('[data-test="draft-actions"]').exists())
      return (menus[index]?.props('items') ?? []) as Array<{ label: string, onSelect: () => void }>
    }

    it('a draft can be published; a published document can publish changes, discard them or be unpublished', async () => {
      const component = await mountRows([DRAFT, PUBLISHED])
      expect(menuItems(component, 0).map(i => i.label)).toEqual(['Publish'])
      expect(menuItems(component, 1).map(i => i.label)).toEqual(['Publish changes', 'Discard changes', 'Unpublish'])
    })

    it('publishes without a confirmation, reloads and emits changed', async () => {
      mockPublish.mockResolvedValue({ modifiedCount: 1 })
      const component = await mountRows([DRAFT])
      const reads = mockListDocumentsRaw.mock.calls.length
      menuItems(component)[0]!.onSelect()
      await wait()
      expect(mockPublish).toHaveBeenCalledWith({ collectionName: 'customers', documentId: 'c'.repeat(24) }, expect.anything())
      expect(mockListDocumentsRaw.mock.calls.length).toBeGreaterThan(reads)
      expect(component.findComponent(MongocampCollectionData).emitted('changed')).toHaveLength(1)
    })

    it('unpublish asks first; cancel sends nothing', async () => {
      mockUnpublish.mockResolvedValue({ modifiedCount: 1 })
      const component = await mountRows([PUBLISHED])
      menuItems(component).find(i => i.label === 'Unpublish')!.onSelect()
      await wait()
      expect(modal().find('[data-test="draft-confirm"]').text()).toContain('Readers will no longer see this document')
      expect(mockUnpublish).not.toHaveBeenCalled()
      await modal().find('[data-test="draft-confirm-button"]').trigger('click')
      await wait()
      expect(mockUnpublish).toHaveBeenCalledWith({ collectionName: 'customers', documentId: 'a'.repeat(24) }, expect.anything())
    })

    it('discarding when there is nothing pending (400) says so instead of failing', async () => {
      mockDiscardDraft.mockRejectedValue(Object.assign(new Error('Response returned an error code'), { name: 'ResponseError', response: new Response(JSON.stringify({ code: -1, msg: 'the document has no changes to discard' }), { status: 400 }) }))
      const component = await mountRows([PUBLISHED])
      menuItems(component).find(i => i.label === 'Discard changes')!.onSelect()
      await wait()
      await modal().find('[data-test="draft-confirm-button"]').trigger('click')
      await wait()
      expect(mockDiscardDraft).toHaveBeenCalled()
      expect(document.body.textContent).toContain('There are no unpublished changes to discard')
      expect(component.findComponent(MongocampCollectionData).emitted('changed')).toBeUndefined()
    })

    it('a reader gets no drafts menu', async () => {
      session.grants = [{ name: 'customers', read: true, write: false, administrate: false }]
      const component = await mountRows([PUBLISHED])
      expect(component.find('[data-test="draft-actions"]').exists()).toBe(false)
    })
  })
})
