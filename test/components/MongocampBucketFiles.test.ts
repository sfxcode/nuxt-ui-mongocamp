import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { DOMWrapper, enableAutoUnmount } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { UApp, USelect } from '#components'
import { clearNuxtState } from '#app'
import MongocampBucketFiles from '../../src/runtime/components/MongocampBucketFiles.vue'
import MongocampCollectionCharts from '../../src/runtime/components/MongocampCollectionCharts.vue'

enableAutoUnmount(afterEach)

const wait = (ms = 50) => new Promise(resolve => setTimeout(resolve, ms))

const mockListFilesRaw = vi.fn()
const mockGetFieldDetails = vi.fn()
const mockAggregateRaw = vi.fn()
const mockUserPermissions = vi.fn()
const mockGetBucket = vi.fn()
const mockCreateFileLink = vi.fn()
const mockRevokeFileLinks = vi.fn()
const mockGetFile = vi.fn()
const session: { isAdmin: boolean } = { isAdmin: true }

mockNuxtImport('useMongocampStorage', () => () => ({ value: { profile: { user: 'carol@example.com', isAdmin: session.isAdmin, roles: [] } } }))
mockNuxtImport('useMongocampApi', () => () => ({
  // server 2.6: the list is searched with Lucene (`POST …/files/search`); the mock answers like the GET did
  fileApi: { listFilesRaw: mockListFilesRaw, searchFilesRaw: mockListFilesRaw, createFileLink: mockCreateFileLink, getFile: mockGetFile },
  bucketApi: { getBucket: mockGetBucket, revokeFileLinks: mockRevokeFileLinks },
  collectionApi: { getFieldDetails: mockGetFieldDetails, aggregateRaw: mockAggregateRaw },
  authApi: { userPermissions: mockUserPermissions },
}))

// recorded on server 1.8.1 for a GridFS `.files` collection
const FILE_FIELDS = [
  { path: '_id', types: [{ type: 'objectId', count: 5 }] },
  { path: 'filename', types: [{ type: 'string', count: 5 }] },
  { path: 'length', types: [{ type: 'long', count: 5 }] },
  { path: 'uploadDate', types: [{ type: 'date', count: 5 }] },
  { path: 'contentType', types: [{ type: 'string', count: 5 }] },
  { path: 'metadata', types: [{ type: 'object', count: 5 }] },
]

beforeEach(() => {
  vi.resetAllMocks()
  // the field types are cached per collection in shared state
  clearNuxtState('mongocamp-field-types')
  clearNuxtState('mongocamp-permissions')
  session.isAdmin = true
  mockListFilesRaw.mockResolvedValue({ raw: { headers: { get: () => '0' } }, value: () => Promise.resolve([]) })
  mockGetFieldDetails.mockResolvedValue(FILE_FIELDS)
  mockAggregateRaw.mockResolvedValue({ raw: { headers: { get: () => null } }, value: () => Promise.resolve([]) })
  mockUserPermissions.mockResolvedValue([{ name: 'photos.files', read: true, write: true, administrate: false }])
})

async function mountFiles() {
  const component = await mountSuspended(defineComponent({ setup: () => () => h(UApp, () => h(MongocampBucketFiles, { bucketName: 'photos' })) }), { route: '/' })
  await wait(100)
  return component
}

async function openDistribution(component: Awaited<ReturnType<typeof mountFiles>>) {
  const details = component.find('[data-test="bucket-distribution"]')
  ;(details.element as HTMLDetailsElement).open = true
  await details.trigger('toggle')
  await wait(100)
}

describe('metadata cell', () => {
  it('names the button by its visible key count first, then what it opens', async () => {
    const file = { id: '6af3', filename: 'red.png', length: 143, uploadDate: '2026-11-10T11:15:44Z', metadata: { contentType: 'image/png' } }
    mockListFilesRaw.mockResolvedValue({ raw: { headers: { get: () => '1' } }, value: () => Promise.resolve([file]) })
    const component = await mountFiles()

    const button = component.findAll('tbody button').find(b => b.text() === '1 key')
    expect(button?.attributes('aria-label')).toBe('1 key: View metadata')
  })
})

