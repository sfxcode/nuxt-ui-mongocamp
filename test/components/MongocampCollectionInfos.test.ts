import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import { DOMWrapper, enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { UApp, USelect } from '#components'
import { clearNuxtState } from '#imports'
import MongocampCollectionInfos from '../../src/runtime/components/MongocampCollectionInfos.vue'

enableAutoUnmount(afterEach)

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

const mockGetCollectionInformation = vi.fn()
const mockListDocuments = vi.fn()
const mockListIndices = vi.fn()
const mockAggregateRaw = vi.fn()
// the index panel asks for `$indexStats` through the same `aggregateRaw`; it has its own mock so the statistics tests
// below keep counting only their own sampling calls
const mockIndexStats = vi.fn()
const isIndexStatsCall = (request: { mongoAggregateRequest?: { pipeline?: Array<{ stage?: string }> } }) =>
  request.mongoAggregateRequest?.pipeline?.[0]?.stage === '$indexStats'
const mockGetJsonSchema = vi.fn()
const mockGetSuggestedValidator = vi.fn()
const mockGetSchemaAnalysis = vi.fn()
// server 2.3: by default no collection is declared (404)
const mockGetDeclarationRaw = vi.fn()
const notFoundError = () => Object.assign(new Error('Response returned an error code'), { response: new Response('{}', { status: 404 }) })
const mockDownload = vi.hoisted(() => vi.fn())

vi.mock('../../src/runtime/utils/exportRows', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/runtime/utils/exportRows')>(),
  downloadTextFile: mockDownload,
}))

mockNuxtImport('useMongocampApi', () => {
  return () => ({
    collectionApi: { getCollectionInformation: mockGetCollectionInformation, aggregateRaw: (request: Parameters<typeof isIndexStatsCall>[0], init?: unknown) => (isIndexStatsCall(request) ? mockIndexStats(request, init) : mockAggregateRaw(request, init)), getJsonSchema: mockGetJsonSchema, getSchemaAnalysis: mockGetSchemaAnalysis, getSuggestedValidator: mockGetSuggestedValidator, getCollectionDeclarationRaw: mockGetDeclarationRaw },
    documentApi: { listDocuments: mockListDocuments },
    indexApi: { indexDetails: mockListIndices },
  })
})

function rawResponse(rows: unknown) {
  return { raw: { headers: { get: () => null } }, value: () => Promise.resolve(rows) }
}

beforeEach(() => {
  vi.clearAllMocks()
  clearNuxtState('mongocamp-declarations')
  mockGetDeclarationRaw.mockReset()
  mockGetDeclarationRaw.mockRejectedValue(notFoundError())
  mockGetCollectionInformation.mockResolvedValue({ count: 1000, size: 2048, storageSize: 4096, avgObjSize: 20, nindexes: 1, totalIndexSize: 1024, indexSizes: {} })
  mockListDocuments.mockResolvedValue([{ _id: 'a', name: 'x' }])
  mockListIndices.mockResolvedValue([])
  mockAggregateRaw.mockResolvedValue(rawResponse([]))
  mockIndexStats.mockResolvedValue(rawResponse([]))
  mockGetSuggestedValidator.mockResolvedValue({ validator: { $jsonSchema: { bsonType: 'object', required: ['name'], properties: { name: { bsonType: 'string' } } } }, count: 1000, sample: 1000, warnings: ['age has several types'] })
  mockGetJsonSchema.mockResolvedValue({ $schema: 'http://json-schema.org/draft-07/schema#', $ref: '#/definitions/people', definitions: { people: { type: 'object' } } })
})

async function mountInfos() {
  const component = await mountSuspended(withUApp(MongocampCollectionInfos), { route: '/', props: { collectionName: 'people' } })
  await wait()
  return component
}

type Mounted = Awaited<ReturnType<typeof mountInfos>>

// the statistics are the last table on the page (the schema and index tables come first)
const statsRows = (component: Mounted) => component.findAll('table').filter(t => !t.attributes('data-test'))!.at(-1)!.findAll('tbody tr')

const analyzeButton = (component: Mounted) => component.findAll('button').find(b => b.text() === 'Analyze fields')!

