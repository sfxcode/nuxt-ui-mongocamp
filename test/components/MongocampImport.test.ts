import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h } from 'vue'
import { DOMWrapper, enableAutoUnmount } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { clearNuxtState } from '#imports'
import { UApp, USelect } from '#components'
import MongocampImport from '../../src/runtime/components/MongocampImport.vue'

// See test/components/MongocampCollectionData.test.ts for why these helpers are needed.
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

function modal() {
  return new DOMWrapper(document.body)
}

function button(label: string) {
  return modal().findAll('button').find(b => b.text() === label)
}

const mockInsertMany = vi.fn()
const mockImportDocuments = vi.fn()
// server 2.3: the collection's declaration; none by default (404)
const mockGetDeclarationRaw = vi.fn()
const session = vi.hoisted(() => ({ isAdmin: true, proxy: false }))

mockNuxtImport('useMongocampApi', () => {
  return () => ({ documentApi: { insertMany: mockInsertMany, importDocuments: mockImportDocuments }, collectionApi: { getCollectionDeclarationRaw: mockGetDeclarationRaw } })
})
mockNuxtImport('useMongocampStorage', () => () => ({ value: { token: 't', profile: { user: 'importer', isAdmin: session.isAdmin, roles: [] } } }))
mockNuxtImport('useMongocampProxyMode', () => () => session.proxy)

beforeEach(() => {
  vi.clearAllMocks()
  session.isAdmin = true
  session.proxy = false
  clearNuxtState('mongocamp-declarations')
  mockInsertMany.mockResolvedValue({ wasAcknowledged: true })
  mockGetDeclarationRaw.mockRejectedValue(Object.assign(new Error('x'), { response: new Response('{}', { status: 404 }) }))
})

async function mountAndOpen() {
  const component = await mountSuspended(withUApp(MongocampImport), { route: '/', props: { collectionName: 'people' } })
  await component.find('button[aria-label="Import documents"]').trigger('click')
  await wait()
  return component
}

async function chooseFile(name: string, text: string) {
  const input = modal().find('[data-testid="import-file-input"]')
  Object.defineProperty(input.element, 'files', { value: [new File([text], name)], configurable: true })
  await input.trigger('change')
  await wait(100)
}

function sentRows(call = 0): Record<string, unknown>[] {
  return mockInsertMany.mock.calls[call]![0].requestBody
}

function responseError(status: number, msg: string) {
  return Object.assign(new Error('Response returned an error code'), {
    name: 'ResponseError',
    response: new Response(JSON.stringify({ code: -1, msg }), { status }),
  })
}

