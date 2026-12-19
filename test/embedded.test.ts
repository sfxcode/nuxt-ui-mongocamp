import { readFileSync } from 'node:fs'
import { connect } from 'node:net'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup, $fetch, fetch } from '@nuxt/test-utils/e2e'
import { idsFilter, pickerQuery, refFilter } from '../src/runtime/utils/references'

const host = process.env.CONNECTION_HOST ?? 'localhost'
const port = Number(process.env.CONNECTION_PORT ?? 27017)

function mongoAnswers(): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port, timeout: 1000 })
    const done = (ok: boolean) => {
      socket.destroy()
      resolve(ok)
    }
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
    socket.once('timeout', () => done(false))
  })
}

// In CI a MongoDB service always runs, so a missing one must fail there instead of skipping silently.
const available = process.env.CI ? true : await mongoAnswers()
const base = '/api/mongocamp-server'
const collection = `e2e_embedded_${Date.now()}`
// the server core that runs is the one installed (the baseline test below checks it is at least 2.11)
// (the wrapper pins its core exactly; the packages' `exports` hide package.json from require.resolve)
const wrapperManifest = JSON.parse(readFileSync(fileURLToPath(new URL('../node_modules/@sfxcode/nuxt-mongocamp-server/package.json', import.meta.url)), 'utf8')) as { dependencies: Record<string, string> }
const coreVersion = wrapperManifest.dependencies['@sfxcode/mongocamp-server-core']!

