import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h } from 'vue'
import { enableAutoUnmount } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { clearNuxtState } from '#imports'
import { UApp } from '#components'
import MongocampCollectionView from '../../src/runtime/components/MongocampCollectionView.vue'

enableAutoUnmount(afterEach)

const mockRunViewRaw = vi.fn()
const mockGetDeclarationRaw = vi.fn()

mockNuxtImport('useMongocampApi', () => () => ({
  collectionApi: { runViewRaw: mockRunViewRaw, getCollectionDeclarationRaw: mockGetDeclarationRaw },
}))

function wait(ms = 50) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

// as server 2.11 answers them (plan 38 phase 1)
const DECLARATION = { name: 'orders', database: 'db', validation: 'warn', systemFields: [], protectedFields: [], indexes: [], refs: [], referencedBy: [], views: [{ name: 'byStatus', hasParams: true, description: 'Documents of one status' }, { name: 'totals', hasParams: false }] }
const answer = (rows: unknown[], total: number, page = 1) => ({ raw: new Response(JSON.stringify(rows), { headers: { 'x-pagination-count-rows': String(total), 'x-pagination-current-page': String(page) } }) })
const refused = () => Object.assign(new Error('Response returned an error code'), {
  name: 'ResponseError',
  response: new Response(JSON.stringify({ code: 4010, msg: 'the parameters of the view byStatus are not valid', issues: [{ path: 'status', message: 'is required' }] }), { status: 400 }),
})

async function mountView(props: Record<string, unknown> = {}) {
  const component = await mountSuspended(defineComponent({
    setup: () => () => h(UApp, () => h(MongocampCollectionView, { collectionName: 'orders', ...props })),
  }), { route: '/' })
  await wait()
  return component
}

beforeEach(() => {
  vi.clearAllMocks()
  clearNuxtState('mongocamp-declarations')
  mockGetDeclarationRaw.mockImplementation(async () => ({ raw: new Response(JSON.stringify(DECLARATION)) }))
  mockRunViewRaw.mockImplementation(async () => answer([{ _id: { $oid: 'a'.repeat(24) }, name: 'v1', qty: 2 }], 2))
})

describe('MongocampCollectionView', () => {
  it('starts on the first view, shows its description and a parameter box; nothing runs before Run', async () => {
    const component = await mountView()
    expect(component.find('.mongocamp-collection-view').exists()).toBe(true)
    expect(component.find('[data-test="view-description"]').text()).toBe('Documents of one status')
    expect(component.find('[data-test="view-params"]').exists()).toBe(true)
    expect(mockRunViewRaw).not.toHaveBeenCalled()
  })

  it('runs the view with the parameters and shows the rows, the count and paging', async () => {
    const component = await mountView()
    await component.find('[data-test="view-params"]').setValue('{ "status": "open" }')
    await component.find('[data-test="view-run"]').trigger('click')
    await wait()
    expect(mockRunViewRaw.mock.calls[0]![0]).toMatchObject({ collectionName: 'orders', viewName: 'byStatus', viewRequest: { params: { status: 'open' } }, page: 1, rowsPerPage: 20, extendedJson: 'relaxed' })
    expect(component.find('[data-test="view-count"]').text()).toContain('2')
    expect(component.find('[data-mongocamp-part="table"]').text()).toContain('v1')
    expect(component.find('[data-mongocamp-part="table"]').text()).toContain('a'.repeat(24))
  })

  it('refuses parameters that are no JSON object before sending', async () => {
    const component = await mountView()
    await component.find('[data-test="view-params"]').setValue('[1, 2]')
    await component.find('[data-test="view-run"]').trigger('click')
    await wait()
    expect(mockRunViewRaw).not.toHaveBeenCalled()
    expect(component.text()).toContain('The parameters must be one JSON object.')
  })

  it('names the fields the server refuses (400, code 4010)', async () => {
    mockRunViewRaw.mockRejectedValueOnce(refused())
    const component = await mountView()
    await component.find('[data-test="view-run"]').trigger('click')
    await wait(100)
    expect(component.text()).toContain('The view does not accept these parameters: status: is required')
    expect(component.text()).not.toContain('The view could not run')
  })

  it('a view without parameters sends none and has no parameter box', async () => {
    const component = await mountView({ view: 'totals' })
    expect(component.find('[data-test="view-params"]').exists()).toBe(false)
    await component.find('[data-test="view-run"]').trigger('click')
    await wait()
    expect(mockRunViewRaw.mock.calls[0]![0]).toMatchObject({ viewName: 'totals', viewRequest: { params: {} } })
  })

  it('says so when the collection declares no views (or is not declared)', async () => {
    mockGetDeclarationRaw.mockImplementation(async () => ({ raw: new Response(JSON.stringify({ ...DECLARATION, views: [] })) }))
    const component = await mountView()
    expect(component.find('[data-mongocamp-part="empty"]').text()).toContain('This collection declares no views.')
    expect(component.find('[data-test="view-run"]').exists()).toBe(false)
  })

  it('shows other failures in the error alert', async () => {
    mockRunViewRaw.mockRejectedValueOnce(Object.assign(new Error('Response returned an error code'), { name: 'ResponseError', response: new Response(JSON.stringify({ code: -1, msg: 'the collection orders has no view gone' }), { status: 404 }) }))
    const component = await mountView({ view: 'totals' })
    await component.find('[data-test="view-run"]').trigger('click')
    await wait(100)
    expect(component.text()).toContain('The view could not run')
    expect(component.text()).toContain('has no view gone')
  })
})