describe('MongocampImport', () => {
  it('opens a dialog that asks for a file', async () => {
    await mountAndOpen()

    expect(modal().text()).toContain('Choose a JSON, NDJSON or CSV file')
    expect(modal().text()).toContain('up to 10000 rows and 5 MB')
  })

  it('imports a CSV with inferred types, stamps metadata and reports the result', async () => {
    const component = await mountAndOpen()
    await chooseFile('people.csv', 'name,age,active\nAnn,31,yes\nCy,45,no\n')

    expect(modal().text()).toContain('2 of 2 rows ready to import')
    expect(modal().text()).toContain('Ann')

    await button('Import 2 rows')?.trigger('click')
    await wait()

    expect(mockInsertMany).toHaveBeenCalledTimes(1)
    expect(mockInsertMany.mock.calls[0]![0].collectionName).toBe('people')
    expect(sentRows()).toEqual([
      expect.objectContaining({ name: 'Ann', age: 31, active: true, metaData: expect.objectContaining({ createdBy: expect.any(String) }) }),
      expect.objectContaining({ name: 'Cy', age: 45, active: false }),
    ])
    expect(modal().text()).toContain('2 rows imported')
    expect(component.findComponent(MongocampImport).emitted('imported')).toEqual([[2]])
  })

  it('skips the rows with problems, says which ones, and sends only the valid rows', async () => {
    await mountAndOpen()
    await chooseFile('mixed.json', '[{"a":1},5,{"$set":1},{"a":2}]')

    expect(modal().text()).toContain('2 of 4 rows ready to import')
    expect(modal().text()).toContain('2 rows have problems and will be skipped')
    expect(modal().text()).toContain('Row 2: This entry is not an object')
    expect(modal().text()).toContain('Row 3, column $set: Field names must not start with $ or be __proto__')

    await button('Import 2 rows')?.trigger('click')
    await wait()

    expect(sentRows().map(r => r.a)).toEqual([1, 2])
  })

  it('unwraps extended JSON in a JSON file so dates arrive as plain ISO strings', async () => {
    await mountAndOpen()
    await chooseFile('dates.json', '[{"when":{"$date":"2024-01-01T00:00:00Z"}}]')
    await button('Import 1 row')?.trigger('click')
    await wait()

    expect(sentRows()[0]!.when).toBe('2024-01-01T00:00:00.000Z')
  })

  it('shows a file-level error for invalid JSON and offers nothing to import', async () => {
    await mountAndOpen()
    await chooseFile('broken.json', '[{')

    expect(modal().text()).toContain('The file is not valid JSON')
    expect((button('Import 0 rows') ?? button('Import 0 row'))?.attributes('disabled')).toBeDefined()
    expect(mockInsertMany).not.toHaveBeenCalled()
  })

  it('applies a column type chosen by the user', async () => {
    const component = await mountAndOpen()
    await chooseFile('codes.csv', 'code\n007\n')

    const select = component.findAllComponents(USelect).find(s => s.html().includes('aria-label="code"'))!
    expect((select.vm.$props as unknown as { modelValue: string }).modelValue).toBe('string')
    select.vm.$emit('update:modelValue', 'number')
    await wait()
    await button('Import 1 row')?.trigger('click')
    await wait()

    expect(sentRows()[0]!.code).toBe(7)
  })

  it('shows the server\'s reason for a rejected batch and does not claim it may be partial', async () => {
    mockInsertMany.mockRejectedValueOnce(responseError(400, 'Invalid value for: body'))
    const component = await mountAndOpen()
    await chooseFile('rows.json', '[{"a":1},{"a":2}]')
    await button('Import 2 rows')?.trigger('click')
    await wait()

    expect(modal().text()).toContain('Rows 1–2 could not be imported: Invalid value for: body')
    expect(modal().text()).not.toContain('may already have been added')
    expect(component.findComponent(MongocampImport).emitted('imported')).toBeUndefined()
  })

  it('warns before retrying a batch that failed with a server error, and retries only those rows', async () => {
    mockInsertMany.mockRejectedValueOnce(responseError(500, 'boom'))
    const component = await mountAndOpen()
    await chooseFile('rows.json', '[{"a":1},{"a":2}]')
    await button('Import 2 rows')?.trigger('click')
    await wait()

    expect(modal().text()).toContain('may already have been added')

    await button('Retry failed rows')?.trigger('click')
    await wait()

    expect(mockInsertMany).toHaveBeenCalledTimes(2)
    expect(sentRows(1).map(r => r.a)).toEqual([1, 2])
    expect(modal().text()).toContain('2 rows imported')
    expect(component.findComponent(MongocampImport).emitted('imported')).toEqual([[2]])
  })

  it('imports the rows around one the server refused, names that row, and retries exactly it', async () => {
    mockInsertMany.mockResolvedValueOnce({ wasAcknowledged: true, insertedCount: 2, errors: [{ index: 1, code: 11000, message: 'E11000 duplicate key error' }] })
    const component = await mountAndOpen()
    await chooseFile('rows.json', '[{"a":1},{"a":2},{"a":3}]')
    await button('Import 3 rows')?.trigger('click')
    await wait()

    expect(mockInsertMany.mock.calls[0]![0]).toMatchObject({ ordered: false })
    expect(modal().text()).toContain('2 rows imported')
    expect(modal().text()).toContain('Rows 2–2 could not be imported: E11000 duplicate key error')
    expect(modal().text()).not.toContain('may already have been added')
    expect(component.findComponent(MongocampImport).emitted('imported')).toEqual([[2]])

    await button('Retry failed rows')?.trigger('click')
    await wait()

    expect(sentRows(1).map(r => r.a)).toEqual([2])
  })

  describe('a NDJSON file goes to the server as it is', () => {
    async function chooseNdjson(name: string, text: string) {
      const input = modal().find('[data-testid="import-file-input"]')
      Object.defineProperty(input.element, 'files', { value: [new File([text], name)], configurable: true })
      await input.trigger('change')
      await wait(100)
    }

    it('shows the first lines and the size instead of rows to validate, and sends no batches', async () => {
      await mountAndOpen()
      await chooseNdjson('rows.ndjson', '{"name":"a","n":1}\n{"name":"b","tags":["x"]}\nnot json\n')

      const preview = modal().find('[data-test="ndjson-preview"]')
      expect(preview.text()).toContain('rows.ndjson')
      expect(preview.text()).toContain('sent to the server as it is')
      expect(preview.text()).toContain('1 of the first lines is not a JSON object')
      expect(preview.text()).toContain('name')
      expect(preview.text()).toContain('["x"]')
      expect(mockInsertMany).not.toHaveBeenCalled()
      expect(button('Import file')).toBeDefined()
    })

    it('uploads the file itself, shows what the server stored and names the failed lines', async () => {
      mockImportDocuments.mockResolvedValue({ read: 4, inserted: 3, failed: 1, errors: [{ index: 4, code: 4008, message: 'the line is not valid JSON: expected json value got \'bad\'' }], errorsTruncated: false })
      const component = await mountAndOpen()
      await chooseNdjson('rows.jsonl', '{"a":1}\n{"a":2}\n{"a":3}\nbad\n')
      await button('Import file')!.trigger('click')
      await wait()

      expect(mockInsertMany).not.toHaveBeenCalled()
      expect(mockImportDocuments).toHaveBeenCalledTimes(1)
      const request = mockImportDocuments.mock.calls[0]![0]
      expect(request.collectionName).toBe('people')
      expect(request.body).toBeInstanceOf(File)
      expect((request.body as File).name).toBe('rows.jsonl')
      const result = modal().find('[data-test="ndjson-result"]').text()
      expect(result).toContain('3 rows imported')
      expect(result).toContain('1 of 4 lines could not be imported')
      expect(result).toContain('Line 4: the line is not valid JSON')
      expect(button('Retry failed rows')).toBeUndefined()
      expect(component.findComponent(MongocampImport).emitted('imported')).toEqual([[3]])
    })

    it('shows the server\'s message when the whole upload is refused', async () => {
      mockImportDocuments.mockRejectedValue(Object.assign(new Error('x'), {
        name: 'ResponseError',
        response: new Response(JSON.stringify({ code: 4130, msg: 'the body is larger than the limit' }), { status: 413 }),
      }))
      const component = await mountAndOpen()
      await chooseNdjson('big.ndjson', '{"a":1}\n')
      await button('Import file')!.trigger('click')
      await wait()

      expect(modal().find('[data-test="ndjson-result"]').text()).toContain('the body is larger than the limit')
      // server 2.0 imports all or nothing: the user is told that nothing was kept
      expect(modal().find('[data-test="ndjson-aborted"]').text()).toContain('Nothing was imported')
      expect(component.findComponent(MongocampImport).emitted('imported')).toBeUndefined()
    })

    it('can be stopped while the server reads: back to the preview, nothing claimed', async () => {
      mockImportDocuments.mockImplementation((_request: unknown, init: { signal: AbortSignal }) => new Promise((_, reject) => {
        init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
      }))
      await mountAndOpen()
      await chooseNdjson('rows.ndjson', '{"a":1}\n')
      await button('Import file')!.trigger('click')
      await wait()
      expect(modal().find('[data-test="ndjson-importing"]').exists()).toBe(true)

      await button('Stop')!.trigger('click')
      await wait()

      expect(modal().find('[data-test="ndjson-preview"]').exists()).toBe(true)
      expect(modal().find('[data-test="ndjson-result"]').exists()).toBe(false)
    })

    it('reads only the head of a big file for the preview', async () => {
      await mountAndOpen()
      const line = `{"name":"${'x'.repeat(100)}"}\n`
      const big = line.repeat(2000) // ~ 220 KB: more than the 64 KB head
      const slice = vi.spyOn(File.prototype, 'slice')
      const whole = vi.spyOn(File.prototype, 'text')
      await chooseNdjson('big.ndjson', big)

      expect(slice).toHaveBeenCalledWith(0, 64 * 1024)
      expect(whole).not.toHaveBeenCalled() // the file itself is never read whole
      expect(modal().find('[data-test="ndjson-preview"]').text()).not.toContain('is not a JSON object') // the cut last line is dropped, not shown as broken
      slice.mockRestore()
      whole.mockRestore()
    })
  })
})