describe.skipIf(!available)('embedded MongoCamp server', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/embedded', import.meta.url)),
  })

  let token = ''
  const auth = () => ({ authorization: `Bearer ${token}` })

  it('answers the version without a login', async () => {
    const version = await $fetch<{ name: string, version: string }>(`${base}/version`)
    expect(version.name).toBe('mongocamp-nitro-server')
  })

  it('logs the fixture administrator in', async () => {
    const login = await $fetch<{ authToken: string, userProfile: { isAdmin: boolean } }>(`${base}/auth/login`, {
      method: 'POST',
      body: { userId: 'e2e-admin', password: 'e2e-admin-password' },
    })
    expect(login.authToken).toBeTruthy()
    expect(login.userProfile.isAdmin).toBe(true)
    token = login.authToken
  })

  it('refuses a request without a session', async () => {
    await expect($fetch(`${base}/mongodb/collections`)).rejects.toMatchObject({ statusCode: 401 })
  })

  it('inserts and reads back a document', async () => {
    await $fetch(`${base}/mongodb/collections/${collection}/documents`, {
      method: 'PUT',
      headers: auth(),
      body: { name: 'embedded', count: 1 },
    })
    const rows = await $fetch<Array<{ name: string, count: number }>>(`${base}/mongodb/collections/${collection}/documents`, {
      headers: auth(),
      query: { filter: 'name:embedded' },
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ name: 'embedded', count: 1 })
  })

  // Server behaviour the module relies on since server 2.2 (each one retired a workaround in the module). If one of these
  // breaks after a server update, the module's filters, exports or permission handling are wrong — not just this test.
  describe('server 2.2 contract', () => {
    const docs = `${base}/mongodb/collections/${collection}/documents`
    const list = (filter: string) => $fetch<Array<{ name: string }>>(docs, { headers: auth(), query: { filter } })
    const names = async (filter: string) => (await list(filter)).map(row => row.name).sort()
    let aliceId = ''

    it('seeds the documents', async () => {
      for (const body of [
        { name: 'Alice', note: '2024-06-15T12:00:00Z', at: { $date: '2024-06-15T23:30:00Z' } },
        { name: 'Ali*', at: { $date: '2024-06-16T00:30:00Z' } },
        { name: 'John Doe' },
      ]) {
        await $fetch(docs, { method: 'PUT', headers: auth(), body })
      }
      const [alice] = await $fetch<Array<{ _id: { $oid: string } }>>(docs, { headers: auth(), query: { filter: 'name:Alice' } })
      aliceId = alice!._id.$oid
    })

    it('treats a quoted * as literal and an unquoted one as a wildcard', async () => {
      // what useMongocampQuery's equals() writes: quoted, * escaped
      expect(await names('name:"Ali\\*"')).toEqual(['Ali*'])
      expect(await names('name:"Ali*"')).toEqual(['Ali*'])
      expect(await names('name:Ali*')).toEqual(['Ali*', 'Alice'])
      expect(await names('name:John\\ Do*')).toEqual(['John Doe'])
    })

    it('matches an ObjectId _id by a hex prefix', async () => {
      // ids made in the same second by one process share their leading hex — the counter at the end differs
      expect(await names(`_id:*${aliceId.slice(-6)}`)).toEqual(['Alice'])
      expect(await names(`_id:${aliceId.slice(0, 8).toUpperCase()}*`)).toContain('Alice')
    })

    it('finds date-like text by an exact quoted value', async () => {
      expect(await names('note:"2024-06-15T12:00:00Z"')).toEqual(['Alice'])
    })

    it('lets a bare inclusive upper date cover its whole day', async () => {
      expect(await names('at:[* TO 2024-06-15]')).toEqual(['Alice'])
      expect(await names('at:[2024-06-15 TO 2024-06-15]')).toEqual(['Alice'])
    })

    it('counts by a filter in the body', async () => {
      const result = await $fetch<{ count: number }>(`${docs}/count`, { method: 'POST', headers: auth(), body: { filter: 'name:Ali*' } })
      expect(result.count).toBe(2)
      // the case flag stays a query parameter and applies to a filter from the body
      const insensitive = await $fetch<{ count: number }>(`${docs}/count`, { method: 'POST', headers: auth(), query: { filterCaseInsensitive: true }, body: { filter: 'name:ali*' } })
      expect(insensitive.count).toBe(2)
    })

    it('applies a filter from the aggregate body', async () => {
      const rows = await $fetch<Array<{ count: number }>>(`${base}/mongodb/collections/${collection}/aggregate`, {
        method: 'POST',
        headers: auth(),
        body: { pipeline: [{ stage: '$count', value: 'count' }], allowDiskUse: false, filter: 'name:Ali*' },
      })
      expect(rows).toEqual([{ count: 2 }])
      const insensitive = await $fetch<Array<{ count: number }>>(`${base}/mongodb/collections/${collection}/aggregate`, {
        method: 'POST',
        headers: auth(),
        query: { filterCaseInsensitive: true },
        body: { pipeline: [{ stage: '$count', value: 'count' }], allowDiskUse: false, filter: 'name:ali*' },
      })
      expect(insensitive).toEqual([{ count: 2 }])
    })

    it('ends an export with a trailer when asked', async () => {
      const ndjson = await $fetch<string>(`${docs}/export`, {
        method: 'POST',
        headers: auth(),
        query: { format: 'ndjson', trailer: true },
        body: { filter: 'name:Ali*' },
        responseType: 'text',
      })
      const lines = ndjson.trim().split('\n')
      expect(lines).toHaveLength(3)
      expect(JSON.parse(lines.at(-1)!)).toEqual({ $end: true, count: 2 })
      const csv = await $fetch<string>(`${docs}/export`, { headers: auth(), query: { format: 'csv', trailer: true, filter: 'name:Ali*' }, responseType: 'text' })
      expect(csv.trim().split('\n').at(-1)).toBe('# end 2')
    })

    it('never answers the password hash of mc_users', async () => {
      const users = await $fetch<Array<Record<string, unknown>>>(`${base}/mongodb/collections/mc_users/documents`, { headers: auth() })
      expect(users.length).toBeGreaterThan(0)
      expect(users.every(user => !('password' in user))).toBe(true)
    })

    // The default is 403 since 2.2, but the server stores its settings in mc_configuration at the first start: a database first
    // started on an older server keeps answering 401 (so utils/permissionDenied.ts stays). CI always starts on a fresh database.
    it('answers a missing grant with the stored AUTH_GRANT_DENIED_STATUS — 403 on a fresh database', async () => {
      const setting = await $fetch<{ value: number }>(`${base}/system/configurations/AUTH_GRANT_DENIED_STATUS`, { headers: auth() })
      if (process.env.CI) expect(setting.value).toBe(403)
      await $fetch(`${base}/admin/users`, { method: 'PUT', headers: auth(), body: { userId: 'e2e-reader', password: 'e2e-reader-password' } })
      try {
        const login = await $fetch<{ authToken: string }>(`${base}/auth/login`, { method: 'POST', body: { userId: 'e2e-reader', password: 'e2e-reader-password' } })
        const headers = { authorization: `Bearer ${login.authToken}` }
        const denied = await fetch(docs, { headers })
        expect(denied.status).toBe(setting.value === 401 ? 401 : 403)
        expect(await denied.json()).toMatchObject({ code: 4011 })
        expect(await $fetch(`${base}/auth/authenticated`, { headers })).toEqual({ value: true })
      }
      finally {
        await $fetch(`${base}/admin/users/e2e-reader`, { method: 'DELETE', headers: auth() })
      }
    })
  })

  // Server 2.3: declared collections (server/mongocamp/*.ts of the fixture), validation issues and the suggested validator.
  describe('server 2.3 contract', () => {
    const declared = `${base}/mongodb/collections/e2e_declared`

    it('names the refused fields of an invalid document in issues', async () => {
      const refused = await fetch(`${declared}/documents`, { method: 'PUT', headers: { ...auth(), 'content-type': 'application/json' }, body: JSON.stringify({ qty: 0 }) })
      expect(refused.status).toBe(400)
      const body = await refused.json() as { code: number, msg: string, issues: Array<{ path: string, message: string }> }
      expect(body.issues.map(issue => issue.path).sort()).toEqual(['name', 'qty'])
      expect(body.issues.every(issue => typeof issue.message === 'string' && issue.message.length > 0)).toBe(true)
    })

    it('describes a declared collection and answers 404 for any other', async () => {
      const declaration = await $fetch<Record<string, unknown>>(`${declared}/declaration`, { headers: auth() })
      expect(declaration).toBeTypeOf('object')
      const missing = await fetch(`${base}/mongodb/collections/${collection}/declaration`, { headers: auth() })
      expect(missing.status).toBe(404)
    })

    it('suggests a $jsonSchema validator from the documents', async () => {
      const suggested = await $fetch<{ validator: { $jsonSchema: { bsonType: string, properties: Record<string, unknown> } }, count: number, sample: number, warnings: string[] }>(
        `${base}/mongodb/collections/${collection}/schema/validator`, { headers: auth() })
      expect(suggested.validator.$jsonSchema.bsonType).toBe('object')
      expect(Object.keys(suggested.validator.$jsonSchema.properties)).toContain('name')
      expect(suggested.count).toBeGreaterThan(0)
      expect(suggested.sample).toBeGreaterThan(0)
      expect(Array.isArray(suggested.warnings)).toBe(true)
      const missing = await fetch(`${base}/mongodb/collections/e2e_missing_${Date.now()}/schema/validator`, { headers: auth() })
      expect(missing.status).toBe(404)
    })
  })

  // Server 2.3 behaviours of the fixture's declared collections (e2e_versioned, e2e_soft, e2e_owned) that plan 30's UI relies
  // on. Findings with raw bodies: brain/project/mongocamp-server-2-3-behaviours.md.
  describe('server 2.3 behaviours', () => {
    const coll = (name: string) => `${base}/mongodb/collections/${name}`
    const send = (url: string, method: string, body?: unknown, headers = auth()) => fetch(url, {
      method,
      headers: { ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const insert = async (name: string, body: unknown, headers = auth()) => {
      const inserted = await (await send(`${coll(name)}/documents`, 'PUT', body, headers)).json() as { insertedIds: string[] }
      return inserted.insertedIds[0]!
    }

    it('describes the behaviours with their resolved fields', async () => {
      const versioned = await $fetch<Record<string, unknown>>(`${coll('e2e_versioned')}/declaration`, { headers: auth() })
      expect(versioned).toMatchObject({
        systemFields: ['createdAt', 'updatedAt', 'createdBy', 'updatedBy', '_v'],
        protectedFields: ['secret'],
        timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt', createdBy: 'createdBy', updatedBy: 'updatedBy' },
        versioned: { mode: 'counter', field: '_v', required: true },
      })
      const soft = await $fetch<Record<string, unknown>>(`${coll('e2e_soft')}/declaration`, { headers: auth() })
      expect(soft).toMatchObject({ systemFields: ['deletedAt'], softDelete: { field: 'deletedAt' }, audit: { retentionDays: 365 } })
      const owned = await $fetch<Record<string, unknown>>(`${coll('e2e_owned')}/declaration`, { headers: auth() })
      expect(owned).toMatchObject({ systemFields: ['owner'], owner: { field: 'owner', read: 'own' } })
    })

    it('versioned: the version is a top-level field of the body; without it 428, outdated 409 with the stored document', async () => {
      const id = await insert('e2e_versioned', { name: 'v', qty: 1, _v: 99, createdAt: { $date: '2000-01-01T00:00:00Z' }, secret: 'x' })
      const docUrl = `${coll('e2e_versioned')}/documents/${id}`
      const read = await $fetch<Record<string, unknown>>(docUrl, { headers: auth() })
      // system and protected fields a client sends are dropped silently
      expect(read).toMatchObject({ _v: 0, createdBy: 'e2e-admin' })
      expect(read).not.toHaveProperty('secret')
      expect((read.createdAt as { $date: string }).$date.startsWith('2000')).toBe(false)

      const missing = await send(`${docUrl}/partial`, 'PATCH', { qty: 2 })
      expect(missing.status).toBe(428)
      expect(await missing.json()).toMatchObject({ code: 4281 })

      expect((await send(`${docUrl}/partial`, 'PATCH', { qty: 2, _v: 0 })).status).toBe(200)
      // a canonical wrapper is read as the number, $unset may go with it
      expect((await send(`${docUrl}/partial`, 'PATCH', { $unset: { qty: '' }, _v: { $numberInt: '1' } })).status).toBe(200)

      const stale = await send(`${docUrl}/partial?extendedJson=canonical`, 'PATCH', { qty: 3, _v: 1 })
      expect(stale.status).toBe(409)
      const conflict = await stale.json() as { code: number, current: Record<string, unknown> }
      expect(conflict.code).toBe(4092)
      // `current` follows the extendedJson of the request (server 2.6; relaxed without)
      expect(conflict.current).toMatchObject({ _id: { $oid: id }, _v: { $numberInt: '2' } })
      const relaxed = await (await send(`${docUrl}/partial`, 'PATCH', { qty: 3, _v: 1 })).json() as { current: Record<string, unknown> }
      expect(relaxed.current).toMatchObject({ _v: 2 })

      const replaced = await send(docUrl, 'PATCH', { name: 'v2', _v: 2 })
      expect(replaced.status).toBe(200)
      expect((await send(docUrl, 'PATCH', { name: 'v3' })).status).toBe(428)
      // many-writes and deletes are not checked, but a many-write still counts the version up
      expect((await send(`${coll('e2e_versioned')}/documents/many/update?filter=name:v2`, 'PATCH', { document: { $set: { qty: 9 } } })).status).toBe(200)
      expect(await $fetch(docUrl, { headers: auth() })).toMatchObject({ _v: 4, qty: 9 })
      expect((await send(docUrl, 'DELETE')).status).toBe(200)
    })

    it('versioned mode timestamp: the nested update time is the version, sent as a dotted key', async () => {
      const declaration = await $fetch<Record<string, unknown>>(`${coll('e2e_stamped')}/declaration`, { headers: auth() })
      expect(declaration).toMatchObject({ systemFields: ['metaData.created', 'metaData.updated'], versioned: { mode: 'timestamp', field: 'metaData.updated', required: true } })
      const id = await insert('e2e_stamped', { name: 'stamped' })
      const docUrl = `${coll('e2e_stamped')}/documents/${id}`
      const read = await $fetch<{ metaData: { updated: unknown } }>(docUrl, { headers: auth(), query: { extendedJson: 'canonical' } })
      expect((await send(`${docUrl}/partial`, 'PATCH', { 'qty': 1, 'metaData.updated': read.metaData.updated })).status).toBe(200)
      const stale = await send(`${docUrl}/partial`, 'PATCH', { 'qty': 2, 'metaData.updated': read.metaData.updated })
      expect(stale.status).toBe(409)
      expect(await stale.json()).toMatchObject({ code: 4092, current: { qty: 1 } })
      await send(docUrl, 'DELETE')
    })

    it('softDelete: a delete marks, reads hide it, withDeleted shows it, restore brings it back', async () => {
      const name = `soft-${Date.now()}`
      const id = await insert('e2e_soft', { name, qty: 1 })
      const docUrl = `${coll('e2e_soft')}/documents/${id}`
      expect(await (await send(docUrl, 'DELETE')).json()).toMatchObject({ deletedCount: 1 })
      expect((await send(docUrl, 'GET')).status).toBe(404)
      expect((await send(docUrl, 'DELETE')).status).toBe(404)
      const deleted = await $fetch<Record<string, unknown>>(docUrl, { headers: auth(), query: { withDeleted: true } })
      expect(deleted.deletedAt).toMatchObject({ $date: expect.any(String) })
      const counted = (withDeleted: boolean) => $fetch<{ count: number }>(`${coll('e2e_soft')}/documents/count`, { method: 'POST', headers: auth(), query: withDeleted ? { withDeleted } : {}, body: { filter: `name:${name}` } })
      expect((await counted(false)).count).toBe(0)
      expect((await counted(true)).count).toBe(1)

      expect(await (await send(`${docUrl}/restore`, 'POST')).json()).toMatchObject({ modifiedCount: 1 })
      expect(await $fetch(docUrl, { headers: auth() })).not.toHaveProperty('deletedAt')
      expect((await send(`${docUrl}/restore`, 'POST')).status).toBe(404)
      expect((await send(`${coll('e2e_declared')}/documents/${id}/restore`, 'POST')).status).toBe(404)
    })

    it('audit: history per document (newest first, paged) and per collection (operation filter); 404 without audit', async () => {
      const id = await insert('e2e_soft', { name: 'audited', qty: 1 })
      await send(`${coll('e2e_soft')}/documents/${id}/partial`, 'PATCH', { qty: 2 })
      await send(`${coll('e2e_soft')}/documents/${id}`, 'DELETE')
      // records are written after the answer
      await new Promise(resolve => setTimeout(resolve, 300))
      const history = await fetch(`${coll('e2e_soft')}/documents/${id}/history?rowsPerPage=2`, { headers: auth() })
      expect(history.headers.get('x-pagination-count-rows')).toBe('3')
      const entries = await history.json() as Array<{ operation: string, user: string, documentId: { $oid: string }, before?: Record<string, unknown>, after?: Record<string, unknown> }>
      expect(entries.map(entry => entry.operation)).toEqual(['softDelete', 'update'])
      expect(entries[1]).toMatchObject({ user: 'e2e-admin', documentId: { $oid: id }, before: { qty: 1 }, after: { qty: 2 } })
      const restores = await $fetch<Array<{ operation: string }>>(`${coll('e2e_soft')}/history`, { headers: auth(), query: { operation: 'softDelete' } })
      expect(restores.length).toBeGreaterThan(0)
      expect(restores.every(entry => entry.operation === 'softDelete')).toBe(true)
      expect(await $fetch(`${coll('e2e_soft')}/history`, { headers: auth(), query: { since: '2100-01-01T00:00:00Z' } })).toEqual([])
      expect((await send(`${coll('e2e_declared')}/history`, 'GET')).status).toBe(404)
      expect(await $fetch(`${coll('e2e_soft')}/documents/000000000000000000000000/history`, { headers: auth() })).toEqual([])
    })

    it('owner and withDeleted/history rights of a user without the administrate grant', async () => {
      await $fetch(`${base}/admin/roles`, { method: 'PUT', headers: auth(), body: { name: 'e2e-owner-role', isAdmin: false, collectionGrants: ['e2e_owned', 'e2e_soft'].map(name => ({ name, read: true, write: true, administrate: false, grantType: 'COLLECTION' })) } })
      const users = ['e2e-o1', 'e2e-o2']
      try {
        const tokens: Array<{ authorization: string }> = []
        for (const userId of users) {
          await $fetch(`${base}/admin/users`, { method: 'PUT', headers: auth(), body: { userId, password: `${userId}-password`, roles: ['e2e-owner-role'] } })
          const login = await $fetch<{ authToken: string }>(`${base}/auth/login`, { method: 'POST', body: { userId, password: `${userId}-password` } })
          tokens.push({ authorization: `Bearer ${login.authToken}` })
        }
        const id = await insert('e2e_owned', { name: 'mine', owner: 'someone-else' }, tokens[0])
        const docUrl = `${coll('e2e_owned')}/documents/${id}`
        expect(await $fetch(docUrl, { headers: tokens[0] })).toMatchObject({ owner: 'e2e-o1' })
        expect((await send(docUrl, 'GET', undefined, tokens[1])).status).toBe(404)
        expect((await send(`${docUrl}/partial`, 'PATCH', { name: 'x' }, tokens[1])).status).toBe(404)
        expect(await $fetch(docUrl, { headers: auth() })).toMatchObject({ owner: 'e2e-o1' })

        expect((await send(`${coll('e2e_soft')}/documents?withDeleted=true`, 'GET', undefined, tokens[0])).status).toBe(403)
        expect((await send(`${coll('e2e_soft')}/history`, 'GET', undefined, tokens[0])).status).toBe(403)
        expect((await send(`${coll('e2e_owned')}/declaration`, 'GET', undefined, tokens[0])).status).toBe(200)
      }
      finally {
        for (const userId of users) await send(`${base}/admin/users/${userId}`, 'DELETE')
        await send(`${base}/admin/roles/e2e-owner-role`, 'DELETE')
      }
    })
  })

  // Server 2.4 (declared indexes, references + expand) and 2.5 (denied operators, limits, request id) that plan 31 relies on.
  // Findings with raw bodies: brain/project/mongocamp-server-2-5-behavior.md. Fixtures e2e_orders / e2e_customers / e2e_tags.
  describe('server 2.4 / 2.5 contract', () => {
    const coll = (name: string) => `${base}/mongodb/collections/${name}`
    const send = (url: string, method: string, body?: unknown, headers = auth()) => fetch(url, {
      method,
      headers: { ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const insert = async (name: string, body: unknown) => ((await (await send(`${coll(name)}/documents`, 'PUT', body)).json()) as { insertedIds: string[] }).insertedIds[0]!
    // limits change at runtime (`PATCH /system/configurations/{key}`, no restart); `DELETE` sets the default again (2.6)
    async function withLimit(key: string, value: number, run: () => Promise<void>) {
      await send(`${base}/system/configurations/${key}`, 'PATCH', { value })
      try {
        await run()
      }
      finally {
        await send(`${base}/system/configurations/${key}`, 'DELETE')
      }
    }
    const missing = '0'.repeat(24)
    let order = ''
    let customer = ''

    it('declares indexes and references; the server creates the indexes under mongocamp_idx_ names', async () => {
      const declaration = await $fetch<{ indexes: Array<{ name: string, key: Record<string, unknown>, unique: boolean }>, refs: Array<{ field: string, collection: string }> }>(`${coll('e2e_orders')}/declaration`, { headers: auth() })
      // server 2.6: `many` is always given
      expect(declaration.refs).toEqual([{ field: 'customerId', collection: 'e2e_customers', many: false }, { field: 'tagIds', collection: 'e2e_tags', many: true }])
      expect(declaration.indexes).toContainEqual(expect.objectContaining({ name: 'mongocamp_idx_customerId_1_number_-1', key: { customerId: 1, number: -1 }, unique: false }))
      expect(declaration.indexes).toContainEqual(expect.objectContaining({ name: 'mongocamp_idx_number_1', key: { number: 1 }, unique: true }))
      const details = await $fetch<Array<{ name: string, unique: boolean, partialFilterExpression: unknown }>>(`${coll('e2e_orders')}/index/details`, { headers: auth() })
      expect(details.map(index => index.name)).toEqual(expect.arrayContaining(declaration.indexes.map(index => index.name)))
      // soft delete: the declared unique index ignores deleted documents
      expect(details.find(index => index.name === 'mongocamp_idx_number_1')).toMatchObject({ unique: true, partialFilterExpression: { deletedAt: null } })
    })

    it('expands references on reads: documents in place, null for a missing one, left out of an array', async () => {
      for (const name of ['e2e_orders', 'e2e_customers', 'e2e_tags']) await send(`${coll(name)}/documents/many/delete?matchAll=true`, 'DELETE')
      customer = await insert('e2e_customers', { name: 'Ada' })
      const red = await insert('e2e_tags', { name: 'red' })
      const blue = await insert('e2e_tags', { name: 'blue' })
      order = await insert('e2e_orders', { name: 'o1', number: 1, customerId: { $oid: customer }, tagIds: [{ $oid: blue }, { $oid: missing }, { $oid: red }] })
      await insert('e2e_orders', { name: 'o2', number: 2, customerId: { $oid: missing } })

      const rows = await $fetch<Array<Record<string, unknown>>>(`${coll('e2e_orders')}/documents`, { headers: auth(), query: { expand: 'customerId,tagIds', sort: 'number' } })
      expect(rows[0]).toMatchObject({ customerId: { _id: { $oid: customer }, name: 'Ada' }, tagIds: [{ name: 'blue' }, { name: 'red' }] })
      expect(rows[1]).toMatchObject({ customerId: null })
      // get takes it too; search and export take it in the body; csv cannot
      expect(await $fetch(`${coll('e2e_orders')}/documents/${order}`, { headers: auth(), query: { expand: 'customerId' } })).toMatchObject({ customerId: { name: 'Ada' }, tagIds: [{ $oid: blue }, { $oid: missing }, { $oid: red }] })
      const searched = await (await send(`${coll('e2e_orders')}/documents/search`, 'POST', { filter: 'name:o1', expand: ['customerId'] })).json() as Array<Record<string, unknown>>
      expect(searched[0]).toMatchObject({ customerId: { name: 'Ada' } })
      const ndjson = await (await send(`${coll('e2e_orders')}/documents/export?format=ndjson&trailer=true`, 'POST', { filter: 'name:o1', expand: ['customerId'] })).text()
      expect(JSON.parse(ndjson.split('\n')[0]!)).toMatchObject({ customerId: { name: 'Ada' } })
      const csv = await send(`${coll('e2e_orders')}/documents/export?format=csv`, 'POST', { expand: ['customerId'] })
      expect(csv.status).toBe(400)
    })

    it('refuses an unknown reference, more than five, and expand on a collection without refs', async () => {
      const unknown = await send(`${coll('e2e_orders')}/documents?expand=name`, 'GET')
      expect(unknown.status).toBe(400)
      expect((await unknown.json() as { msg: string }).msg).toContain('the references are customerId, tagIds')
      expect((await send(`${coll('e2e_orders')}/documents?expand=customerId,tagIds,a,b,c,d`, 'GET')).status).toBe(400)
      expect((await send(`${coll('e2e_customers')}/documents?expand=x`, 'GET')).status).toBe(400)
    })

    it('expands a reference the caller cannot read as null', async () => {
      await $fetch(`${base}/admin/roles`, { method: 'PUT', headers: auth(), body: { name: 'e2e-orders-only', isAdmin: false, collectionGrants: [{ name: 'e2e_orders', read: true, write: false, administrate: false, grantType: 'COLLECTION' }] } })
      try {
        await $fetch(`${base}/admin/users`, { method: 'PUT', headers: auth(), body: { userId: 'e2e-ro', password: 'e2e-ro-password', roles: ['e2e-orders-only'] } })
        const login = await $fetch<{ authToken: string }>(`${base}/auth/login`, { method: 'POST', body: { userId: 'e2e-ro', password: 'e2e-ro-password' } })
        const read = await $fetch(`${coll('e2e_orders')}/documents/${order}`, { headers: { authorization: `Bearer ${login.authToken}` }, query: { expand: 'customerId' } })
        expect(read).toMatchObject({ customerId: null })
      }
      finally {
        await send(`${base}/admin/users/e2e-ro`, 'DELETE')
        await send(`${base}/admin/roles/e2e-orders-only`, 'DELETE')
      }
    })

    it('refuses JavaScript operators in filters and updates with 403 / 4031 naming the operator', async () => {
      for (const [path, method, body] of [
        [`${coll('e2e_orders')}/documents/many/update`, 'PATCH', { filter: { $where: 'true' }, document: { $set: { x: 1 } } }],
        [`${coll('e2e_orders')}/documents/many/delete`, 'DELETE', { filter: { $where: 'true' } }],
        [`${base}/mongodb/buckets/e2e_bucket/files?filter=${encodeURIComponent('{"$where":"true"}')}`, 'GET', undefined],
      ] as const) {
        const refused = await send(path, method, body)
        expect(refused.status).toBe(403)
        expect(await refused.json()).toMatchObject({ code: 4031, msg: 'the operator $where is not allowed in a filter' })
      }
    })

    it('answers malformed input with 400 / 4001 and every answer with an exposed x-request-id', async () => {
      const broken = await fetch(`${coll('e2e_orders')}/documents/${order}/partial`, { method: 'PATCH', headers: { ...auth(), 'content-type': 'application/json' }, body: '{x' })
      expect(broken.status).toBe(400)
      expect(await broken.json()).toMatchObject({ code: 4001 })
      expect(broken.headers.get('x-request-id')).toMatch(/^\w{6,}$/)
      expect(broken.headers.get('access-control-expose-headers')).toContain('x-request-id')
    })

    it('PAGING_MAX_ROWS: reads fewer rows and says so in x-pagination-rows-per-page', async () => {
      await withLimit('PAGING_MAX_ROWS', 1, async () => {
        const capped = await fetch(`${coll('e2e_orders')}/documents?rowsPerPage=10`, { headers: auth() })
        expect(capped.headers.get('x-pagination-rows-per-page')).toBe('1')
        expect(capped.headers.get('x-pagination-count-pages')).toBe('2')
        expect(await capped.json()).toHaveLength(1)
      })
    })

    it('EXPORT_MAX_DOCUMENTS: the end marker counts what was exported and says capped (2.6)', async () => {
      await withLimit('EXPORT_MAX_DOCUMENTS', 1, async () => {
        const ndjson = await (await send(`${coll('e2e_orders')}/documents/export?format=ndjson&trailer=true`, 'POST', {})).text()
        expect(ndjson.trim().split('\n')).toHaveLength(2)
        expect(JSON.parse(ndjson.trim().split('\n').at(-1)!)).toEqual({ $end: true, count: 1, capped: true })
      })
    })

    it('BODY_MAX_BYTES and GRIDFS_UPLOAD_MAX_BYTES answer 413 naming the setting; the partial file is removed', async () => {
      await withLimit('BODY_MAX_BYTES', 2000, async () => {
        const large = await send(`${coll('e2e_customers')}/documents/many/insert`, 'PUT', [{ name: 'x'.repeat(3000) }])
        expect(large.status).toBe(413)
        expect(await large.json()).toMatchObject({ code: 4131, msg: 'the body of the request is greater than BODY_MAX_BYTES' })
      })
      await withLimit('GRIDFS_UPLOAD_MAX_BYTES', 10, async () => {
        const form = new FormData()
        form.append('file', new Blob(['0123456789abcdef'], { type: 'text/plain' }), 'big.txt')
        const upload = await fetch(`${base}/mongodb/buckets/e2e_limits/files`, { method: 'PUT', headers: auth(), body: form })
        expect(upload.status).toBe(413)
        expect(await upload.json()).toMatchObject({ code: 4132, msg: 'the file is greater than GRIDFS_UPLOAD_MAX_BYTES' })
        expect(await $fetch(`${base}/mongodb/buckets/e2e_limits/files`, { headers: auth() })).toEqual([])
      })
    })
  })

  // Server 2.6 took over what this module worked around (plan 33): ref filter, referencedBy/many, index origin, capped
  // exports, limits in the capabilities, configuration reset, file search. Findings: brain/project/mongocamp-server-2-6-behavior.md.
  describe('server 2.6 contract', () => {
    const coll = (name: string) => `${base}/mongodb/collections/${name}`
    const send = (url: string, method: string, body?: unknown) => fetch(url, {
      method,
      headers: { ...auth(), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const insert = async (name: string, body: unknown) => ((await (await send(`${coll(name)}/documents`, 'PUT', body)).json()) as { insertedIds: string[] }).insertedIds[0]!
    const count = async (filter: string) => ((await (await send(`${coll('e2e_orders')}/documents/count`, 'POST', { filter })).json()) as { count: number }).count
    let ada = ''
    let bob = ''
    let red = ''

    it('filters a declared ref by the hex of an id: exact, OR, negated, array element; other fields unchanged', async () => {
      for (const name of ['e2e_orders', 'e2e_customers', 'e2e_tags']) await send(`${coll(name)}/documents/many/delete?matchAll=true`, 'DELETE')
      ada = await insert('e2e_customers', { name: 'Ada' })
      bob = await insert('e2e_customers', { name: 'Bob' })
      red = await insert('e2e_tags', { name: 'red' })
      await insert('e2e_orders', { name: 'a1', number: 1, customerId: { $oid: ada }, tagIds: [{ $oid: red }] })
      await insert('e2e_orders', { name: 'a2', number: 2, customerId: { $oid: ada } })
      await insert('e2e_orders', { name: 'b1', number: 3, customerId: { $oid: bob }, status: ada })

      expect(await count(refFilter('customerId', [ada]))).toBe(2)
      expect(await count(refFilter('customerId', [ada, bob]))).toBe(3)
      expect(await count(`-customerId:${ada}`)).toBe(1)
      expect(await count(`tagIds:${red}`)).toBe(1)
      // a field that is no declared ref matches the text only (b1 stores Ada's id as text in `status`)
      expect(await count(`status:${ada}`)).toBe(1)
      // search, export and many-update take the same filter
      const rows = await (await send(`${coll('e2e_orders')}/documents/search`, 'POST', { filter: `customerId:${ada}`, sort: ['number'] })).json() as Array<{ name: string }>
      expect(rows.map(row => row.name)).toEqual(['a1', 'a2'])
      const ndjson = await (await send(`${coll('e2e_orders')}/documents/export?format=ndjson&trailer=true`, 'POST', { filter: `customerId:${bob}` })).text()
      expect(JSON.parse(ndjson.trim().split('\n').at(-1)!)).toEqual({ $end: true, count: 1 })
      const updated = await (await send(`${coll('e2e_orders')}/documents/many/update?filter=${encodeURIComponent(`customerId:${ada}`)}`, 'PATCH', { document: { $set: { status: 'open' } } })).json() as { modifiedCount: number }
      expect(updated.modifiedCount).toBe(2)
    })

    // plan 32: what the reference picker asks the target collection
    it('picker: searches the target by label fields and id prefix, labels several ids at once, needs the read grant', async () => {
      const search = async (body: unknown, query = '', headers = auth()) => fetch(`${coll('e2e_customers')}/documents/search?rowsPerPage=20${query}`, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      const projection = ['_id', 'name', 'title', 'label', 'email']
      // the filters exactly as utils/references.ts builds them
      const byName = await (await search({ filter: pickerQuery('AD'), projection }, '&filterCaseInsensitive=true')).json() as Array<Record<string, unknown>>
      expect(byName).toEqual([{ _id: { $oid: ada }, name: 'Ada' }])
      const byId = await (await search({ filter: `_id:${ada}*`, projection })).json() as Array<Record<string, unknown>>
      expect(byId.map(row => row.name)).toEqual(['Ada'])
      const labelled = await (await search({ filter: idsFilter([ada, bob]), projection, sort: ['name'] })).json() as Array<Record<string, unknown>>
      expect(labelled.map(row => row.name)).toEqual(['Ada', 'Bob'])

      await $fetch(`${base}/admin/roles`, { method: 'PUT', headers: auth(), body: { name: 'e2e-picker-role', isAdmin: false, collectionGrants: [{ name: 'e2e_orders', read: true, write: true, administrate: false, grantType: 'COLLECTION' }] } })
      try {
        await $fetch(`${base}/admin/users`, { method: 'PUT', headers: auth(), body: { userId: 'e2e-picker', password: 'e2e-picker-password', roles: ['e2e-picker-role'] } })
        const login = await $fetch<{ authToken: string }>(`${base}/auth/login`, { method: 'POST', body: { userId: 'e2e-picker', password: 'e2e-picker-password' } })
        expect((await search({ filter: 'name:*a*', projection }, '', { authorization: `Bearer ${login.authToken}` })).status).toBe(403)
      }
      finally {
        await send(`${base}/admin/users/e2e-picker`, 'DELETE')
        await send(`${base}/admin/roles/e2e-picker-role`, 'DELETE')
      }
    })

    it('answers referencedBy on the targets and the origin of every declared index', async () => {
      type Declaration = { referencedBy: Array<Record<string, unknown>>, indexes: Array<Record<string, unknown>> }
      const customers = await $fetch<Declaration>(`${coll('e2e_customers')}/declaration`, { headers: auth() })
      // (e2e_profiles of the 2.11 block refers to it too)
      expect(customers.referencedBy).toContainEqual(expect.objectContaining({ collection: 'e2e_orders', field: 'customerId', many: false }))
      const tags = await $fetch<Declaration>(`${coll('e2e_tags')}/declaration`, { headers: auth() })
      expect(tags.referencedBy).toEqual([expect.objectContaining({ collection: 'e2e_orders', field: 'tagIds', many: true })])
      const orders = await $fetch<Declaration>(`${coll('e2e_orders')}/declaration`, { headers: auth() })
      expect(orders.referencedBy).toEqual([])
      expect(orders.indexes).toContainEqual(expect.objectContaining({ name: 'mongocamp_idx_status_1', sparse: false, origin: 'declaration' }))
      // soft delete makes the unique index partial, and says so
      expect(orders.indexes).toContainEqual(expect.objectContaining({ name: 'mongocamp_idx_number_1', unique: true, partialFilterExpression: { deletedAt: null }, partialFilterFrom: 'softDelete' }))
    })

    it('tells every user the limits; a capped JSON export has the header; DELETE sets the default again', async () => {
      const limits = (await $fetch<{ limits: Record<string, number> }>(`${base}/system/capabilities`, { headers: auth() })).limits
      expect(limits).toMatchObject({ bodyMaxBytes: 67108864, pagingMaxRows: 0, exportMaxDocuments: 0, gridfsUploadMaxBytes: 0 })
      await send(`${base}/system/configurations/EXPORT_MAX_DOCUMENTS`, 'PATCH', { value: 1 })
      try {
        const json = await send(`${coll('e2e_orders')}/documents/export?format=json`, 'POST', {})
        expect(json.headers.get('x-export-max-documents')).toBe('1')
        expect(JSON.parse(await json.text())).toHaveLength(1)
        expect((await $fetch<{ limits: Record<string, number> }>(`${base}/system/capabilities`, { headers: auth() })).limits.exportMaxDocuments).toBe(1)
      }
      finally {
        expect((await send(`${base}/system/configurations/EXPORT_MAX_DOCUMENTS`, 'DELETE')).status).toBe(200)
      }
      const reset = await $fetch<{ value: number }>(`${base}/system/configurations/EXPORT_MAX_DOCUMENTS`, { headers: auth() })
      expect(reset.value).toBe(0)
      expect((await send(`${coll('e2e_orders')}/documents/export?format=json`, 'POST', {})).headers.get('x-export-max-documents')).toBeNull()
    })

    it('searches bucket files with Lucene in the body; PAGING_MAX_ROWS caps file lists too', async () => {
      const bucket = `${base}/mongodb/buckets/e2e_search`
      for (const name of ['Report.PDF', 'notes.txt']) {
        const form = new FormData()
        form.append('file', new Blob(['x'], { type: 'text/plain' }), name)
        expect((await fetch(`${bucket}/files`, { method: 'PUT', headers: auth(), body: form })).status).toBe(200)
      }
      try {
        const found = await (await send(`${bucket}/files/search?filterCaseInsensitive=true`, 'POST', { filter: 'filename:*report*' })).json() as Array<{ filename: string }>
        expect(found.map(file => file.filename)).toEqual(['Report.PDF'])
        await send(`${base}/system/configurations/PAGING_MAX_ROWS`, 'PATCH', { value: 1 })
        try {
          const capped = await send(`${bucket}/files/search?rowsPerPage=10`, 'POST', {})
          expect(capped.headers.get('x-pagination-rows-per-page')).toBe('1')
          expect(await capped.json()).toHaveLength(1)
        }
        finally {
          await send(`${base}/system/configurations/PAGING_MAX_ROWS`, 'DELETE')
        }
      }
      finally {
        await send(bucket, 'DELETE')
      }
    })
  })

  // Server 2.7/2.8 (plan 37, findings brain/project/mongocamp-server-2-8-behavior.md): fixes of what plans 33/35 found, and
  // the facts the module's 2.8 adoption relies on.
  describe('server 2.8 contract', () => {
    const coll = (name: string) => `${base}/mongodb/collections/${name}`
    const send = (url: string, method: string, body?: unknown, headers: Record<string, string> = auth()) => fetch(url, {
      method,
      headers: { ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const insert = async (name: string, body: unknown, headers: Record<string, string> = auth()) => {
      const response = await send(`${coll(name)}/documents`, 'PUT', body, headers)
      expect(response.status).toBe(200)
      return ((await response.json()) as { insertedIds: string[] }).insertedIds[0]!
    }
    const read = (name: string, id: string) => $fetch<Record<string, unknown>>(`${coll(name)}/documents/${id}`, { headers: auth() })
    const dateOf = (value: unknown) => (value as { $date: string }).$date

    it('copies without the declared mongocamp_idx_ indexes to an undeclared target and says how many it left out', async () => {
      const target = `zz_e2e_orders_copy_${Date.now()}`
      try {
        const copied = await (await send(`${coll('e2e_orders')}/copy`, 'POST', { target, withIndexes: true })).json() as Record<string, unknown>
        const indexNames = (await $fetch<Array<{ name: string }>>(`${coll(target)}/index`, { headers: auth() })).map(index => index.name)
        expect(indexNames.filter(name => name.startsWith('mongocamp_idx_'))).toEqual([])
        expect(copied).toMatchObject({ indexes: 0 })
        expect(copied.skippedIndexes).toBeGreaterThan(0)
      }
      finally {
        await send(coll(target), 'DELETE')
      }
    })

    it('answers 404 (code 27) for dropping an index that does not exist', async () => {
      const dropped = await send(`${coll('e2e_orders')}/index/no_such_index`, 'DELETE')
      expect(dropped.status).toBe(404)
      expect(await dropped.json()).toMatchObject({ code: 27 })
    })

    it('a full update (PATCH without /partial) asks the mode of the conflict document too', async () => {
      const id = await insert('e2e_versioned', { name: 'put', qty: 1 })
      const stale = await send(`${coll('e2e_versioned')}/documents/${id}?extendedJson=canonical`, 'PATCH', { name: 'put', qty: 2, _v: 7 })
      expect(stale.status).toBe(409)
      expect(((await stale.json()) as { current: Record<string, unknown> }).current).toMatchObject({ _id: { $oid: id }, qty: { $numberInt: '1' }, _v: { $numberInt: '0' } })
    })

    // plan 37 phase 4: the merge sends the version exactly as the canonical `current` holds it
    it('takes the version of a canonical conflict document back as the expected version (counter and timestamp)', async () => {
      const counted = await insert('e2e_versioned', { name: 'merge', qty: 1 })
      const countedUrl = `${coll('e2e_versioned')}/documents/${counted}/partial?extendedJson=canonical`
      const first = await send(countedUrl, 'PATCH', { qty: 2, _v: 5 })
      const counter = ((await first.json()) as { current: Record<string, unknown> }).current
      expect(counter._v).toEqual({ $numberInt: '0' })
      expect((await send(countedUrl, 'PATCH', { qty: 2, _v: counter._v })).status).toBe(200)

      const stamped = await insert('e2e_stamped', { name: 'merge' })
      const stampedUrl = `${coll('e2e_stamped')}/documents/${stamped}/partial?extendedJson=canonical`
      const stale = await send(stampedUrl, 'PATCH', { qty: 2, metaData: { updated: { $date: '2000-01-01T00:00:00Z' } } })
      expect(stale.status).toBe(409)
      const current = ((await stale.json()) as { current: { metaData: { updated: unknown } } }).current
      expect(current.metaData.updated).toEqual({ $date: { $numberLong: expect.stringMatching(/^\d+$/) } })
      const merged = await send(stampedUrl, 'PATCH', { 'qty': 2, 'metaData.updated': current.metaData.updated })
      expect(merged.status).toBe(200)
    })

    it('tells where a configuration comes from and what its default is; secrets mask the default too', async () => {
      type Configuration = { key: string, value: unknown, source: string, isDefault: boolean, defaultValue?: unknown }
      const one = (key: string) => $fetch<Configuration>(`${base}/system/configurations/${key}`, { headers: auth() })
      expect(await one('EXPORT_MAX_DOCUMENTS')).toMatchObject({ value: 0, defaultValue: 0, isDefault: true })
      await send(`${base}/system/configurations/EXPORT_MAX_DOCUMENTS`, 'PATCH', { value: 5 })
      try {
        expect(await one('EXPORT_MAX_DOCUMENTS')).toMatchObject({ value: 5, source: 'patched', defaultValue: 0, isDefault: false })
      }
      finally {
        await send(`${base}/system/configurations/EXPORT_MAX_DOCUMENTS`, 'DELETE')
      }
      expect(await one('EXPORT_MAX_DOCUMENTS')).toMatchObject({ value: 0, isDefault: true })
      const all = await $fetch<Configuration[]>(`${base}/system/configurations`, { headers: auth() })
      const byKey = new Map(all.map(item => [item.key, item]))
      // the fixture sets the database through the module options; an environment variable wins over them (CI sets
      // CONNECTION_DATABASE, see .github/workflows/ci.yml)
      expect(byKey.get('CONNECTION_DATABASE')).toMatchObject({ source: process.env.CONNECTION_DATABASE ? 'env' : 'option' })
      // a generated default has no defaultValue
      expect(byKey.get('AUTH_SECRET')).not.toHaveProperty('defaultValue')
      for (const item of all) expect(['env', 'option', 'patched', 'stored', 'default']).toContain(item.source)
    })

    it('answers the version of the server core', async () => {
      const version = await $fetch<{ name: string, version: string, core: { name: string, version: string } }>(`${base}/version`)
      expect(version.core).toEqual({ name: '@sfxcode/mongocamp-server-core', version: coreVersion })
    })

    it('exposes the cursor header through CORS and denies $collStats/$indexStats by default', async () => {
      const cors = await $fetch<{ value: string[] }>(`${base}/system/configurations/CORS_HEADERS_EXPOSED`, { headers: auth() })
      expect(cors.value).toContain('x-pagination-next')
      for (const stage of ['$indexStats', '$collStats']) {
        const denied = await send(`${coll('e2e_orders')}/aggregate`, 'POST', { pipeline: [{ stage, value: stage === '$collStats' ? { count: {} } : {} }], allowDiskUse: false })
        expect(denied.status).toBe(403)
        expect(await denied.json()).toMatchObject({ code: 4031 })
      }
    })

    describe('non-ASCII file names', () => {
      const bucket = `${base}/mongodb/buckets/e2e_names`
      const upload = async (name: string, query = '') => {
        const form = new FormData()
        form.append('file', new Blob(['x'], { type: 'text/plain' }), name)
        return ((await (await fetch(`${bucket}/files${query}`, { method: 'PUT', headers: auth(), body: form })).json()) as { insertedIds: string[] }).insertedIds[0]!
      }
      const filename = async (id: string) => (await $fetch<{ filename: string }>(`${bucket}/files/${id}`, { headers: auth() })).filename

      it('names a download with filename* (RFC 5987) and an ASCII fallback', async () => {
        const id = await upload('plain.txt')
        expect((await send(`${bucket}/files/${id}`, 'PATCH', { filename: 'Übersicht "1".txt' })).status).toBe(200)
        const file = await fetch(`${bucket}/files/${id}/file`, { headers: auth() })
        expect(file.headers.get('content-disposition')).toBe(`attachment; filename="Ubersicht \\"1\\".txt"; filename*=UTF-8''%C3%9Cbersicht%20%221%22.txt`)
      })

      // Fixed by server 3.2 (2.8–3.1 read the multipart part's filename as latin1, so a UTF-8 name — what browsers send —
      // was stored garbled). `useMongocampFiles` still sends `fileName: file.name` too; both must keep the name.
      it('stores a UTF-8 multipart filename as sent, and the fileName query too', async () => {
        expect(await filename(await upload('Übersicht.txt'))).toBe('Übersicht.txt')
        expect(await filename(await upload('Übersicht.txt', `?fileName=${encodeURIComponent('Übersicht.txt')}`))).toBe('Übersicht.txt')
      })

      it('removes the bucket', async () => {
        await send(bucket, 'DELETE')
      })
    })

    it('declares the preserve flags; the owner part leaves its flag out', async () => {
      const declaration = await $fetch<Record<string, unknown>>(`${coll('e2e_preserved')}/declaration`, { headers: auth() })
      expect(declaration).toMatchObject({
        timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt', createdBy: 'createdBy', updatedBy: 'updatedBy', preserveOnInsert: true, preserveOnUpdate: true },
        owner: { field: 'owner', read: 'all' },
      })
      // KNOWN SERVER GAP (2.8.0): `owner.preserveOnInsert` is honoured (next test) but not answered
      expect(declaration.owner).not.toHaveProperty('preserveOnInsert')
      const stamped = await $fetch<Record<string, unknown>>(`${coll('e2e_stamped')}/declaration`, { headers: auth() })
      expect(stamped.timestamps).not.toHaveProperty('preserveOnInsert')
    })

    describe('preserve and act-as (needs a non-admin user)', () => {
      const user = 'e2e-preserve-user'
      const role = 'e2e-preserve-role'
      let userAuth: Record<string, string> = {}

      it('creates the user', async () => {
        await $fetch(`${base}/admin/roles`, { method: 'PUT', headers: auth(), body: { name: role, isAdmin: false, collectionGrants: [{ name: 'e2e_preserved', read: true, write: true, administrate: false, grantType: 'COLLECTION' }] } })
        await $fetch(`${base}/admin/users`, { method: 'PUT', headers: auth(), body: { userId: user, password: 'e2e-preserve-password', roles: [role] } })
        const login = await $fetch<{ authToken: string }>(`${base}/auth/login`, { method: 'POST', body: { userId: user, password: 'e2e-preserve-password' } })
        userAuth = { authorization: `Bearer ${login.authToken}` }
      })

      const sent = { createdAt: { $date: '2001-02-03T04:05:06Z' }, updatedAt: { $date: '2001-02-03T04:05:06Z' }, createdBy: 'importer', updatedBy: 'importer', owner: 'someone' }

      it('an administrator insert keeps the sent creation fields and owner; missing ones are written as usual', async () => {
        const kept = await read('e2e_preserved', await insert('e2e_preserved', { name: 'kept', ...sent }))
        expect(kept).toMatchObject({ createdBy: 'importer', updatedBy: 'importer', owner: 'someone' })
        expect(dateOf(kept.createdAt).startsWith('2001-02-03')).toBe(true)
        const usual = await read('e2e_preserved', await insert('e2e_preserved', { name: 'usual' }))
        expect(usual).toMatchObject({ createdBy: 'e2e-admin', owner: 'e2e-admin' })
        expect(dateOf(usual.createdAt).startsWith('2001')).toBe(false)
      })

      it('a non-administrator insert cannot send them', async () => {
        const id = await insert('e2e_preserved', { name: 'user', ...sent }, userAuth)
        const doc = await read('e2e_preserved', id)
        expect(doc).toMatchObject({ createdBy: user, updatedBy: user, owner: user })
        expect(dateOf(doc.createdAt).startsWith('2001')).toBe(false)
      })

      it('an update keeps the sent updatedAt/updatedBy only with X-MONGOCAMP-KEEP-TIMESTAMPS', async () => {
        const id = await insert('e2e_preserved', { name: 'upd' })
        const url = `${coll('e2e_preserved')}/documents/${id}/partial`
        const change = { qty: 1, updatedAt: { $date: '2002-01-01T00:00:00Z' }, updatedBy: 'script' }
        expect((await send(url, 'PATCH', change)).status).toBe(200)
        const plain = await read('e2e_preserved', id)
        expect(plain.updatedBy).toBe('e2e-admin')
        expect(dateOf(plain.updatedAt).startsWith('2002')).toBe(false)
        expect((await send(url, 'PATCH', { ...change, qty: 2 }, { ...auth(), 'X-MONGOCAMP-KEEP-TIMESTAMPS': 'true' })).status).toBe(200)
        const keptUpdate = await read('e2e_preserved', id)
        expect(keptUpdate).toMatchObject({ qty: 2, updatedBy: 'script', createdBy: 'e2e-admin' })
        expect(dateOf(keptUpdate.updatedAt).startsWith('2002-01-01')).toBe(true)
        // a non-administrator's header is ignored (on a document it owns — writes are the owner's)
        const own = await insert('e2e_preserved', { name: 'own' }, userAuth)
        expect((await send(`${coll('e2e_preserved')}/documents/${own}/partial`, 'PATCH', change, { ...userAuth, 'X-MONGOCAMP-KEEP-TIMESTAMPS': 'true' })).status).toBe(200)
        const ignored = await read('e2e_preserved', own)
        expect(ignored).toMatchObject({ qty: 1, updatedBy: user })
        expect(dateOf(ignored.updatedAt).startsWith('2002')).toBe(false)
        // and another user's document is not found for it (404, not 403)
        expect((await send(url, 'PATCH', { qty: 9 }, userAuth)).status).toBe(404)
      })

      it('X-AUTH-ACT-AS: an administrator writes as the user; a non-administrator 403, an unknown user 401', async () => {
        const id = await insert('e2e_preserved', { name: 'acting' }, { ...auth(), 'X-AUTH-ACT-AS': user })
        expect(await read('e2e_preserved', id)).toMatchObject({ createdBy: user, owner: user })
        expect((await send(`${coll('e2e_preserved')}/documents`, 'PUT', { name: 'x' }, { ...userAuth, 'X-AUTH-ACT-AS': 'e2e-admin' })).status).toBe(403)
        expect((await send(`${coll('e2e_preserved')}/documents`, 'PUT', { name: 'x' }, { ...auth(), 'X-AUTH-ACT-AS': 'no-such-user' })).status).toBe(401)
      })

      it('removes the user and the documents', async () => {
        await send(`${base}/admin/users/${user}`, 'DELETE')
        await send(`${base}/admin/roles/${role}`, 'DELETE')
        await send(`${coll('e2e_preserved')}/documents/many/delete?matchAll=true`, 'DELETE')
      })
    })
  })

  // Server 2.9–2.11 (plan 38, findings brain/project/mongocamp-server-2-11-behavior.md). Fixtures: e2e_search, e2e_views,
  // e2e_drafts, e2e_access, e2e_tenant, e2e_profiles, the declared bucket mongocamp/buckets/e2e_avatars and the migration
  // mongocamp/migrations/2026-12-03-e2e-noop.
  describe('server 2.11 contract', () => {
    const coll = (name: string) => `${base}/mongodb/collections/${name}`
    const send = (url: string, method: string, body?: unknown, headers: Record<string, string> = auth()) => fetch(url, {
      method,
      headers: { ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const json = async (response: Response) => JSON.parse(await response.text()) as Record<string, unknown> & Array<Record<string, unknown>>
    const insert = async (name: string, body: unknown, headers: Record<string, string> = auth()) => {
      const response = await send(`${coll(name)}/documents`, 'PUT', body, headers)
      expect(response.status).toBe(200)
      return ((await response.json()) as { insertedIds: string[] }).insertedIds[0]!
    }
    const clear = (name: string) => send(`${coll(name)}/documents/many/delete?matchAll=true`, 'DELETE')
    const declaration = (name: string) => $fetch<Record<string, unknown>>(`${coll(name)}/declaration`, { headers: auth() })
    const oid = (value: unknown) => (value as { $oid: string }).$oid
    const anonymous = { authorization: '' }

    it('runs server core 2.11 or later', () => {
      const [major, minor] = coreVersion.split('.').map(Number)
      expect(major! > 2 || (major === 2 && minor! >= 11)).toBe(true)
    })

    it('2.9: an empty api key is stored as no key', async () => {
      const user = 'e2e-empty-key'
      try {
        const added = await json(await send(`${base}/admin/users`, 'PUT', { userId: user, password: 'pw-123456', apiKey: '', roles: [] }))
        expect(added.apiKey).toBeNull()
      }
      finally {
        await send(`${base}/admin/users/${user}`, 'DELETE')
      }
    })

    describe('declaration parts', () => {
      it('search: weighted fields, language, a managed text index with origin search', async () => {
        const answer = await declaration('e2e_search')
        expect(answer.search).toEqual({ fields: { title: 10, body: 1 }, language: 'english' })
        expect(answer.indexes).toEqual([{ name: 'mongocamp_idx_search', key: { title: 'text', body: 'text' }, unique: false, sparse: false, origin: 'search' }])
      })

      it('views: name, hasParams and the description only when given (no pipeline)', async () => {
        expect((await declaration('e2e_views')).views).toEqual([
          { name: 'byStatus', hasParams: true, description: 'Documents of one status' },
          { name: 'totals', hasParams: false },
        ])
      })

      it('drafts: readers as a rule summary; the five draft fields are system fields', async () => {
        const answer = await declaration('e2e_drafts')
        expect(answer.drafts).toEqual({ readers: { kind: 'all' } })
        expect(answer.systemFields).toEqual(['_status', '_draft', '_draftReplace', 'publishedAt', 'publishedBy'])
      })

      it('access: one summary per operation (`delete`, not `_delete`), functions as custom; field rules are not answered', async () => {
        const answer = await declaration('e2e_access')
        expect(answer.access).toEqual({
          read: { kind: 'all' },
          create: { kind: 'roles', roles: ['e2e-access-writer'] },
          update: { kind: 'custom' },
          delete: { kind: 'none' },
          adminBypass: true,
        })
        expect(answer).not.toHaveProperty('fields')
      })

      it('tenant: field and adminBypass (the function stays on the server), a system field, an index with origin tenant', async () => {
        const answer = await declaration('e2e_tenant')
        expect(answer.tenant).toEqual({ field: 'tenantId', adminBypass: true })
        expect(answer.systemFields).toEqual(['tenantId'])
        expect(answer.indexes).toContainEqual(expect.objectContaining({ name: 'mongocamp_idx_tenantId_1', origin: 'tenant' }))
      })

      it('a file reference is a ref with `bucket`; its `collection` is the files collection', async () => {
        expect((await declaration('e2e_profiles')).refs).toEqual([
          { field: 'avatarId', collection: 'e2e_avatars.files', bucket: 'e2e_avatars', many: false },
          { field: 'customerId', collection: 'e2e_customers', many: false },
        ])
      })
    })

    describe('full-text search (q)', () => {
      it('fills the collection', async () => {
        await clear('e2e_search')
        await insert('e2e_search', { name: 's1', title: 'Apple pie recipe', body: 'sweet' })
        await insert('e2e_search', { name: 's2', title: 'Banana', body: 'apple and banana bread' })
        await insert('e2e_search', { name: 's3', title: 'Cherry', body: 'nothing here' })
      })

      it('list: best match first (title weighs more), paged by page number, a sort overrides the relevance', async () => {
        const ranked = await send(`${coll('e2e_search')}/documents?q=apple&rowsPerPage=1`, 'GET')
        expect(ranked.headers.get('x-pagination-count-rows')).toBe('2')
        expect(ranked.headers.get('x-pagination-next')).toBeNull()
        expect((await json(ranked)).map(row => row.name)).toEqual(['s1'])
        expect((await json(await send(`${coll('e2e_search')}/documents?q=apple&rowsPerPage=1&page=2`, 'GET'))).map(row => row.name)).toEqual(['s2'])
        expect((await json(await send(`${coll('e2e_search')}/documents?q=apple&sort=-name`, 'GET'))).map(row => row.name)).toEqual(['s2', 's1'])
      })

      it('combines with a Lucene filter; count takes q (GET and POST)', async () => {
        expect((await json(await send(`${coll('e2e_search')}/documents?q=apple&filter=name:s2`, 'GET'))).map(row => row.name)).toEqual(['s2'])
        expect(await json(await send(`${coll('e2e_search')}/documents/count?q=apple`, 'GET'))).toEqual({ count: 2 })
        expect(await json(await send(`${coll('e2e_search')}/documents/count?q=apple`, 'POST', {}))).toEqual({ count: 2 })
      })

      // KNOWN SERVER GAP (2.11.0): export and aggregate ignore q (query parameter and body) — they answer every document.
      // The module must not offer "export all matching" / "aggregate this filter" while a search is active.
      it('export and aggregate ignore q', async () => {
        const exported = await (await send(`${coll('e2e_search')}/documents/export?q=apple&format=ndjson&trailer=true`, 'POST', { q: 'apple' })).text()
        expect(exported.trim().split('\n').at(-1)).toBe('{"$end":true,"count":3}')
        const aggregated = await send(`${coll('e2e_search')}/aggregate?q=apple`, 'POST', { pipeline: [], allowDiskUse: false })
        expect(aggregated.headers.get('x-pagination-count-rows')).toBe('3')
      })

      it('q on a collection without search is a 400 (code -1)', async () => {
        const refused = await send(`${coll('e2e_views')}/documents?q=apple`, 'GET')
        expect(refused.status).toBe(400)
        expect(await json(refused)).toMatchObject({ code: -1, msg: expect.stringContaining('has no full-text search') })
      })
    })

    describe('declared views', () => {
      it('fills the collection', async () => {
        await clear('e2e_views')
        await insert('e2e_views', { name: 'v1', status: 'open', qty: 2 })
        await insert('e2e_views', { name: 'v2', status: 'open', qty: 3 })
        await insert('e2e_views', { name: 'v3', status: 'done', qty: 5 })
      })

      it('runs a view with params: paging headers like a list, relaxed by default, canonical on request', async () => {
        const paged = await send(`${coll('e2e_views')}/views/byStatus?rowsPerPage=1`, 'POST', { params: { status: 'open' } })
        expect(paged.status).toBe(200)
        expect(paged.headers.get('x-pagination-count-rows')).toBe('2')
        expect(await json(paged)).toEqual([expect.objectContaining({ name: 'v1', qty: 2 })])
        const canonical = await json(await send(`${coll('e2e_views')}/views/byStatus?extendedJson=canonical`, 'POST', { params: { status: 'open' } }))
        // server 3.0 stores a plain whole number as Int64 (2.11: Int32)
        expect(canonical[0]).toMatchObject({ qty: { $numberLong: '2' } })
      })

      it('runs a view without params; count=none drops the count header', async () => {
        expect(await json(await send(`${coll('e2e_views')}/views/totals`, 'POST', {}))).toEqual([{ _id: 'done', qty: 5 }, { _id: 'open', qty: 5 }])
        expect((await send(`${coll('e2e_views')}/views/totals?count=none`, 'POST', {})).headers.get('x-pagination-count-rows')).toBeNull()
      })

      it('bad or missing params: 400 code 4010 with issues; an unknown view (or undeclared collection) 404', async () => {
        for (const body of [{ params: {} }, undefined]) {
          const refused = await send(`${coll('e2e_views')}/views/byStatus`, 'POST', body)
          expect(refused.status).toBe(400)
          expect(await json(refused)).toMatchObject({ code: 4010, issues: [{ path: 'status', message: 'is required' }] })
        }
        expect((await send(`${coll('e2e_views')}/views/nope`, 'POST', {})).status).toBe(404)
        expect((await send(`${coll(collection)}/views/nope`, 'POST', {})).status).toBe(404)
      })
    })

    describe('drafts and version restore', () => {
      let id = ''
      const working = async () => json(await send(`${coll('e2e_drafts')}/documents/${id}?drafts=true`, 'GET'))
      const history = async () => json(await send(`${coll('e2e_drafts')}/documents/${id}/history`, 'GET'))

      it('a new document is a draft: hidden from reads, seen with drafts=true', async () => {
        await clear('e2e_drafts')
        id = await insert('e2e_drafts', { name: 'd1', qty: 1 })
        expect((await send(`${coll('e2e_drafts')}/documents/${id}`, 'GET')).status).toBe(404)
        expect(await json(await send(`${coll('e2e_drafts')}/documents`, 'GET'))).toEqual([])
        expect(await working()).toEqual({ _id: { $oid: id }, name: 'd1', qty: 1, _status: 'draft' })
        expect(await json(await send(`${coll('e2e_drafts')}/documents/count?drafts=true`, 'GET'))).toEqual({ count: 1 })
      })

      it('discard without changes is a 400; publish sets _status, publishedAt, publishedBy (and is repeatable)', async () => {
        expect((await send(`${coll('e2e_drafts')}/documents/${id}/discard-draft`, 'POST')).status).toBe(400)
        expect((await send(`${coll('e2e_drafts')}/documents/${id}/publish`, 'POST')).status).toBe(200)
        expect(await json(await send(`${coll('e2e_drafts')}/documents/${id}`, 'GET'))).toMatchObject({ _status: 'published', publishedBy: 'e2e-admin', publishedAt: { $date: expect.any(String) } })
        expect((await send(`${coll('e2e_drafts')}/documents/${id}/publish`, 'POST')).status).toBe(200)
      })

      // KNOWN SERVER GAP (2.11.0): after a partial update the working copy (drafts=true) has the change merged but no marker,
      // so a client cannot tell it from the published state without reading both; after a replace `_draft`/`_draftReplace`
      // stay in the working copy.
      it('an edit of a published document goes to the working copy; partial and replace answer it differently', async () => {
        expect((await send(`${coll('e2e_drafts')}/documents/${id}/partial`, 'PATCH', { qty: 2 })).status).toBe(200)
        expect(await json(await send(`${coll('e2e_drafts')}/documents/${id}`, 'GET'))).toMatchObject({ qty: 1 })
        const partial = await working()
        expect(partial).toMatchObject({ qty: 2, _status: 'published' })
        expect(partial).not.toHaveProperty('_draft')
        expect((await send(`${coll('e2e_drafts')}/documents/${id}`, 'PATCH', { name: 'd1', qty: 3, extra: true })).status).toBe(200)
        expect(await working()).toMatchObject({ qty: 3, extra: true, _draftReplace: true, _draft: { name: 'd1', qty: 3, extra: true } })
      })

      it('discard drops the working copy; unpublish hides the document again (repeatable)', async () => {
        expect((await send(`${coll('e2e_drafts')}/documents/${id}/discard-draft`, 'POST')).status).toBe(200)
        expect(await working()).toMatchObject({ qty: 1, _status: 'published' })
        expect((await send(`${coll('e2e_drafts')}/documents/${id}/unpublish`, 'POST')).status).toBe(200)
        expect((await send(`${coll('e2e_drafts')}/documents/${id}/unpublish`, 'POST')).status).toBe(200)
        expect((await send(`${coll('e2e_drafts')}/documents/${id}`, 'GET')).status).toBe(404)
        expect(await working()).toMatchObject({ _status: 'draft' })
      })

      it('audits publish, unpublish and discardDraft; the collection history filters by them', async () => {
        const operations = (await history()).map(entry => entry.operation)
        for (const operation of ['insert', 'publish', 'discardDraft', 'unpublish']) expect(operations).toContain(operation)
        const filtered = await json(await send(`${coll('e2e_drafts')}/history?operation=discardDraft`, 'GET'))
        expect(filtered.every(entry => entry.operation === 'discardDraft')).toBe(true)
      })

      it('drafts on a collection without drafts: 400 for the read and for publish', async () => {
        expect((await send(`${coll('e2e_views')}/documents?drafts=true`, 'GET')).status).toBe(400)
        expect((await send(`${coll('e2e_views')}/documents/${id}/publish`, 'POST')).status).toBe(400)
      })

      it('restores the content after (default) or before an audit record, keeping the drafts state; an unknown record is a 404', async () => {
        expect((await send(`${coll('e2e_drafts')}/documents/${id}/partial`, 'PATCH', { qty: 9 })).status).toBe(200)
        expect(await working()).toMatchObject({ qty: 9, _status: 'draft' })
        const publish = (await history()).findLast(entry => entry.operation === 'publish')!
        expect((await send(`${coll('e2e_drafts')}/documents/${id}/history/${oid(publish._id)}/restore`, 'POST')).status).toBe(200)
        // the draft fields are server-owned: a restore puts the content back, not the published state
        expect(await working()).toMatchObject({ qty: 1, _status: 'draft' })
        expect((await send(`${coll('e2e_drafts')}/documents/${id}/history/${oid(publish._id)}/restore?state=before`, 'POST')).status).toBe(200)
        const latest = (await history())[0]!
        expect(latest).toMatchObject({ operation: 'restore', restoredFrom: { $oid: oid(publish._id) } })
        expect((await send(`${coll('e2e_drafts')}/documents/${id}/history/${'0'.repeat(24)}/restore`, 'POST')).status).toBe(404)
      })

      it('restoring a deleted document inserts it again (answered with matchedCount 0)', async () => {
        expect((await send(`${coll('e2e_drafts')}/documents/${id}`, 'DELETE')).status).toBe(200)
        const created = (await history()).find(entry => entry.operation === 'insert')!
        const restored = await json(await send(`${coll('e2e_drafts')}/documents/${id}/history/${oid(created._id)}/restore`, 'POST'))
        expect(restored).toMatchObject({ matchedCount: 0, upsertedIds: [id] })
        expect(await working()).toEqual({ _id: { $oid: id }, name: 'd1', qty: 1, _status: 'draft' })
      })
    })

    describe('access rules, field rules, tenant (needs non-admin users)', () => {
      const writerRole = 'e2e-access-writer'
      const plainRole = 'e2e-access-plain'
      let writer: Record<string, string> = {}
      let plain: Record<string, string> = {}
      let locked = ''

      it('creates the users', async () => {
        const grant = (name: string, write = true) => ({ name, read: true, write, administrate: false, grantType: 'COLLECTION' })
        await send(`${base}/admin/roles`, 'PUT', { name: writerRole, isAdmin: false, collectionGrants: [grant('e2e_access'), grant('e2e_tenant'), grant('e2e_drafts')] })
        await send(`${base}/admin/roles`, 'PUT', { name: plainRole, isAdmin: false, collectionGrants: [grant('e2e_access'), grant('e2e_drafts', false)] })
        const login = async (userId: string, role: string) => {
          await send(`${base}/admin/users`, 'PUT', { userId, password: 'pw-123456', roles: [role] })
          return { authorization: `Bearer ${(await $fetch<{ authToken: string }>(`${base}/auth/login`, { method: 'POST', body: { userId, password: 'pw-123456' } })).authToken}` }
        }
        writer = await login('e2e-access-w', writerRole)
        plain = await login('e2e-access-p', plainRole)
        await clear('e2e_access')
        await clear('e2e_tenant')
        locked = await insert('e2e_access', { name: 'locked-e2e-access-w', salary: 100 })
      })

      it('a field rule hides the field from rows and refuses filters/sorts on it with 403 code 4033', async () => {
        expect(await json(await send(`${coll('e2e_access')}/documents`, 'GET', undefined, writer))).toEqual([{ _id: { $oid: locked }, name: 'locked-e2e-access-w' }])
        for (const query of ['filter=salary:100', 'sort=salary']) {
          const refused = await send(`${coll('e2e_access')}/documents?${query}`, 'GET', undefined, writer)
          expect(refused.status).toBe(403)
          expect(await json(refused)).toMatchObject({ code: 4033 })
        }
        const write = await send(`${coll('e2e_access')}/documents`, 'PUT', { name: 'w', salary: 5 }, writer)
        expect(write.status).toBe(403)
        expect(await json(write)).toMatchObject({ code: 4033, issues: [{ path: 'salary', message: 'not writable for this user' }] })
      })

      // KNOWN SERVER GAP (2.11.0): fields/detail still lists a field hidden by a field rule — the filter builder would offer
      // it and the server then refuses the filter (4033).
      it('fields/detail lists the hidden field', async () => {
        const fields = (await json(await send(`${coll('e2e_access')}/fields/detail`, 'GET', undefined, writer))).map(field => field.path)
        expect(fields).toContain('salary')
      })

      it('access rules: create by role, delete by nobody, update by a filter (outside it = 404); 403 code 4033', async () => {
        await insert('e2e_access', { name: 'by-writer' }, writer)
        const created = await send(`${coll('e2e_access')}/documents`, 'PUT', { name: 'by-plain' }, plain)
        expect(created.status).toBe(403)
        expect(await json(created)).toMatchObject({ code: 4033 })
        const removed = await send(`${coll('e2e_access')}/documents/${locked}`, 'DELETE', undefined, writer)
        expect(removed.status).toBe(403)
        expect(await json(removed)).toMatchObject({ code: 4033 })
        expect((await send(`${coll('e2e_access')}/documents/${locked}/partial`, 'PATCH', { name: 'x' }, writer)).status).toBe(404)
      })

      it('/auth/permissions does not reflect access rules (grants only)', async () => {
        expect(await json(await send(`${base}/auth/permissions`, 'GET', undefined, plain))).toContainEqual({ name: 'e2e_access', read: true, write: true, administrate: false })
      })

      it('tenant: the server sets the tenant field; an administrator (no tenant) sees every tenant', async () => {
        await insert('e2e_tenant', { name: 't1' }, writer)
        expect(await json(await send(`${coll('e2e_tenant')}/documents`, 'GET', undefined, writer))).toEqual([expect.objectContaining({ name: 't1', tenantId: 'acme' })])
        expect(await json(await send(`${coll('e2e_tenant')}/documents`, 'GET'))).toEqual([expect.objectContaining({ tenantId: 'acme' })])
      })

      it('drafts=true needs the write grant (403 code 4033)', async () => {
        const refused = await send(`${coll('e2e_drafts')}/documents?drafts=true`, 'GET', undefined, plain)
        expect(refused.status).toBe(403)
        expect(await json(refused)).toMatchObject({ code: 4033 })
        expect((await send(`${coll('e2e_drafts')}/documents?drafts=true`, 'GET', undefined, writer)).status).toBe(200)
      })

      it('backups and migrations are for administrators (403 code 4011); health/ready for everyone', async () => {
        for (const path of ['system/backups', 'system/migrations']) {
          const refused = await send(`${base}/${path}`, 'GET', undefined, writer)
          expect(refused.status).toBe(403)
          expect(await json(refused)).toMatchObject({ code: 4011 })
        }
        expect((await send(`${base}/health/ready`, 'GET', undefined, writer)).status).toBe(200)
      })

      it('removes the users', async () => {
        for (const user of ['e2e-access-w', 'e2e-access-p']) await send(`${base}/admin/users/${user}`, 'DELETE')
        for (const role of [writerRole, plainRole]) await send(`${base}/admin/roles/${role}`, 'DELETE')
        await clear('e2e_access')
        await clear('e2e_tenant')
      })
    })

    describe('declared bucket, file references, signed links', () => {
      const bucket = `${base}/mongodb/buckets/e2e_avatars`
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
      const upload = (name: string, type: string, bytes: BlobPart) => {
        const form = new FormData()
        form.append('file', new Blob([bytes], { type }), name)
        return fetch(`${bucket}/files?fileName=${encodeURIComponent(name)}`, { method: 'PUT', headers: auth(), body: form })
      }
      let fileId = ''

      it('accepts a declared type and refuses other content with 415 code 4151 (checked by content)', async () => {
        const accepted = await upload('dot.png', 'image/png', new Uint8Array(png))
        expect(accepted.status).toBe(200)
        fileId = ((await accepted.json()) as { insertedIds: string[] }).insertedIds[0]!
        const refused = await upload('x.pdf', 'application/pdf', '%PDF-1.4 nothing')
        expect(refused.status).toBe(415)
        expect(await json(refused)).toMatchObject({ code: 4151 })
      })

      // KNOWN SERVER GAP (2.11.0): the bucket information says `declared` and `referencedBy`, but not the declared limits,
      // types or variants — a client cannot build `accept` or a thumbnail size from it.
      it('bucket information: declared and referencedBy, no types or variants', async () => {
        const info = await json(await send(bucket, 'GET'))
        expect(info).toMatchObject({ declared: true, referencedBy: [{ collection: 'e2e_profiles', database: expect.any(String), field: 'avatarId', many: false }] })
        for (const key of ['mimeTypes', 'variants', 'maxBytes']) expect(info).not.toHaveProperty(key)
      })

      // `sharp` is a dev dependency since plan 38 phase 14, so the variants are made; without it the server answers 501 code
      // 5013 (recorded in brain/project/mongocamp-server-2-11-behavior.md, pinned by the unit tests of utils/imageVariants)
      it('image variants: an undeclared size is a 400; a declared size or preset comes back in the declared format', async () => {
        expect((await send(`${bucket}/files/${fileId}/file?w=33`, 'GET')).status).toBe(400)
        for (const query of ['w=32&format=webp', 'preset=thumb']) {
          const variant = await send(`${bucket}/files/${fileId}/file?${query}`, 'GET')
          expect(variant.status).toBe(200)
          expect(variant.headers.get('content-type')).toBe('image/webp')
        }
      })

      it('a signed link: url relative to the API, downloads without auth; revoke ⇒ 403 code 4034; too long ⇒ 400', async () => {
        const link = await json(await send(`${bucket}/files/${fileId}/link`, 'POST', { expiresIn: '2m' }))
        expect(link).toEqual({ token: expect.any(String), url: `/files/signed/${link.token as string}`, expiresAt: expect.any(String) })
        const download = await send(`${base}${link.url as string}`, 'GET', undefined, anonymous)
        expect(download.status).toBe(200)
        expect(download.headers.get('content-type')).toBe('image/png')
        expect(download.headers.get('content-disposition')).toBe('inline; filename="dot.png"')
        const fallback = await json(await send(`${bucket}/files/${fileId}/link`, 'POST'))
        expect(Date.parse(fallback.expiresAt as string) - Date.now()).toBeGreaterThan(55 * 60_000)
        expect((await send(`${bucket}/files/${fileId}/link`, 'POST', { expiresIn: '400d' })).status).toBe(400)
        expect((await send(`${bucket}/links`, 'DELETE')).status).toBe(200)
        const revoked = await send(`${base}${link.url as string}`, 'GET', undefined, anonymous)
        expect(revoked.status).toBe(403)
        expect(await json(revoked)).toMatchObject({ code: 4034 })
      })

      it('expand of a file reference: file information with a signed link (expandLinkSeconds), uploadDate as $string', async () => {
        await clear('e2e_profiles')
        const id = await insert('e2e_profiles', { name: 'p', avatarId: { $oid: fileId } })
        const row = await json(await send(`${coll('e2e_profiles')}/documents/${id}?expand=avatarId`, 'GET'))
        expect(row.avatarId).toEqual({ _id: fileId, filename: 'dot.png', length: png.length, chunkSize: expect.any(Number), uploadDate: { $string: expect.any(String) }, metadata: {}, link: expect.stringMatching(/^\/files\/signed\//) })
      })

      it('removes the bucket and the profiles', async () => {
        await clear('e2e_profiles')
        await send(bucket, 'DELETE')
      })
    })

    describe('health, rate limits, migrations, backups', () => {
      it('health: live and ready answer without a login', async () => {
        expect(await json(await send(`${base}/health/live`, 'GET', undefined, anonymous))).toEqual({ status: 'ok', checks: [] })
        expect(await json(await send(`${base}/health/ready`, 'GET', undefined, anonymous))).toEqual({
          status: 'ok',
          checks: [{ name: 'mongodb', ok: true }, { name: 'migrations', ok: true }, { name: 'shutdown', ok: true }],
        })
      })

      it('capabilities name the rate limits (empty = off; server 3.0 limits failed logins by default)', async () => {
        const capabilities = await json(await send(`${base}/system/capabilities`, 'GET'))
        expect(capabilities.limits).toMatchObject({ rateLimitLogin: '10/15m', rateLimitRequests: '' })
      })

      it('failed logins over RATE_LIMIT_LOGIN: 429 code 4291 with Retry-After, also for the right password', async () => {
        const user = 'e2e-rate-limited'
        await send(`${base}/admin/users`, 'PUT', { userId: user, password: 'pw-123456', roles: [] })
        await send(`${base}/system/configurations/RATE_LIMIT_LOGIN`, 'PATCH', { value: '2/1m' })
        try {
          expect((await json(await send(`${base}/system/capabilities`, 'GET'))).limits).toMatchObject({ rateLimitLogin: '2/1m' })
          const login = (password: string) => send(`${base}/auth/login`, 'POST', { userId: user, password }, anonymous)
          expect((await login('wrong')).status).toBe(401)
          expect((await login('wrong')).status).toBe(401)
          const limited = await login('pw-123456')
          expect(limited.status).toBe(429)
          expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0)
          expect(await json(limited)).toMatchObject({ code: 4291 })
        }
        finally {
          await send(`${base}/system/configurations/RATE_LIMIT_LOGIN`, 'DELETE')
          await send(`${base}/admin/users/${user}`, 'DELETE')
        }
      })

      it('lists the migrations with their state and record; a run with nothing pending applies nothing', async () => {
        expect(await json(await send(`${base}/system/migrations`, 'GET'))).toContainEqual({
          id: '2026-12-03-e2e-noop',
          description: 'e2e: nothing to change',
          state: 'applied',
          defined: true,
          reversible: false,
          record: expect.objectContaining({ checksum: expect.any(String), durationMs: expect.any(Number), startedAt: expect.any(String), finishedAt: expect.any(String) }),
        })
        expect(await json(await send(`${base}/system/migrations/run`, 'POST', {}))).toEqual({ applied: [] })
      })

      it('writes a backup into the bucket mc_backups and lists it newest first', async () => {
        const manifest = await json(await send(`${base}/system/backups`, 'POST'))
        expect(manifest).toMatchObject({ id: expect.any(String), createdAt: expect.any(String), database: expect.any(String) })
        expect(manifest.collections).toContainEqual(expect.objectContaining({ name: 'e2e_orders', count: expect.any(Number), indexes: expect.any(Array) }))
        const listed = await json(await send(`${base}/system/backups`, 'GET'))
        expect(listed[0]).toMatchObject({ id: manifest.id })
        expect(await json(await send(`${base}/mongodb/buckets`, 'GET'))).toContain('mc_backups')
      })
    })
  })

  // Server 3.0 (plan 39, findings brain/project/mongocamp-server-3-0-behavior.md). The fixture switches the opt-in auth flows
  // on (AUTH_SESSIONS, AUTH_REGISTRATION=open, AUTH_PASSWORDLESS, AUTH_PASSWORD_RESET, a 1 s refresh grace), keeps the auth
  // mails in memory (server/plugins/e2e-3-0.ts, GET /api/e2e/mail?to=), has two queue handlers and a webhook receiver.
  describe('server 3.0 contract', () => {
    const coll = (name: string) => `${base}/mongodb/collections/${name}`
    const send = (url: string, method: string, body?: unknown, headers: Record<string, string> = auth()) => fetch(url, {
      method,
      headers: { ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const json = async (response: Response) => JSON.parse(await response.text()) as Record<string, unknown> & Array<Record<string, unknown>>
    const anonymous = { authorization: '' }
    const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
    // the hook is not awaited by the answer: poll the fixture's mail store briefly
    async function mailTo(to: string, kind: string): Promise<{ kind: string, url: string, token: string, code?: string }> {
      for (let i = 0; i < 40; i++) {
        const mail = await $fetch<{ kind: string, url: string, token: string, code?: string } | null>(`/api/e2e/mail?to=${encodeURIComponent(to)}`)
        if (mail?.kind === kind) return mail
        await pause(50)
      }
      throw new Error(`no ${kind} mail to ${to}`)
    }
    const stamp = Date.now()
    const email = `e2e-reg-${stamp}@example.org`
    const other = `e2e-other-${stamp}@example.org`

    it('runs server core 3.0 or later', () => {
      expect(Number(coreVersion.split('.')[0])).toBeGreaterThanOrEqual(3)
    })

    describe('sessions (AUTH_SESSIONS)', () => {
      const login = (extra: Record<string, string> = {}) => send(`${base}/auth/login`, 'POST', { userId: 'e2e-admin', password: 'e2e-admin-password' }, { ...anonymous, ...extra })

      it('a login opens a session: sessionId, refreshExpirationDate, an httpOnly cookie for the auth routes; the token in the body only on request', async () => {
        const browser = await login()
        expect(browser.headers.get('set-cookie')).toMatch(/^mongocamp_refresh=[^;]+; Path=\/api\/mongocamp-server\/auth; Max-Age=\d+; HttpOnly; SameSite=Strict/)
        const answer = await json(browser)
        expect(answer).toMatchObject({ sessionId: expect.any(String), refreshExpirationDate: expect.any(String), userProfile: { lastLoginAt: expect.any(String) } })
        expect(answer).not.toHaveProperty('refreshToken')
        expect(await json(await login({ 'x-mongocamp-refresh-token': 'body' }))).toMatchObject({ refreshToken: expect.any(String) })
      })

      it('capabilities announce the sessions (feature authSessions; the other flows since 3.1, see the 3.1 contract)', async () => {
        const features = (await json(await send(`${base}/system/capabilities`, 'GET'))).features as string[]
        expect(features).toContain('authSessions')
      })

      it('lists the own sessions (current marked), rotates the refresh token, detects a reuse after the grace (401 code 4014) and revokes', async () => {
        const first = await json(await login({ 'x-mongocamp-refresh-token': 'body' }))
        const token = { authorization: `Bearer ${first.authToken as string}` }
        const sessions = await json(await send(`${base}/auth/sessions`, 'GET', undefined, token))
        expect(sessions.find(session => session.id === first.sessionId)).toMatchObject({ current: true, createdAt: expect.any(String), lastUsedAt: expect.any(String), expiresAt: expect.any(String), userAgent: expect.any(String), ip: expect.any(String) })
        const refresh = (refreshToken: unknown) => send(`${base}/auth/refresh-token`, 'POST', { refreshToken }, { ...anonymous, 'x-mongocamp-refresh-token': 'body' })
        const rotated = await json(await refresh(first.refreshToken))
        expect(rotated).toMatchObject({ authToken: expect.any(String), refreshToken: expect.any(String), sessionId: first.sessionId })
        expect(rotated.refreshToken).not.toBe(first.refreshToken)
        // within the grace (two tabs refreshing at once) the previous token still gets an access token, no new refresh token
        const graced = await json(await refresh(first.refreshToken))
        expect(graced).toMatchObject({ authToken: expect.any(String) })
        expect(graced).not.toHaveProperty('refreshToken')
        await pause(1200)
        const reused = await refresh(first.refreshToken)
        expect(reused.status).toBe(401)
        expect(await json(reused)).toMatchObject({ code: 4014 })
        // the session is gone with it
        expect((await refresh(rotated.refreshToken)).status).toBe(401)

        const second = await json(await login())
        expect((await send(`${base}/auth/sessions/${second.sessionId as string}`, 'DELETE')).status).toBe(200)
        expect((await send(`${base}/auth/sessions/${second.sessionId as string}`, 'DELETE')).status).toBe(404)
      })
    })

    describe('registration, verification, reset, passwordless', () => {
      it('register answers 202 also for a taken address; the verify mail links AUTH_APP_URL/verify-email; an unverified user may log in', async () => {
        const registered = await send(`${base}/auth/register`, 'POST', { email, password: 'reg-password-1', displayName: 'Reg User' }, anonymous)
        expect(registered.status).toBe(202)
        const verify = await mailTo(email, 'verify')
        expect(verify.url).toBe(`http://app.test/verify-email?token=${verify.token}`)
        expect((await send(`${base}/auth/register`, 'POST', { email, password: 'reg-password-1' }, anonymous)).status).toBe(202)
        const login = await json(await send(`${base}/auth/login`, 'POST', { userId: email, password: 'reg-password-1' }, anonymous))
        expect(login.userProfile).toMatchObject({ user: email, email, emailVerified: false, displayName: 'Reg User' })
      })

      it('verifies once (a used token is 400 code 4403); request-verification answers 202', async () => {
        expect((await send(`${base}/auth/request-verification`, 'POST', { email }, anonymous)).status).toBe(202)
        const verify = await mailTo(email, 'verify')
        expect((await send(`${base}/auth/verify-email`, 'POST', { token: verify.token }, anonymous)).status).toBe(200)
        const used = await send(`${base}/auth/verify-email`, 'POST', { token: verify.token }, anonymous)
        expect(used.status).toBe(400)
        expect(await json(used)).toMatchObject({ code: 4403 })
        expect(await json(await send(`${base}/admin/users/${encodeURIComponent(email)}`, 'GET'))).toMatchObject({ emailVerified: true })
      })

      it('password reset (AUTH_PASSWORD_RESET): 202 for any address, the mail links /reset-password, a reset works once', async () => {
        expect((await send(`${base}/auth/request-password-reset`, 'POST', { email: 'nobody@example.org' }, anonymous)).status).toBe(202)
        expect((await send(`${base}/auth/request-password-reset`, 'POST', { email }, anonymous)).status).toBe(202)
        const reset = await mailTo(email, 'reset')
        expect(reset.url).toBe(`http://app.test/reset-password?token=${reset.token}`)
        expect((await send(`${base}/auth/reset-password`, 'POST', { token: reset.token, password: 'reg-password-2' }, anonymous)).status).toBe(200)
        const used = await send(`${base}/auth/reset-password`, 'POST', { token: reset.token, password: 'reg-password-3' }, anonymous)
        expect(await json(used)).toMatchObject({ code: 4403 })
        expect((await send(`${base}/auth/login`, 'POST', { userId: email, password: 'reg-password-2' }, anonymous)).status).toBe(200)
      })

      it('passwordless: one mail with link (AUTH_APP_URL/login-link) and 6-digit code; a wrong code is 4403; the code logs in once', async () => {
        expect((await send(`${base}/auth/passwordless/request`, 'POST', { email }, anonymous)).status).toBe(202)
        const magic = await mailTo(email, 'magic')
        expect(magic.url).toBe(`http://app.test/login-link?token=${magic.token}`)
        expect(magic.code).toMatch(/^\d{6}$/)
        const wrong = await send(`${base}/auth/passwordless/login`, 'POST', { email, code: magic.code === '000000' ? '111111' : '000000' }, anonymous)
        expect(await json(wrong)).toMatchObject({ code: 4403 })
        const login = await send(`${base}/auth/passwordless/login`, 'POST', { email, code: magic.code }, anonymous)
        expect(await json(login)).toMatchObject({ authToken: expect.any(String), sessionId: expect.any(String), userProfile: { user: email } })
        expect(await json(await send(`${base}/auth/passwordless/login`, 'POST', { token: magic.token }, anonymous))).toMatchObject({ code: 4403 })
      })

      it('an invitation needs AUTH_REGISTRATION=invite (400 with open registration)', async () => {
        const refused = await send(`${base}/auth/invite`, 'POST', { email: other, roles: [] })
        expect(refused.status).toBe(400)
        expect((await json(refused)).msg).toContain('AUTH_REGISTRATION=invite')
      })
    })

    describe('user fields and PATCH /admin/users/{id}', () => {
      it('sets display name, disables (login with the right password: 401 code 4013, a wrong one stays code -1; its token: revoked, 4011) and enables again', async () => {
        const token = (await json(await send(`${base}/auth/login`, 'POST', { userId: email, password: 'reg-password-2' }, anonymous))).authToken as string
        const patched = await json(await send(`${base}/admin/users/${encodeURIComponent(email)}`, 'PATCH', { displayName: 'Changed Name', disabled: true }))
        expect(patched).toMatchObject({ user: email, displayName: 'Changed Name', disabled: true, emailVerified: true })
        const login = await send(`${base}/auth/login`, 'POST', { userId: email, password: 'reg-password-2' }, anonymous)
        expect(login.status).toBe(401)
        expect(await json(login)).toMatchObject({ code: 4013 })
        expect(await json(await send(`${base}/auth/login`, 'POST', { userId: email, password: 'wrong-password' }, anonymous))).toMatchObject({ code: -1 })
        // disabling revokes the user's tokens: an earlier token is a plain revoked one (401 code 4011) — the docs say 4013
        const blocked = await send(`${base}/auth/profile`, 'GET', undefined, { authorization: `Bearer ${token}` })
        expect(blocked.status).toBe(401)
        expect(await json(blocked)).toMatchObject({ code: 4011 })
        expect(await json(await send(`${base}/admin/users/${encodeURIComponent(email)}`, 'PATCH', { disabled: false }))).not.toHaveProperty('disabled')
      })

      it('an e-mail another user has is 409 code 4093', async () => {
        await send(`${base}/auth/register`, 'POST', { email: other, password: 'other-password-1' }, anonymous)
        await mailTo(other, 'verify')
        const taken = await send(`${base}/admin/users/${encodeURIComponent(email)}`, 'PATCH', { email: other })
        expect(taken.status).toBe(409)
        expect(await json(taken)).toMatchObject({ code: 4093 })
      })

      it('document reads of mc_users leave out password and apiKey (USERS_READ_HIDE_API_KEY default true)', async () => {
        const rows = await json(await send(`${coll('mc_users')}/documents?rowsPerPage=50`, 'GET'))
        expect(rows.length).toBeGreaterThan(0)
        for (const row of rows) {
          expect(row).not.toHaveProperty('password')
          expect(row).not.toHaveProperty('apiKey')
        }
      })

      it('removes the registered users', async () => {
        for (const user of [email, other]) expect((await send(`${base}/admin/users/${encodeURIComponent(user)}`, 'DELETE')).status).toBe(200)
      })
    })

    describe('a * grant does not reach the server\'s own collections', () => {
      let star: Record<string, string> = {}
      it('creates the user', async () => {
        await send(`${base}/admin/roles`, 'PUT', { name: 'e2e-star', isAdmin: false, collectionGrants: [{ name: '*', read: true, write: true, administrate: false, grantType: 'COLLECTION' }] })
        await send(`${base}/admin/users`, 'PUT', { userId: 'e2e-star-user', password: 'star-password-1', roles: ['e2e-star'] })
        star = { authorization: `Bearer ${(await json(await send(`${base}/auth/login`, 'POST', { userId: 'e2e-star-user', password: 'star-password-1' }, anonymous))).authToken as string}` }
      })

      it('ordinary collections yes; mc_* and a bucket\'s .files no (403 code 4011); /auth/permissions leaves them out', async () => {
        expect((await send(`${coll('e2e_orders')}/documents?rowsPerPage=1`, 'GET', undefined, star)).status).toBe(200)
        for (const name of ['mc_users', 'mc_roles', 'e2e_bucket.files']) {
          const refused = await send(`${coll(name)}/documents?rowsPerPage=1`, 'GET', undefined, star)
          expect(refused.status).toBe(403)
          expect(await json(refused)).toMatchObject({ code: 4011 })
        }
        const names = (await json(await send(`${base}/auth/permissions`, 'GET', undefined, star))).map(row => row.name as string)
        expect(names).toContain('e2e_orders')
        expect(names.filter(name => name.startsWith('mc_') || name.endsWith('.files') || name.endsWith('.chunks'))).toEqual([])
      })

      it('removes the user', async () => {
        await send(`${base}/admin/users/e2e-star-user`, 'DELETE')
        await send(`${base}/admin/roles/e2e-star`, 'DELETE')
      })
    })

    describe('$lucene in the bodies of many/update and many/delete', () => {
      const target = coll(`e2e_lucene_${stamp}`)
      it('filters by the body (filterCaseInsensitive in the query); an empty delete body still needs matchAll', async () => {
        await send(`${target}/documents/many/insert`, 'PUT', [{ name: 'apple' }, { name: 'Avocado' }, { name: 'banana' }])
        const updated = await json(await send(`${target}/documents/many/update?filterCaseInsensitive=true`, 'PATCH', { filter: { $lucene: 'name:a*' }, document: { $set: { hit: true } } }))
        expect(updated).toMatchObject({ matchedCount: 2, modifiedCount: 2 })
        expect(await json(await send(`${target}/documents/many/delete`, 'DELETE', { $lucene: 'name:banana' }))).toMatchObject({ deletedCount: 1 })
        const empty = await send(`${target}/documents/many/delete`, 'DELETE', {})
        expect(empty.status).toBe(400)
        expect(await json(empty)).toMatchObject({ code: 4003 })
        const both = await send(`${target}/documents/many/delete?filter=name:apple`, 'DELETE', { $lucene: 'name:apple' })
        expect(both.status).toBe(400)
        // no length limit in the body: a filter far over the 6 000 characters of a URL
        const long = `name:(apple OR ${Array.from({ length: 700 }, (_, i) => `nothing${i}`).join(' OR ')})`
        expect(long.length).toBeGreaterThan(6000)
        expect(await json(await send(`${target}/documents/many/update`, 'PATCH', { filter: { $lucene: long }, document: { $set: { long: true } } }))).toMatchObject({ matchedCount: 1 })
        expect(await json(await send(`${target}/documents/many/delete`, 'DELETE', { $lucene: long }))).toMatchObject({ deletedCount: 1 })
        await send(target, 'DELETE')
      })
    })

    describe('job queue', () => {
      it('a job retried until it succeeds ends done; one that always fails ends failed (dead letter) with its last error', async () => {
        const flaky = await $fetch<Record<string, unknown>>('/api/e2e/enqueue', { method: 'POST', body: { name: 'e2eFlaky', payload: { key: `flaky-${stamp}` }, retries: 3 } })
        expect(flaky).toMatchObject({ id: expect.any(String), name: 'e2eFlaky', state: 'pending', attempts: 0, maxAttempts: 4, runAt: expect.any(String), createdAt: expect.any(String) })
        const bad = await $fetch<Record<string, unknown>>('/api/e2e/enqueue', { method: 'POST', body: { name: 'e2eAlwaysFails', payload: { key: `bad-${stamp}` }, retries: 1 } })
        let jobs: Array<Record<string, unknown>> = []
        for (let i = 0; i < 60; i++) {
          jobs = await json(await send(`${base}/system/queue?rowsPerPage=100`, 'GET'))
          const states = [flaky.id, bad.id].map(id => jobs.find(job => job.id === id)?.state)
          if (states[0] === 'done' && states[1] === 'failed') break
          await pause(200)
        }
        expect(jobs.find(job => job.id === flaky.id)).toMatchObject({ state: 'done', attempts: 3, lastError: 'e2e failure 2', finishedAt: expect.any(String) })
        expect(jobs.find(job => job.id === bad.id)).toMatchObject({ state: 'failed', attempts: 2, maxAttempts: 2, lastError: 'e2e always fails' })
        const failed = await json(await send(`${base}/system/queue?state=failed`, 'GET'))
        expect(failed.every(job => job.state === 'failed')).toBe(true)
        expect(await json(await send(`${base}/system/queue/${bad.id as string}/retry`, 'POST'))).toEqual({ value: true })
        // the retried job runs (and fails) again; a delete of a job that is not running works
        for (let i = 0; i < 40; i++) {
          const job = (await json(await send(`${base}/system/queue?state=failed`, 'GET'))).find(entry => entry.id === bad.id)
          if (job) break
          await pause(200)
        }
        expect((await send(`${base}/system/queue/${bad.id as string}`, 'DELETE')).status).toBe(200)
        expect((await send(`${base}/system/queue/${bad.id as string}`, 'DELETE')).status).toBe(404)
      })
    })

    describe('webhooks', () => {
      it('create answers the secret once; list (declared flag) and get leave it out; patch, deliveries, delete; a non-http URL is 400', async () => {
        const hook = await json(await send(`${base}/system/webhooks`, 'POST', { url: 'http://localhost:9/none', events: ['document:create'], collections: ['e2e_customers'] }))
        expect(hook).toMatchObject({ id: expect.any(String), url: 'http://localhost:9/none', events: ['document:create'], collections: ['e2e_customers'], active: true, includeDocuments: false, failures: 0, secret: expect.any(String) })
        const listed = (await json(await send(`${base}/system/webhooks`, 'GET'))).find(entry => entry.id === hook.id)
        expect(listed).toMatchObject({ declared: false })
        expect(listed).not.toHaveProperty('secret')
        expect(await json(await send(`${base}/system/webhooks/${hook.id as string}`, 'GET'))).not.toHaveProperty('secret')
        expect(await json(await send(`${base}/system/webhooks/${hook.id as string}`, 'PATCH', { active: false }))).toMatchObject({ active: false })
        // collections: [] is stored as [] and means every collection (like an absent list); no events is a 400
        expect(await json(await send(`${base}/system/webhooks/${hook.id as string}`, 'PATCH', { collections: [] }))).toMatchObject({ collections: [] })
        const noEvents = await send(`${base}/system/webhooks/${hook.id as string}`, 'PATCH', { events: [] })
        expect(noEvents.status).toBe(400)
        expect((await json(noEvents)).msg).toContain('events must be some of document:create, document:update, document:delete, document:restore, *')
        const withCredentials = await send(`${base}/system/webhooks`, 'POST', { url: 'http://user:pw@example.org/x', events: ['*'] })
        expect(withCredentials.status).toBe(400)
        expect((await json(withCredentials)).msg).toBe('a webhook URL must not contain credentials')
        expect(await json(await send(`${base}/system/webhooks/${hook.id as string}/deliveries`, 'GET'))).toEqual([])
        expect((await send(`${base}/system/webhooks/${hook.id as string}`, 'DELETE')).status).toBe(200)
        expect((await send(`${base}/system/webhooks`, 'POST', { url: 'ftp://x', events: ['*'] })).status).toBe(400)
      })
    })

    describe('embeddings', () => {
      it('the declaration answers embedding; the vector and its hash are system fields, not in reads', async () => {
        const declaration = await json(await send(`${coll('e2e_embedded')}/declaration`, 'GET'))
        expect(declaration).toMatchObject({ systemFields: ['embedding', 'embeddingHash'], embedding: { from: ['name', 'body'], field: 'embedding', dimensions: 3, readable: false } })
        const id = ((await json(await send(`${coll('e2e_embedded')}/documents`, 'PUT', { name: 'hello', body: 'world' }))).insertedIds as string[])[0]!
        await pause(1500)
        const read = await json(await send(`${coll('e2e_embedded')}/documents/${id}`, 'GET'))
        expect(read).not.toHaveProperty('embedding')
        expect(read).not.toHaveProperty('embeddingHash')
        await send(`${coll('e2e_embedded')}/documents/many/delete?matchAll=true`, 'DELETE')
      })
    })

    it('whole numbers: a plain one is stored as Int64, { $numberInt } as Int32 (also undeclared)', async () => {
      const target = coll(`e2e_ints_${stamp}`)
      const id = ((await json(await send(`${target}/documents`, 'PUT', { name: 'x', n: 2, i: { $numberInt: '3' } }))).insertedIds as string[])[0]!
      expect(await json(await send(`${target}/documents/${id}?extendedJson=canonical`, 'GET'))).toMatchObject({ n: { $numberLong: '2' }, i: { $numberInt: '3' } })
      await send(target, 'DELETE')
    })
  })

  describe('server 3.1 contract', () => {
    const send = (url: string, method: string, body?: unknown, headers: Record<string, string> = auth()) => fetch(url, {
      method,
      headers: { ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const json = async (response: Response) => JSON.parse(await response.text()) as Record<string, unknown> & Array<Record<string, unknown>>
    const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
    async function jobState(id: string, wanted: string): Promise<Record<string, unknown>> {
      for (let i = 0; i < 60; i++) {
        const job = (await json(await send(`${base}/system/queue?rowsPerPage=100`, 'GET'))).find(entry => entry.id === id)
        if (job?.state === wanted) return job
        await pause(100)
      }
      throw new Error(`job ${id} never ${wanted}`)
    }

    it('runs server core 3.1 or later', () => {
      const [major, minor] = coreVersion.split('.').map(Number)
      expect(major! > 3 || (major === 3 && minor! >= 1)).toBe(true)
    })

    it('capabilities announce the switched-on auth flows', async () => {
      const { features } = await json(await send(`${base}/system/capabilities`, 'GET'))
      expect(features).toEqual(expect.arrayContaining(['authSessions', 'authRegistration:open', 'authPasswordReset', 'authPasswordless']))
      expect(features).not.toContain('authRequireVerifiedEmail')
      expect(features).not.toContain('authRegistration:invite')
    })

    it('PATCH /auth/profile changes the own displayName only', async () => {
      const changed = await json(await send(`${base}/auth/profile`, 'PATCH', { displayName: 'E2E Admin' }))
      expect(changed).toMatchObject({ user: 'e2e-admin', displayName: 'E2E Admin' })
      const refused = await send(`${base}/auth/profile`, 'PATCH', { email: 'x@example.org' })
      expect(refused.status).toBe(400)
      expect((await json(refused)).msg).toBe('only displayName can be changed here: email')
      expect(await json(await send(`${base}/auth/profile`, 'PATCH', { displayName: null }))).not.toHaveProperty('displayName')
    })

    it('deleting a running queue job is a 409 (code 4094), an unknown one a 404', async () => {
      const slow = await $fetch<{ id: string }>('/api/e2e/enqueue', { method: 'POST', body: { name: 'e2eSlow', payload: {}, retries: 0 } })
      await jobState(slow.id, 'running')
      const running = await send(`${base}/system/queue/${slow.id}`, 'DELETE')
      expect(running.status).toBe(409)
      expect(await json(running)).toMatchObject({ code: 4094 })
      expect((await send(`${base}/system/queue/000000000000000000000000`, 'DELETE')).status).toBe(404)
      await jobState(slow.id, 'done')
      expect((await send(`${base}/system/queue/${slow.id}`, 'DELETE')).status).toBe(200)
    })

    it('a mongocamp:ready listener registered after the core started still gets the server', async () => {
      const late = await $fetch<{ id: string }>('/api/e2e/enqueue', { method: 'POST', body: { name: 'e2eLateReady', payload: {}, retries: 0 } })
      expect(await jobState(late.id, 'done')).toMatchObject({ attempts: 1 })
    })
  })

  // Act-as (plan 40, findings brain/project/mongocamp-server-3-2-act-as.md): what X-AUTH-ACT-AS does beyond the 2.8 check
  // (administrator ⇒ createdBy/owner = the user, non-administrator 403, unknown user 401, pinned in `server 2.8 contract`).
  describe('server 3.2 act-as', () => {
    const coll = (name: string) => `${base}/mongodb/collections/${name}`
    const send = (url: string, method: string, body?: unknown, headers: Record<string, string> = auth()) => fetch(url, {
      method,
      headers: { ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const user = 'e2e-actee'
    const role = 'e2e-actee-role'
    let userAuth: Record<string, string> = {}
    const asUser = () => ({ ...auth(), 'X-AUTH-ACT-AS': user })

    it('creates a user that can read and write only e2e_owned', async () => {
      await $fetch(`${base}/admin/roles`, { method: 'PUT', headers: auth(), body: { name: role, isAdmin: false, collectionGrants: [{ name: 'e2e_owned', read: true, write: true, administrate: false, grantType: 'COLLECTION' }] } })
      await $fetch(`${base}/admin/users`, { method: 'PUT', headers: auth(), body: { userId: user, password: `${user}-password`, roles: [role] } })
      const login = await $fetch<{ authToken: string }>(`${base}/auth/login`, { method: 'POST', body: { userId: user, password: `${user}-password` } })
      userAuth = { authorization: `Bearer ${login.authToken}` }
    })

    it('an administrator writes as the user: the user owns the document, can read it, and the admin can still change and delete it', async () => {
      const inserted = await send(`${coll('e2e_owned')}/documents`, 'PUT', { name: 'acted', owner: 'someone-else' }, asUser())
      expect(inserted.status).toBe(200)
      const id = ((await inserted.json()) as { insertedIds: string[] }).insertedIds[0]!
      expect(await (await send(`${coll('e2e_owned')}/documents/${id}`, 'GET')).json()).toMatchObject({ owner: user })
      expect((await send(`${coll('e2e_owned')}/documents/${id}`, 'GET', undefined, userAuth)).status).toBe(200)
      expect((await send(`${coll('e2e_owned')}/documents/${id}/partial`, 'PATCH', { name: 'acted2' }, asUser())).status).toBe(200)
      expect((await send(`${coll('e2e_owned')}/documents/${id}`, 'DELETE', undefined, asUser())).status).toBe(200)
    })

    it('the grants stay the administrator\'s: acting as a user without a grant still writes (the user alone gets a 403)', async () => {
      expect((await send(`${coll('e2e_soft')}/documents`, 'PUT', { name: 'nogrant' }, userAuth)).status).toBe(403)
      const inserted = await send(`${coll('e2e_soft')}/documents`, 'PUT', { name: 'nogrant' }, asUser())
      expect(inserted.status).toBe(200)
      expect((await send(`${coll('e2e_soft')}/documents`, 'GET', undefined, asUser())).status).toBe(200)
    })

    it('the audit record names the user and, in `actedBy`, the administrator; the record id is still `_id` on the wire', async () => {
      const inserted = await send(`${coll('e2e_soft')}/documents`, 'PUT', { name: 'audited' }, asUser())
      const id = ((await inserted.json()) as { insertedIds: string[] }).insertedIds[0]!
      const records = JSON.parse(await (await send(`${coll('e2e_soft')}/documents/${id}/history`, 'GET')).text()) as Array<Record<string, unknown>>
      expect(records).toHaveLength(1)
      expect(records[0]).toMatchObject({ operation: 'insert', user, actedBy: 'e2e-admin' })
      expect(records[0]!._id).toBeTruthy()
      // an administrator's own write has no actor
      const own = ((await (await send(`${coll('e2e_soft')}/documents`, 'PUT', { name: 'own' })).json()) as { insertedIds: string[] }).insertedIds[0]!
      const ownRecords = JSON.parse(await (await send(`${coll('e2e_soft')}/documents/${own}/history`, 'GET')).text()) as Array<Record<string, unknown>>
      expect(ownRecords[0]).toMatchObject({ user: 'e2e-admin' })
      expect(ownRecords[0]).not.toHaveProperty('actedBy')
    })

    it('the header changes nothing but writes: the profile stays the administrator\'s; acting as yourself or with an empty value is accepted; the refusals are told apart by message', async () => {
      expect(await (await send(`${base}/auth/profile`, 'GET', undefined, asUser())).json()).toMatchObject({ user: 'e2e-admin', isAdmin: true })
      expect((await send(`${coll('e2e_owned')}/documents`, 'PUT', { name: 'self' }, { ...auth(), 'X-AUTH-ACT-AS': 'e2e-admin' })).status).toBe(200)
      expect((await send(`${coll('e2e_owned')}/documents`, 'PUT', { name: 'empty' }, { ...auth(), 'X-AUTH-ACT-AS': '' })).status).toBe(200)
      const unknown = await send(`${coll('e2e_owned')}/documents`, 'PUT', { name: 'x' }, { ...auth(), 'X-AUTH-ACT-AS': 'no-such-user' })
      const dead = await send(`${coll('e2e_owned')}/documents`, 'PUT', { name: 'x' }, { 'authorization': 'Bearer nope', 'X-AUTH-ACT-AS': user })
      const nonAdmin = await send(`${coll('e2e_owned')}/documents`, 'PUT', { name: 'x' }, { ...userAuth, 'X-AUTH-ACT-AS': 'e2e-admin' })
      expect(unknown.status).toBe(401)
      expect(await unknown.json()).toMatchObject({ code: 4011, msg: 'the user no-such-user does not exist' })
      // a dead token with the header is the plain 401, not the unknown-user one
      expect(dead.status).toBe(401)
      expect(await dead.json()).toMatchObject({ code: 4011, msg: 'user not authorized' })
      expect(nonAdmin.status).toBe(403)
      expect(await nonAdmin.json()).toMatchObject({ msg: 'only an administrator can act for another user (X-AUTH-ACT-AS)' })
    })

    it('removes the user and the documents', async () => {
      await send(`${base}/admin/users/${user}`, 'DELETE')
      await send(`${base}/admin/roles/${role}`, 'DELETE')
      await send(`${coll('e2e_owned')}/documents/many/delete?matchAll=true`, 'DELETE')
      await send(`${coll('e2e_soft')}/documents/many/delete?matchAll=true`, 'DELETE')
    })
  })

  describe('server 3.5 contract', () => {
    const send = (url: string, method: string, body?: unknown, headers: Record<string, string> = auth()) => fetch(url, {
      method,
      headers: { ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const json = async (response: Response) => JSON.parse(await response.text()) as Record<string, unknown> & Array<Record<string, unknown>>
    it('runs server core 3.5 or later', () => {
      const [major, minor] = coreVersion.split('.').map(Number)
      expect(major! > 3 || (major === 3 && minor! >= 5)).toBe(true)
    })
    it('webhooks take an own timeoutMs of 100 to 60000 ms; null removes it', async () => {
      const url = `${base}/system/webhooks`
      const hook = await json(await send(url, 'POST', { url: 'http://localhost:9/none', events: ['*'], timeoutMs: 5000 }))
      expect(hook).toMatchObject({ timeoutMs: 5000 })
      const id = hook.id as string
      try {
        expect(await json(await send(`${url}/${id}`, 'GET'))).toMatchObject({ timeoutMs: 5000 })
        expect(await json(await send(`${url}/${id}`, 'PATCH', { timeoutMs: 8000 }))).toMatchObject({ timeoutMs: 8000 })
        expect(await json(await send(`${url}/${id}`, 'PATCH', { timeoutMs: null }))).not.toHaveProperty('timeoutMs')
        for (const bad of [99, 60_001, 0, -1]) {
          const refused = await send(url, 'POST', { url: 'http://localhost:9/none', events: ['*'], timeoutMs: bad })
          expect(refused.status).toBe(400)
          expect((await json(refused)).msg).toBe('timeoutMs must be between 100 and 60000')
        }
        // a fraction or text is a body validation error
        const fraction = await send(url, 'POST', { url: 'http://localhost:9/none', events: ['*'], timeoutMs: 1.5 })
        expect(fraction.status).toBe(400)
        expect(await json(fraction)).toMatchObject({ code: 4001, additionalInfo: 'field timeoutMs' })
      }
      finally {
        await send(`${url}/${id}`, 'DELETE')
      }
    })
    it('a migration record carries the checksum of its definition', async () => {
      const applied = (await json(await send(`${base}/system/migrations`, 'GET'))).find(entry => entry.state === 'applied')
      expect(applied?.record).toMatchObject({ checksum: expect.stringMatching(/^[0-9a-f]+$/) })
    })
    it('a cursor that is an operator object is refused (400)', async () => {
      const refused = await send(`${base}/mongodb/collections/${collection}/documents?rowsPerPage=1&after=${encodeURIComponent('{"$ne":1}')}`, 'GET')
      expect(refused.status).toBe(400)
    })
    it('health/ready is ok with the shutdown check on', async () => {
      const ready = await fetch(`${base}/health/ready`)
      expect(ready.status).toBe(200)
      expect(await json(ready)).toMatchObject({ status: 'ok', checks: expect.arrayContaining([{ name: 'shutdown', ok: true }]) })
    })
  })
  describe('server 3.6 contract', () => {
    const send = (url: string, method: string, body?: unknown, headers: Record<string, string> = auth()) => fetch(url, {
      method,
      headers: { ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const user = 'e2e-v36'
    const password = 'e2e-v36-password'
    let own: Record<string, string> = {}
    it('runs server core 3.6 or later', () => {
      const [major, minor] = coreVersion.split('.').map(Number)
      expect(major! > 3 || (major === 3 && minor! >= 6)).toBe(true)
    })
    it('creates a user; the profile carries no api key', async () => {
      await $fetch(`${base}/admin/users`, { method: 'PUT', headers: auth(), body: { userId: user, password, roles: [] } })
      const login = await $fetch<{ authToken: string, apiKey?: string | null }>(`${base}/auth/login`, { method: 'POST', body: { userId: user, password } })
      own = { authorization: `Bearer ${login.authToken}` }
      expect(login.apiKey ?? null).toBeNull()
      expect((await (await send(`${base}/auth/profile`, 'GET', undefined, own)).json() as { apiKey?: unknown }).apiKey ?? null).toBeNull()
    })
    it('a new api key needs the current password (400 without, 401 code -1 when wrong), is answered once and works; the profile never shows it', async () => {
      const url = `${base}/auth/profile/apikey`
      expect((await send(url, 'PATCH', {}, own)).status).toBe(400)
      const wrong = await send(url, 'PATCH', { currentPassword: 'wrong' }, own)
      expect(wrong.status).toBe(401)
      expect(await wrong.json()).toMatchObject({ code: -1, msg: 'the current password is not valid' })
      const made = await send(url, 'PATCH', { currentPassword: password }, own)
      expect(made.status).toBe(200)
      const key = ((await made.json()) as { value: string }).value
      expect(key).toEqual(expect.any(String))
      const viaKey = await send(`${base}/auth/profile`, 'GET', undefined, { 'X-AUTH-APIKEY': key })
      expect(viaKey.status).toBe(200)
      expect(await viaKey.json()).toMatchObject({ user })
      expect((await (await send(`${base}/auth/profile`, 'GET', undefined, own)).json() as { apiKey?: unknown }).apiKey ?? null).toBeNull()
    })
    it('mc_users reads leave out password, apiKey and apiKeyHash', async () => {
      const rows = await (await send(`${base}/mongodb/collections/mc_users/documents?filter=${encodeURIComponent(`userId:${user}`)}`, 'GET')).json() as Array<Record<string, unknown>>
      expect(rows).toHaveLength(1)
      for (const field of ['password', 'apiKey', 'apiKeyHash']) expect(rows[0]).not.toHaveProperty(field)
    })
    it('the filter of the user list is text, not a regular expression', async () => {
      const found = await send(`${base}/admin/users?filter=${encodeURIComponent('E2E-V3')}`, 'GET')
      expect(((await found.json()) as Array<{ user: string }>).map(entry => entry.user)).toContain(user)
      const bracket = await send(`${base}/admin/users?filter=${encodeURIComponent('(')}`, 'GET')
      expect(bracket.status).toBe(200)
    })
    it('an own password change needs the current password too', async () => {
      const url = `${base}/auth/profile/password`
      expect((await send(url, 'PATCH', { password: `${password}2` }, own)).status).toBe(400)
      const wrong = await send(url, 'PATCH', { password: `${password}2`, currentPassword: 'wrong' }, own)
      expect(wrong.status).toBe(401)
      expect(await wrong.json()).toMatchObject({ msg: 'the current password is not valid' })
      expect((await send(url, 'PATCH', { password: `${password}2`, currentPassword: password }, own)).status).toBe(200)
    })
    it('an administrator cannot act for a disabled user (401)', async () => {
      expect((await send(`${base}/admin/users/${user}`, 'PATCH', { disabled: true })).status).toBe(200)
      const refused = await send(`${base}/mongodb/collections/e2e_owned/documents`, 'PUT', { name: 'x' }, { ...auth(), 'X-AUTH-ACT-AS': user })
      expect(refused.status).toBe(401)
      expect(await refused.json()).toMatchObject({ code: 4013, msg: 'the user is disabled' })
    })
    it('removes the user', async () => {
      await send(`${base}/admin/users/${user}`, 'DELETE')
    })
  })
  // a test, not afterAll: setup() stops the server in its own afterAll, which runs first
  it('drops the test collection', async () => {
    await $fetch(`${base}/mongodb/collections/${collection}`, { method: 'DELETE', headers: auth() })
    await expect($fetch(`${base}/mongodb/collections/${collection}/documents`, { headers: auth() }))
      .resolves.toEqual([])
  })
})