const sample = [
  { _id: 'a1', name: 'Ann', status: 'active', born: '1990-01-01T00:00:00Z', address: { city: 'Paris' } },
  { _id: 'a2', name: 'Bob', status: 'active', born: '1985-05-05T00:00:00Z', address: { city: 'Rome' } },
  { _id: 'a3', name: 'Cy', status: 'inactive', born: null },
  { _id: 'a4', name: 'Di', status: 'active' },
]

describe('MongocampCollectionInfos — declared collection (server 2.3)', () => {
  // recorded from server 2.5.0 (2026-11-30), every behaviour of the playground's `orders`
  const ORDERS = {
    name: 'people',
    database: 'db',
    validation: 'warn',
    systemFields: ['createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'owner', 'deletedAt', '_v'],
    protectedFields: ['approved'],
    indexes: [],
    refs: [],
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt', createdBy: 'createdBy', updatedBy: 'updatedBy' },
    owner: { field: 'owner', read: 'all' },
    softDelete: { field: 'deletedAt', purgeAfterDays: 30 },
    versioned: { mode: 'counter', field: '_v', required: true },
    audit: { retentionDays: 365 },
  }
  const card = (component: Mounted) => component.find('[data-test="declaration-card"]')

  it('shows the validation mode, one row per behaviour, and the server-owned fields', async () => {
    mockGetDeclarationRaw.mockResolvedValue({ raw: new Response(JSON.stringify(ORDERS)) })
    const component = await mountInfos()

    expect(mockGetDeclarationRaw.mock.calls[0]![0]).toEqual({ collectionName: 'people' })
    expect(card(component).find('[data-test="declaration-validation"]').text()).toBe('Validation: warn')
    const rows = card(component).findAll('dt').map(dt => `${dt.text()} = ${dt.element.nextElementSibling?.textContent?.trim()}`)
    expect(rows).toEqual([
      'Timestamps = createdAt, updatedAt, createdBy, updatedBy',
      'Owner = Field owner, reads: everyone with the read grant',
      'Soft delete = Field deletedAt, removed for good after 30 days',
      'Versioned = Counter in _v · every change must send it',
      'Audit history = Kept 365 days',
    ])
    expect(card(component).find('[data-test="declaration-systemFields"]').text()).toContain('deletedAt')
    expect(card(component).find('[data-test="declaration-protectedFields"]').text()).toContain('approved')
  })

  it('says what an administrator\'s writes may keep (server 2.7/2.8 preserve flags)', async () => {
    mockGetDeclarationRaw.mockResolvedValue({ raw: new Response(JSON.stringify({
      ...ORDERS,
      timestamps: { ...ORDERS.timestamps, preserveOnInsert: true, preserveOnUpdate: true },
      owner: { field: 'owner', read: 'all', preserveOnInsert: true },
    })) })
    const component = await mountInfos()
    const rows = card(component).findAll('dt').map(dt => `${dt.text()} = ${dt.element.nextElementSibling?.textContent?.trim()}`)
    expect(rows.slice(0, 2)).toEqual([
      'Timestamps = createdAt, updatedAt, createdBy, updatedBy · an administrator\'s insert keeps the values it sends · an administrator\'s update keeps updatedAt, updatedBy when asked',
      'Owner = Field owner, reads: everyone with the read grant · an administrator\'s insert keeps the owner it sends',
    ])
  })

  it('lists the declared indexes and links each reference to its target (server 2.4)', async () => {
    mockGetDeclarationRaw.mockResolvedValue({ raw: new Response(JSON.stringify({
      ...ORDERS,
      indexes: [{ name: 'mongocamp_idx_customerId_1_number_-1', key: { customerId: 1, number: -1 }, unique: false }, { name: 'mongocamp_idx_number_1', key: { number: 1 }, unique: true }],
      refs: [{ field: 'customerId', collection: 'customers' }, { field: 'tagIds', collection: 'shop:tags' }],
    })) })
    const component = await mountInfos()
    expect(card(component).find('[data-test="declaration-indexes"]').text()).toContain('customerId ↑, number ↓')
    expect(card(component).find('[data-test="declaration-indexes"]').text()).toContain('number ↑ · unique')
    const links = card(component).find('[data-test="declaration-refs"]').findAll('a')
    expect(links.map(link => [link.text(), link.attributes('href')])).toEqual([
      ['customers', '/secured/admin/collections/customers'],
      ['shop:tags', '/secured/admin/collections/shop%3Atags'],
    ])
  })

  it('server 2.6: names who references the collection, and labels indexes with sparse, origin and partial filter', async () => {
    mockGetDeclarationRaw.mockResolvedValue({ raw: new Response(JSON.stringify({
      ...ORDERS,
      indexes: [
        { name: 'mongocamp_idx_number_1', key: { number: 1 }, unique: true, sparse: false, origin: 'declaration', partialFilterExpression: { deletedAt: null }, partialFilterFrom: 'softDelete' },
        { name: 'mongocamp_idx_createdBy_1', key: { createdBy: 1 }, unique: false, sparse: false, origin: 'owner' },
        { name: 'mongocamp_idx_email_1', key: { email: 1 }, unique: true, sparse: true, origin: 'declaration' },
      ],
      referencedBy: [{ collection: 'invoices', database: 'db', field: 'orderId', many: false }],
    })) })
    const component = await mountInfos()
    const indexes = card(component).find('[data-test="declaration-indexes"]').text()
    expect(indexes).toContain('number ↑ · unique · partial: softDelete')
    expect(indexes).toContain('createdBy ↑ · owner')
    expect(indexes).toContain('email ↑ · unique · sparse')
    const by = card(component).find('[data-test="declaration-referenced-by"]')
    expect(by.text()).toContain('invoices.orderId')
    expect(by.find('a').attributes('href')).toBe('/secured/admin/collections/invoices')
  })

  // answers as server 2.11 sent them in phase 1 (brain/project/mongocamp-server-2-11-behavior.md)
  it('server 2.10/2.11: rows for search, tenant, access rules and drafts; views and file references', async () => {
    mockGetDeclarationRaw.mockResolvedValue({ raw: new Response(JSON.stringify({
      name: 'people',
      database: 'db',
      validation: 'warn',
      systemFields: ['tenantId', '_status', '_draft', '_draftReplace', 'publishedAt', 'publishedBy'],
      protectedFields: [],
      indexes: [{ name: 'mongocamp_idx_search', key: { title: 'text', body: 'text' }, unique: false, sparse: false, origin: 'search' }],
      refs: [{ field: 'avatarId', collection: 'avatars.files', bucket: 'avatars', many: false }, { field: 'customerId', collection: 'customers', many: false }],
      referencedBy: [],
      search: { fields: { title: 10, body: 1 }, language: 'english' },
      tenant: { field: 'tenantId', adminBypass: true },
      access: { read: { kind: 'all' }, create: { kind: 'roles', roles: ['editor', 'admin'] }, update: { kind: 'custom' }, delete: { kind: 'none' }, adminBypass: false },
      drafts: { readers: { kind: 'roles', roles: ['reviewer'] } },
      embedding: { from: ['title', 'body'], field: 'embedding', dimensions: 3, readable: false },
      views: [{ name: 'byStatus', hasParams: true, description: 'Documents of one status' }, { name: 'totals', hasParams: false }],
    })) })
    const component = await mountInfos()
    const row = (key: string) => {
      const term = card(component).find(`[data-test="behaviour-${key}"]`)
      return `${term.text()} ${term.element.nextElementSibling?.textContent?.trim()}`
    }
    expect(row('search')).toBe('Full-text search title (10), body (1) · language english')
    expect(row('tenant')).toBe('Tenants Field tenantId · administrators are not limited')
    expect(row('access')).toBe('Access rules read: everyone with the grant · create: roles editor, admin · update: a rule of the server · delete: nobody · administrators too')
    expect(row('drafts')).toBe('Drafts Changes wait for publishing · working copies for writers, readers: roles reviewer')
    expect(row('embedding')).toBe('Embeddings Vector of title, body in embedding · 3 dimensions · not in reads')
    expect(card(component).find('[data-test="declaration-indexes"]').text()).toContain('title text, body text · search')

    const views = card(component).find('[data-test="declaration-views"]')
    expect(views.findAll('span.font-mono').map(view => view.text())).toEqual(['byStatus(…)', 'totals'])
    expect(views.findAll('span.font-mono')[0]!.attributes('title')).toBe('Documents of one status')

    // a file reference links to the bucket, and is not listed with the document references
    const files = card(component).find('[data-test="declaration-file-refs"]')
    expect(files.text()).toContain('avatarId →')
    expect(files.find('a').attributes('href')).toBe('/secured/admin/buckets/avatars')
    const refs = card(component).find('[data-test="declaration-refs"]').text()
    expect(refs).toContain('customerId')
    expect(refs).not.toContain('avatarId')
  })

  it('says so when a declaration switches no behaviour on', async () => {
    mockGetDeclarationRaw.mockResolvedValue({ raw: new Response(JSON.stringify({ name: 'people', validation: 'error', systemFields: [], protectedFields: [] })) })
    const component = await mountInfos()
    expect(card(component).find('[data-test="declaration-validation"]').text()).toBe('Validation: error')
    expect(card(component).text()).toContain('No behaviours switched on.')
    expect(card(component).find('[data-test="declaration-systemFields"]').exists()).toBe(false)
  })

  it('shows no card and no error for a collection that is not declared (404) or when the request fails', async () => {
    const undeclared = await mountInfos()
    expect(card(undeclared).exists()).toBe(false)
    expect(undeclared.text()).not.toContain('Could not load')

    clearNuxtState('mongocamp-declarations')
    mockGetDeclarationRaw.mockRejectedValue(new TypeError('fetch failed'))
    const failed = await mountInfos()
    expect(card(failed).exists()).toBe(false)
  })

  it('hideDeclaration hides the card; hideHistory the history (the index list still reads the declaration, once)', async () => {
    mockGetDeclarationRaw.mockResolvedValue({ raw: new Response(JSON.stringify(ORDERS)) })
    const cardOnly = await mountSuspended(withUApp(MongocampCollectionInfos), { route: '/', props: { collectionName: 'people', hideDeclaration: true } })
    await wait()
    expect(card(cardOnly).exists()).toBe(false)
    expect(cardOnly.find('.mongocamp-collection-history').exists()).toBe(true)

    mockGetDeclarationRaw.mockClear()
    clearNuxtState('mongocamp-declarations')
    const both = await mountSuspended(withUApp(MongocampCollectionInfos), { route: '/', props: { collectionName: 'people', hideDeclaration: true, hideHistory: true } })
    await wait()
    expect(mockGetDeclarationRaw).toHaveBeenCalledTimes(1)
    expect(card(both).exists()).toBe(false)
    expect(both.find('.mongocamp-collection-history').exists()).toBe(false)
  })

  it('shows the history card only for an audited collection', async () => {
    mockGetDeclarationRaw.mockResolvedValue({ raw: new Response(JSON.stringify({ ...ORDERS, audit: undefined })) })
    const component = await mountInfos()
    expect(component.find('.mongocamp-collection-history').exists()).toBe(false)
  })
})

describe('MongocampCollectionInfos — a collection that does not exist', () => {
  it('shows an error alert with the server\'s message instead of an empty page (server 2.0: 404)', async () => {
    mockGetCollectionInformation.mockRejectedValueOnce(Object.assign(new Error('Response returned an error code'), {
      name: 'ResponseError',
      response: new Response(JSON.stringify({ code: -1, msg: 'the collection people does not exist' }), { status: 404 }),
    }))
    const component = await mountInfos()
    await wait()

    expect(component.text()).toContain('Could not load people')
    expect(component.text()).toContain('the collection people does not exist')
  })
})

describe('MongocampCollectionInfos — page contract', () => {
  it('exposes refresh(), which asks for the numbers, the sample and the indexes again', async () => {
    const exposed: { current: { refresh?: () => Promise<unknown> } | null } = { current: null }
    await mountSuspended(defineComponent({
      setup: () => () => h(UApp, () => h(MongocampCollectionInfos, { collectionName: 'people', ref: (el: unknown) => { exposed.current = el as typeof exposed.current } })),
    }), { route: '/' })
    await wait()
    const before = { info: mockGetCollectionInformation.mock.calls.length, docs: mockListDocuments.mock.calls.length, indexes: mockListIndices.mock.calls.length }

    await exposed.current!.refresh!()
    await wait()

    expect(mockGetCollectionInformation.mock.calls.length).toBeGreaterThan(before.info)
    expect(mockListDocuments.mock.calls.length).toBe(before.docs + 1)
    expect(mockListDocuments.mock.calls.at(-1)![0]).toMatchObject({ collectionName: 'people', extendedJson: 'relaxed', count: 'none' })
    expect(mockListIndices.mock.calls.length).toBeGreaterThan(before.indexes)
  })
})

describe('MongocampCollectionInfos — field statistics', () => {
  it('offers the statistics on demand and does not sample anything until asked', async () => {
    const component = await mountInfos()

    expect(component.text()).toContain('Field statistics')
    expect(component.text()).toContain('from a random sample of documents')
    expect(mockAggregateRaw).not.toHaveBeenCalled()
  })

  it('samples with $sample at the chosen size in one page — never through the server\'s schema analysis', async () => {
    mockAggregateRaw.mockResolvedValue(rawResponse(sample))
    const component = await mountInfos()

    component.findAllComponents(USelect).find(s => s.html().includes('aria-label="Sample size"'))!.vm.$emit('update:modelValue', 100)
    await wait()
    await analyzeButton(component).trigger('click')
    await wait()

    expect(mockAggregateRaw).toHaveBeenCalledTimes(1)
    expect(mockAggregateRaw.mock.calls[0]![0]).toMatchObject({
      collectionName: 'people',
      mongoAggregateRequest: { pipeline: [{ stage: '$sample', value: { size: 100 } }], allowDiskUse: false },
      rowsPerPage: 100,
      page: 1,
    })
  })

  it('charts how often each field is present, sparsest first, from the same sample', async () => {
    mockAggregateRaw.mockResolvedValue(rawResponse(sample))
    const component = await mountInfos()
    expect(component.find('[data-testid="presence-chart"]').exists()).toBe(false)

    await analyzeButton(component).trigger('click')
    await wait()

    const chart = component.find('[data-testid="presence-chart"]')
    expect(chart.exists()).toBe(true)
    expect(chart.attributes('open')).toBeUndefined()
    const rows = chart.findAll('[data-test="chart-table"] tbody tr').map(tr => tr.findAll('td').map(td => td.text()))
    expect(rows[0]).toEqual(['address', '50%'])
    expect(rows.at(-1)).toEqual(['status', '100%']) // ties by path
    expect(mockAggregateRaw).toHaveBeenCalledTimes(1)
  })

  it('shows each field with its types, how often it is present and its common values', async () => {
    mockAggregateRaw.mockResolvedValue(rawResponse(sample))
    const component = await mountInfos()

    await analyzeButton(component).trigger('click')
    await wait()

    expect(component.text()).toContain('4 of 1000 documents sampled')
    expect(component.text()).toContain('Computed from a random sample, not from the whole collection.')
    const rows = statsRows(component)
    const cells = (path: string) => rows.find(r => r.findAll('td')[0]?.text() === path)?.findAll('td').map(td => td.text())
    expect(cells('_id')?.slice(1, 3)).toEqual(['string', '100%'])
    expect(cells('status')).toEqual(['status', 'string', '100%', 'active (3), inactive (1)'])
    expect(cells('born')?.slice(1, 3)).toEqual(['date 67%null 33%', '75%'])
    expect(cells('address')?.slice(1, 3)).toEqual(['object', '50%'])
    expect(cells('address.city')?.slice(1, 3)).toEqual(['string', '50%'])
    expect(rows.map(r => r.findAll('td')[0]!.text())).toEqual(['_id', 'address', 'address.city', 'born', 'name', 'status'])
  })

  it('shows an empty state for a collection without documents', async () => {
    mockAggregateRaw.mockResolvedValue(rawResponse([]))
    const component = await mountInfos()

    await analyzeButton(component).trigger('click')
    await wait()

    expect(component.text()).toContain('No documents to analyze')
  })

  it('says it failed, with only the MongoDB message, and can retry', async () => {
    const body = { code: -1, msg: 'Command failed with error 2 (BadValue): \'bad sample size\' on server 173.249.2.248:5455. The full response is {"ok": 0.0}' }
    mockAggregateRaw.mockRejectedValueOnce(Object.assign(new Error('Response returned an error code'), {
      name: 'ResponseError',
      response: new Response(JSON.stringify(body), { status: 500 }),
    }))
    const component = await mountInfos()

    await analyzeButton(component).trigger('click')
    await wait()

    expect(component.text()).toContain('The field statistics could not be loaded')
    expect(component.text()).toContain('bad sample size')
    expect(component.text()).not.toMatch(/173\.249|5455/)

    mockAggregateRaw.mockResolvedValue(rawResponse(sample))
    await component.findAll('button').find(b => b.text() === 'Retry')?.trigger('click')
    await wait()

    expect(component.text()).toContain('4 of 1000 documents sampled')
    expect(component.text()).not.toContain('could not be loaded')
  })

  it('gives the same result when asked again — nothing accumulates (the server\'s own analysis grows with every call)', async () => {
    mockAggregateRaw.mockResolvedValue(rawResponse(sample))
    const component = await mountInfos()

    await analyzeButton(component).trigger('click')
    await wait()
    const first = statsRows(component).length
    await analyzeButton(component).trigger('click')
    await wait()
    await analyzeButton(component).trigger('click')
    await wait()

    expect(statsRows(component)).toHaveLength(first)
    expect(first).toBe(6)
  })

  it('drops the statistics when the collection changes, because they describe one collection', async () => {
    mockAggregateRaw.mockResolvedValue(rawResponse(sample))
    const collection = ref('people')
    const Host = defineComponent({
      setup: () => () => h(UApp, () => h(MongocampCollectionInfos, { collectionName: collection.value })),
    })
    const component = await mountSuspended(Host, { route: '/' })
    await wait()
    await component.findAll('button').find(b => b.text() === 'Analyze fields')?.trigger('click')
    await wait()
    expect(component.text()).toContain('4 of 1000 documents sampled')

    collection.value = 'orders'
    await nextTick()
    await wait()

    expect(component.text()).not.toContain('documents sampled')
  })

  it('ignores a sample that arrives after the collection was switched', async () => {
    let resolveLate: (value: unknown) => void = () => {}
    mockAggregateRaw.mockReturnValueOnce(new Promise((resolve) => {
      resolveLate = resolve
    }))
    const collection = ref('people')
    const Host = defineComponent({
      setup: () => () => h(UApp, () => h(MongocampCollectionInfos, { collectionName: collection.value })),
    })
    const component = await mountSuspended(Host, { route: '/' })
    await wait()
    await component.findAll('button').find(b => b.text() === 'Analyze fields')?.trigger('click')

    collection.value = 'orders'
    await nextTick()
    await wait()
    resolveLate(rawResponse(sample))
    await wait()

    expect(component.text()).not.toContain('documents sampled')
  })
})

// the viewer is a teleported UModal, so it is queried through document.body
const body = () => new DOMWrapper(document.body)
const schemaButton = (component: Mounted) => component.findAll('button').find(b => b.text() === 'JSON schema')!
const footerButton = (label: string) => body().findAll('button').find(b => b.text() === label)!

describe('MongocampCollectionInfos — analyze all documents (server analysis)', () => {
  const type = (fieldType: string, count: number) => ({ fieldType, count, percentageOfParent: 1 })
  const analysis = {
    count: 1000,
    sample: 1000,
    percentageOfAnalysed: 1,
    fields: [
      { name: '_id', fullName: '_id', count: 1000, percentageOfParent: 1, fieldTypes: [type('objectId', 1000)] },
      { name: 'age', fullName: 'age', count: 600, percentageOfParent: 0.6, fieldTypes: [type('long', 600)] },
      { name: 'items', fullName: 'items', count: 500, percentageOfParent: 0.5, fieldTypes: [type('array', 500)], subFields: [{ name: '[array element]', fullName: 'items.[]', count: 1000, percentageOfParent: 2, fieldTypes: [type('object', 1000)], subFields: [{ name: 'sku', fullName: 'items.[].sku', count: 1000, percentageOfParent: 1, fieldTypes: [type('string', 1000)] }] }] },
    ],
  }
  const allButton = (component: Mounted) => component.findAll('button').find(b => b.text() === 'Analyze all documents')!

  it('offers it next to the sample button and asks the server for nothing until clicked', async () => {
    const component = await mountInfos()

    expect(allButton(component)).toBeDefined()
    expect(allButton(component).attributes('disabled')).toBeUndefined()
    expect(mockGetSchemaAnalysis).not.toHaveBeenCalled()
  })

  it('analyses every document through the server and shows the same table, labelled as complete', async () => {
    mockGetSchemaAnalysis.mockResolvedValueOnce(analysis)
    const component = await mountInfos()

    await allButton(component).trigger('click')
    await wait()

    expect(mockGetSchemaAnalysis).toHaveBeenCalledTimes(1)
    expect(mockGetSchemaAnalysis.mock.calls[0]![0]).toEqual({ collectionName: 'people', sampleSize: 1000, depth: 3 })
    expect(component.text()).toContain('All 1000 documents analyzed')
    expect(component.text()).toContain('Analyzed by the server over all 1000 documents')
    expect(statsRows(component).map(tr => tr.findAll('td')[0]!.text())).toEqual(['_id', 'age', 'items', 'items[].sku'])
    // the sample was not drawn
    expect(mockAggregateRaw).not.toHaveBeenCalled()
  })

  it('shows the share of documents per field, with no common values (the server lists none)', async () => {
    mockGetSchemaAnalysis.mockResolvedValueOnce(analysis)
    const component = await mountInfos()

    await allButton(component).trigger('click')
    await wait()

    const rows = statsRows(component)
    expect(rows[1]!.text()).toContain('age')
    expect(rows[1]!.text()).toContain('60%')
    expect(rows[3]!.text()).toContain('50%') // items[].sku: half the documents, not 100% because of the element count
    expect(rows[1]!.findAll('td')[3]!.text()).toBe('—')
  })

  it('is disabled for an empty collection and above the document limit, and says why', async () => {
    mockGetCollectionInformation.mockResolvedValue({ count: 0, size: 0, storageSize: 0, avgObjSize: 0, nindexes: 1, totalIndexSize: 0, indexSizes: {} })
    const empty = await mountInfos()
    expect(allButton(empty).attributes('disabled')).toBeDefined()

    mockGetCollectionInformation.mockResolvedValue({ count: 1_250_000, size: 1, storageSize: 1, avgObjSize: 1, nindexes: 1, totalIndexSize: 1, indexSizes: {} })
    const huge = await mountInfos()
    expect(allButton(huge).attributes('disabled')).toBeDefined()
    expect(allButton(huge).attributes('title')).toContain('More than 1000000 documents')
  })

  it('shows a clear message when the analysis takes too long, and Retry runs the server analysis again', async () => {
    mockGetSchemaAnalysis.mockRejectedValueOnce(Object.assign(new Error('timed out'), { name: 'TimeoutError' }))
    mockGetSchemaAnalysis.mockResolvedValueOnce(analysis)
    const component = await mountInfos()

    await allButton(component).trigger('click')
    await wait()
    expect(component.text()).toContain('The analysis took too long')

    await component.findAll('button').find(b => b.text() === 'Retry')!.trigger('click')
    await wait()

    expect(mockGetSchemaAnalysis).toHaveBeenCalledTimes(2)
    expect(mockAggregateRaw).not.toHaveBeenCalled() // Retry repeated the server analysis, not the sample
    expect(component.text()).toContain('All 1000 documents analyzed')
  })

  it('shows another failure with the server message', async () => {
    mockGetSchemaAnalysis.mockRejectedValueOnce(Object.assign(new Error('Response returned an error code'), { name: 'ResponseError', response: new Response(JSON.stringify({ code: -1, msg: 'analysis failed' }), { status: 500 }) }))
    const component = await mountInfos()

    await allButton(component).trigger('click')
    await wait()

    expect(component.text()).toContain('The field statistics could not be loaded')
    expect(component.text()).toContain('analysis failed')
  })

  it('switching back to the sample replaces the server result, and the sample button stays the default', async () => {
    mockGetSchemaAnalysis.mockResolvedValueOnce(analysis)
    mockAggregateRaw.mockResolvedValueOnce(rawResponse(sample))
    const component = await mountInfos()

    await allButton(component).trigger('click')
    await wait()
    expect(component.text()).toContain('All 1000 documents analyzed')

    await analyzeButton(component).trigger('click')
    await wait()

    expect(component.text()).not.toContain('All 1000 documents analyzed')
    expect(component.text()).toContain('Computed from a random sample')
  })
})

describe('MongocampCollectionInfos — JSON schema viewer', () => {
  it('does not load the schema until the viewer is opened', async () => {
    await mountInfos()

    expect(mockGetJsonSchema).not.toHaveBeenCalled()
  })

  it('loads the schema for this collection on open and shows it verbatim', async () => {
    const component = await mountInfos()

    await schemaButton(component).trigger('click')
    await flushPromises()
    await wait()

    expect(mockGetJsonSchema).toHaveBeenCalledTimes(1)
    expect(mockGetJsonSchema).toHaveBeenCalledWith({ collectionName: 'people' }, { signal: expect.any(AbortSignal) })
    expect(body().find('pre').text()).toBe(JSON.stringify(await mockGetJsonSchema.mock.results[0]!.value, null, 2))
  })

  it('does not fetch again when reopened after a successful load', async () => {
    const component = await mountInfos()
    await schemaButton(component).trigger('click')
    await flushPromises()
    await wait()
    await body().find('button[aria-label="Close"]').trigger('click')
    await wait(300)

    await schemaButton(component).trigger('click')
    await wait()

    expect(mockGetJsonSchema).toHaveBeenCalledTimes(1)
  })

  it('downloads the shown schema as <collection>.schema.json', async () => {
    const component = await mountInfos()
    await schemaButton(component).trigger('click')
    await flushPromises()
    await wait()

    await footerButton('Download').trigger('click')

    expect(mockDownload).toHaveBeenCalledWith('people.schema.json', body().find('pre').text(), 'application/json')
  })

  it('copies the shown schema to the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const component = await mountInfos()
    await schemaButton(component).trigger('click')
    await flushPromises()
    await wait()

    await footerButton('Copy').trigger('click')

    expect(writeText).toHaveBeenCalledWith(body().find('pre').text())
  })

  it('shows the error alert with a retry when loading fails, and retry loads it', async () => {
    mockGetJsonSchema.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'FetchError' }))
    const component = await mountInfos()

    await schemaButton(component).trigger('click')
    await flushPromises()
    await wait()

    expect(body().text()).toContain('The JSON schema could not be loaded')
    expect(footerButton('Download').attributes('disabled')).toBeDefined()

    await body().findAll('button').find(b => b.text() === 'Retry')!.trigger('click')
    await flushPromises()
    await wait()

    expect(mockGetJsonSchema).toHaveBeenCalledTimes(2)
    expect(body().find('pre').exists()).toBe(true)
  })
})

