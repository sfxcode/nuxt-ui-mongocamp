import { connect } from 'node:net'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup, $fetch, fetch } from '@nuxt/test-utils/e2e'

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
      // `current` is relaxed Extended JSON whatever was asked
      expect(conflict.current).toMatchObject({ _id: { $oid: id }, _v: 2 })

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

  // a test, not afterAll: setup() stops the server in its own afterAll, which runs first
  it('drops the test collection', async () => {
    await $fetch(`${base}/mongodb/collections/${collection}`, { method: 'DELETE', headers: auth() })
    await expect($fetch(`${base}/mongodb/collections/${collection}/documents`, { headers: auth() }))
      .resolves.toEqual([])
  })
})