describe('filename search', () => {
  it('searches the file name with Lucene in the body, case-insensitive (server 2.6)', async () => {
    const component = await mountFiles()
    mockListFilesRaw.mockClear()
    const input = component.find('input[placeholder]')
    await input.setValue('a.png')
    await input.trigger('input')
    await wait(400)

    const request = mockListFilesRaw.mock.lastCall![0] as { searchRequest: { filter?: string }, page?: number, filterCaseInsensitive?: boolean }
    expect(request.searchRequest.filter).toBe('filename:*a.png*')
    expect(request.filterCaseInsensitive).toBe(true)
    expect(request.page).toBe(1)
  })

  it('pages with the size the server used under PAGING_MAX_ROWS, and says so', async () => {
    const headers: Record<string, string> = { 'x-pagination-count-rows': '12', 'x-pagination-rows-per-page': '5' }
    mockListFilesRaw.mockResolvedValue({ raw: { headers: { get: (name: string) => headers[name] ?? null } }, value: () => Promise.resolve([]) })
    const component = await mountFiles()
    expect(component.find('[data-test="row-cap-note"]').text()).toBe('The server lists at most 5 files per page.')
  })
})

describe('bucket distribution', () => {
  it('hideRefresh removes the reload button; the toolbar slot and refresh() are there for the page', async () => {
    const exposed: { current: { refresh?: () => unknown } | null } = { current: null }
    const mountWith = (hideRefresh: boolean) => mountSuspended(defineComponent({
      setup: () => () => h(UApp, () => h(
        MongocampBucketFiles,
        { bucketName: 'photos', hideRefresh, ref: (el: unknown) => { exposed.current = el as typeof exposed.current } },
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

  it('asks for nothing until the section is opened', async () => {
    const component = await mountFiles()

    expect(component.find('[data-test="bucket-distribution"]').exists()).toBe(true)
    expect(mockGetFieldDetails).not.toHaveBeenCalled()
    expect(component.findComponent(MongocampCollectionCharts).exists()).toBe(false)
  })

  it('charts the content type of the files in <bucket>.files once opened, offering only fields with something to count', async () => {
    const component = await mountFiles()
    await openDistribution(component)

    expect(mockGetFieldDetails.mock.calls[0]![0]).toEqual({ collectionName: 'photos.files' })
    const charts = component.findComponent(MongocampCollectionCharts)
    expect(charts.props()).toMatchObject({ collectionName: 'photos.files', field: 'contentType' })
    const select = component.findAllComponents(USelect).find(s => s.html().includes('aria-label="Field"'))!
    expect((select.vm.$props as unknown as { items: { value: string }[] }).items.map(i => i.value)).toEqual(['filename', 'length', 'uploadDate', 'contentType'])
  })

  it('falls back to the upload date when the files carry no content type', async () => {
    mockGetFieldDetails.mockResolvedValue(FILE_FIELDS.filter(f => f.path !== 'contentType'))
    const component = await mountFiles()
    await openDistribution(component)

    expect(component.findComponent(MongocampCollectionCharts).props('field')).toBe('uploadDate')
  })

  it('says so when no field can be charted', async () => {
    mockGetFieldDetails.mockResolvedValue([{ path: '_id', types: [{ type: 'objectId', count: 1 }] }])
    const component = await mountFiles()
    await openDistribution(component)

    expect(component.find('[data-test="distribution-empty"]').exists()).toBe(true)
    expect(component.findComponent(MongocampCollectionCharts).exists()).toBe(false)
  })

  it('is hidden for a user the server says may not read <bucket>.files', async () => {
    session.isAdmin = false
    mockUserPermissions.mockResolvedValue([{ name: 'photos.files', read: false, write: false, administrate: false }])
    const component = await mountFiles()

    expect(mockUserPermissions).toHaveBeenCalledWith({ collection: 'photos.files' }, expect.anything())
    expect(component.find('[data-test="bucket-distribution"]').exists()).toBe(false)
  })

  it('a failed load shows the error alone, without "No files found"', async () => {
    mockListFilesRaw.mockRejectedValueOnce(Object.assign(new Error('The request failed'), { name: 'FetchError' }))
    const component = await mountFiles()
    expect(component.find('[data-mongocamp-part="error"]').exists()).toBe(true)
    expect(component.text()).not.toContain('No files found')
  })

  // server 2.11: a declared bucket and the file references pointing at it (phase 1 answer)
  describe('declared bucket (server 2.11)', () => {
    const FILE = { id: 'f'.repeat(24), filename: 'dot.png', length: 70, chunkSize: 261120, uploadDate: new Date('2026-12-03T20:00:00Z'), metadata: {} }
    const page = (rows: unknown[], total: number) => ({ raw: { headers: { get: () => String(total) } }, value: () => Promise.resolve(rows) })
    it('shows the declared badge and links each referencing collection', async () => {
      mockListFilesRaw.mockResolvedValue(page([FILE], 1))
      mockGetBucket.mockResolvedValue({ name: 'photos', files: 1, size: 70, avgObjectSize: 70, declared: true, referencedBy: [{ collection: 'profiles', database: 'db', field: 'avatarId', many: false }] })
      const component = await mountFiles()
      expect(mockGetBucket).toHaveBeenCalledWith({ bucketName: 'photos' })
      expect(component.find('[data-test="bucket-declared"]').text()).toBe('Declared bucket')
      const link = component.find('[data-test="bucket-referenced-by"]')
      expect(link.text()).toBe('profiles.avatarId')
      expect(link.attributes('href')).toBe('/secured/admin/collections/profiles/data')
    })

    it('warns in the delete dialog that documents may refer to the file', async () => {
      mockListFilesRaw.mockResolvedValue(page([FILE], 1))
      mockGetBucket.mockResolvedValue({ name: 'photos', declared: true, referencedBy: [{ collection: 'profiles', field: 'avatarId', many: false }] })
      const component = await mountFiles()
      await component.find('[aria-label="Delete file"]').trigger('click')
      await wait()
      expect(new DOMWrapper(document.body).find('[data-test="delete-referenced-warning"]').text()).toContain('profiles.avatarId')
    })

    it('shows nothing for an undeclared bucket or when the information fails', async () => {
      mockListFilesRaw.mockResolvedValue(page([FILE], 1))
      mockGetBucket.mockResolvedValue({ name: 'photos', declared: false, referencedBy: [] })
      expect((await mountFiles()).find('[data-test="bucket-declaration"]').exists()).toBe(false)
      mockGetBucket.mockRejectedValue(new Error('boom'))
      expect((await mountFiles()).find('[data-test="bucket-declaration"]').exists()).toBe(false)
    })
  })

  // server 2.11: signed links (relative to the API in the answer; embedded base /api/mongocamp-server in the fixture?)
  describe('signed links (server 2.11)', () => {
    const FILE = { id: 'f'.repeat(24), filename: 'dot.png', length: 70, chunkSize: 261120, uploadDate: new Date('2026-12-03T20:00:00Z'), metadata: {} }
    const page = (rows: unknown[], total: number) => ({ raw: { headers: { get: () => String(total) } }, value: () => Promise.resolve(rows) })
    const body = () => new DOMWrapper(document.body)

    it('creates a link for the chosen duration and shows it absolute with its expiry', async () => {
      mockListFilesRaw.mockResolvedValue(page([FILE], 1))
      mockCreateFileLink.mockResolvedValue({ token: 'tok', url: '/files/signed/tok', expiresAt: '2026-12-03T21:00:00.000Z' })
      const component = await mountFiles()
      await component.find('[data-test="share-file"]').trigger('click')
      await wait()
      expect(body().find('[data-test="share-dialog"]').exists()).toBe(true)
      await body().find('[data-test="share-create"]').trigger('click')
      await wait()
      expect(mockCreateFileLink).toHaveBeenCalledWith({ bucketName: 'photos', fileId: 'f'.repeat(24), fileLinkRequest: { expiresIn: 3600 } })
      const url = (body().find('input[data-test="share-url"]').element as HTMLInputElement).value
      expect(url).toMatch(/^http:\/\/[^/]+\/.*files\/signed\/tok$/)
      expect(body().find('[data-test="share-expires"]').text()).toContain('Expires')
    })

    it('shows a refusal in the dialog', async () => {
      mockListFilesRaw.mockResolvedValue(page([FILE], 1))
      mockCreateFileLink.mockRejectedValue(Object.assign(new Error('Response returned an error code'), { name: 'ResponseError', response: new Response(JSON.stringify({ code: -1, msg: 'expiresIn is longer than FILE_LINK_MAX_DURATION (604800 seconds)' }), { status: 400 }) }))
      const component = await mountFiles()
      await component.find('[data-test="share-file"]').trigger('click')
      await wait()
      await body().find('[data-test="share-create"]').trigger('click')
      await wait()
      expect(body().find('[data-test="share-error"]').text()).toContain('FILE_LINK_MAX_DURATION')
    })

    it('revokes all links only after the bucket name is typed', async () => {
      mockListFilesRaw.mockResolvedValue(page([FILE], 1))
      mockRevokeFileLinks.mockResolvedValue({ value: true })
      const component = await mountFiles()
      await component.find('[data-test="revoke-links"]').trigger('click')
      await wait()
      const dialog = body().find('.mongocamp-confirm-by-name')
      expect(dialog.exists()).toBe(true)
      await dialog.find('input').setValue('photos')
      await wait()
      const confirm = dialog.findAll('button').find(b => b.text() === 'Revoke links')!
      await confirm.trigger('click')
      await wait()
      expect(mockRevokeFileLinks).toHaveBeenCalledWith({ bucketName: 'photos' })
    })
  })

  // server 2.11: thumbnails from a declared bucket's image preset
  describe('thumbnails (server 2.11 image variants)', () => {
    const PNG = { id: 'a'.repeat(24), filename: 'dot.png', length: 70, chunkSize: 261120, uploadDate: new Date('2026-12-03T20:00:00Z'), metadata: {} }
    const TXT = { id: 'b'.repeat(24), filename: 'notes.txt', length: 5, chunkSize: 261120, uploadDate: new Date('2026-12-03T20:00:00Z'), metadata: {} }
    const page = (rows: unknown[], total: number) => ({ raw: { headers: { get: () => String(total) } }, value: () => Promise.resolve(rows) })
    async function mountPreset(preset?: string) {
      const component = await mountSuspended(defineComponent({ setup: () => () => h(UApp, () => h(MongocampBucketFiles, { bucketName: 'photos', thumbnailPreset: preset })) }), { route: '/' })
      await wait(150)
      return component
    }
    const refused = (status: number, code: number) => Object.assign(new Error('Response returned an error code'), { name: 'ResponseError', response: new Response(JSON.stringify({ code, msg: 'x' }), { status }) })

    beforeEach(() => {
      URL.createObjectURL = vi.fn(() => 'blob:thumb')
      URL.revokeObjectURL = vi.fn()
    })

    it('loads the preset for image files only and shows it in a first column', async () => {
      mockListFilesRaw.mockResolvedValue(page([PNG, TXT], 2))
      mockGetFile.mockResolvedValue(new Blob(['x'], { type: 'image/webp' }))
      const component = await mountPreset('thumb')
      expect(mockGetFile).toHaveBeenCalledTimes(1)
      expect(mockGetFile).toHaveBeenCalledWith({ bucketName: 'photos', fileId: 'a'.repeat(24), preset: 'thumb' })
      expect(component.findAll('[data-test="file-thumbnail"]')).toHaveLength(1)
    })

    it('without sharp on the server (501) drops the column and says why, asking nothing more', async () => {
      const other = { ...PNG, id: 'c'.repeat(24), filename: 'two.png' }
      mockListFilesRaw.mockResolvedValue(page([PNG, other], 2))
      mockGetFile.mockRejectedValue(refused(501, 5013))
      const component = await mountPreset('thumb')
      expect(mockGetFile).toHaveBeenCalledTimes(1)
      expect(component.find('[data-test="file-thumbnail"]').exists()).toBe(false)
      expect(component.find('[data-test="thumbnails-off"]').text()).toContain('sharp')
    })

    it('an unknown preset (400) drops the column too; no preset, no request', async () => {
      mockListFilesRaw.mockResolvedValue(page([PNG], 1))
      mockGetFile.mockRejectedValue(refused(400, -1))
      const component = await mountPreset('nope')
      expect(component.find('[data-test="thumbnails-off"]').text()).toContain('no such image preset')
      mockGetFile.mockClear()
      await mountPreset(undefined)
      expect(mockGetFile).not.toHaveBeenCalled()
    })
  })
})