describe('MongocampCollectionInfos — suggested validator (server 2.3)', () => {
  const validatorButton = (component: Mounted) => component.find('[data-test="suggest-validator"]')

  it('asks the server for nothing until opened, then shows the validator with its sample and warnings', async () => {
    const component = await mountInfos()
    expect(mockGetSuggestedValidator).not.toHaveBeenCalled()

    await validatorButton(component).trigger('click')
    await flushPromises()
    await wait()

    expect(mockGetSuggestedValidator).toHaveBeenCalledWith({ collectionName: 'people' }, { signal: expect.any(AbortSignal) })
    expect(mockGetJsonSchema).not.toHaveBeenCalled()
    expect(body().find('pre').text()).toBe(JSON.stringify((await mockGetSuggestedValidator.mock.results[0]!.value).validator, null, 2))
    expect(body().find('[data-test="validator-info"]').text()).toContain('Made of 1000 of 1000 documents')
    expect(body().text()).toContain('age has several types')

    await footerButton('Download').trigger('click')
    expect(mockDownload).toHaveBeenCalledWith('people.validator.json', body().find('pre').text(), 'application/json')
  })

  it('names a failed suggestion', async () => {
    mockGetSuggestedValidator.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'FetchError' }))
    const component = await mountInfos()

    await validatorButton(component).trigger('click')
    await flushPromises()
    await wait()

    expect(body().text()).toContain('The validator could not be suggested')
  })
})
