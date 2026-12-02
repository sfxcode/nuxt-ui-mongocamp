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
      expect(customers.referencedBy).toEqual([expect.objectContaining({ collection: 'e2e_orders', field: 'customerId', many: false })])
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
      // the fixture sets the database through the module options
      expect(byKey.get('CONNECTION_DATABASE')).toMatchObject({ source: 'option' })
      // a generated default has no defaultValue
      expect(byKey.get('AUTH_SECRET')).not.toHaveProperty('defaultValue')
      for (const item of all) expect(['env', 'option', 'patched', 'stored', 'default']).toContain(item.source)
    })

    it('answers the version of the server core', async () => {
      const version = await $fetch<{ name: string, version: string, core: { name: string, version: string } }>(`${base}/version`)
      expect(version.core).toEqual({ name: '@sfxcode/mongocamp-server-core', version: '2.8.0' })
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

      // KNOWN SERVER BUG (2.8.0): the upload parser (busboy) reads the part's filename as latin1, so a UTF-8 name — what
      // browsers send — is stored garbled; the `fileName` query parameter (UTF-8 through the URL) is stored as sent. The
      // module's `useMongocampBucket` always sends `fileName: file.name`, so it is not affected — keep it that way. A fixed
      // server fails the first expectation.
      it('stores a multipart filename as latin1; the fileName query is stored as sent', async () => {
        expect(await filename(await upload('Übersicht.txt'))).toBe('Ã\u009Cbersicht.txt')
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

  // a test, not afterAll: setup() stops the server in its own afterAll, which runs first
  it('drops the test collection', async () => {
    await $fetch(`${base}/mongodb/collections/${collection}`, { method: 'DELETE', headers: auth() })
    await expect($fetch(`${base}/mongodb/collections/${collection}/documents`, { headers: auth() }))
      .resolves.toEqual([])
  })
})