// plan 37 phase 8: a declared collection with timestamps (server 2.3) gets its times from the server — no metaData stamp of
// the module; server 2.7 `preserveOnInsert` keeps the file's values for an administrator's import
describe('MongocampImport — declared timestamps', () => {
  // the playground's `notes` (nested timestamps)
  const NOTES = {
    name: 'people', database: 'db', validation: 'warn', protectedFields: [], indexes: [], refs: [], referencedBy: [],
    systemFields: ['metaData.created', 'metaData.updated', 'metaData.createdBy', 'metaData.updatedBy'],
    timestamps: { createdAt: 'metaData.created', updatedAt: 'metaData.updated', createdBy: 'metaData.createdBy', updatedBy: 'metaData.updatedBy', preserveOnInsert: true },
  }
  const exported = '[{"name":"n1","metaData":{"created":{"$date":"2001-02-03T04:05:06Z"},"updated":{"$date":"2002-03-04T05:06:07Z"},"createdBy":"ann","updatedBy":"bob"}}]'
  const declare = (declaration: Record<string, unknown>) => mockGetDeclarationRaw.mockResolvedValue({ raw: new Response(JSON.stringify(declaration)) })
  const note = () => modal().find('[data-test="import-server-fields"]')
  // the file's times and users go out unchanged — nothing of the module's stamp ("now", the importer) in between
  function expectFileTimes(metaData: unknown) {
    const sent = metaData as Record<string, unknown>
    expect(Object.keys(sent).sort()).toEqual(['created', 'createdBy', 'updated', 'updatedBy'])
    expect(sent).toMatchObject({ createdBy: 'ann', updatedBy: 'bob' })
    expect(new Date(String(sent.created)).toISOString()).toBe('2001-02-03T04:05:06.000Z')
    expect(new Date(String(sent.updated)).toISOString()).toBe('2002-03-04T05:06:07.000Z')
  }

  it('keeps the file\'s times for an administrator, says so, and adds no metaData stamp of its own', async () => {
    declare(NOTES)
    await mountAndOpen()
    await chooseFile('notes.json', exported)

    expect(note().text()).toBe('This collection keeps metaData.created, metaData.updated, metaData.createdBy, metaData.updatedBy from the file for an administrator\'s import.')
    expect(modal().text()).not.toContain('Add created/updated information')
    await button('Import 1 row')?.trigger('click')
    await wait()
    expectFileTimes(sentRows()[0]!.metaData)
  })

  it('tells a non-administrator that the server sets them', async () => {
    session.isAdmin = false
    declare(NOTES)
    await mountAndOpen()
    await chooseFile('notes.json', exported)
    expect(note().text()).toBe('The server sets metaData.created, metaData.updated, metaData.createdBy, metaData.updatedBy itself — values in the file are replaced.')
  })

  it('says the same without preserveOnInsert, also to an administrator', async () => {
    declare({ ...NOTES, timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' } })
    await mountAndOpen()
    await chooseFile('notes.json', exported)
    expect(note().text()).toBe('The server sets createdAt, updatedAt itself — values in the file are replaced.')
    await button('Import 1 row')?.trigger('click')
    await wait()
    // no stray metaData stamp either (the file's own metaData goes as it is)
    expectFileTimes(sentRows()[0]!.metaData)
  })

  it('cannot tell in proxy mode: kept only when the api key belongs to an administrator', async () => {
    session.proxy = true
    declare(NOTES)
    await mountAndOpen()
    await chooseFile('notes.json', exported)
    expect(note().text()).toBe('This collection keeps metaData.created, metaData.updated, metaData.createdBy, metaData.updatedBy from the file only when the api key belongs to an administrator; otherwise the server sets them.')
  })

  it('shows the note for a NDJSON file too', async () => {
    declare(NOTES)
    await mountAndOpen()
    await chooseFile('notes.ndjson', '{"name":"n1"}\n')
    expect(modal().find('[data-test="ndjson-preview"]').find('[data-test="import-server-fields"]').exists()).toBe(true)
  })

  it('keeps the stamp switch and shows no note for an undeclared collection', async () => {
    await mountAndOpen()
    await chooseFile('notes.json', exported)
    expect(note().exists()).toBe(false)
    expect(modal().text()).toContain('Add created/updated information')
  })
})
