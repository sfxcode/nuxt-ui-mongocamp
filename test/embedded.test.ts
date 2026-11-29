import { connect } from 'node:net'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup, $fetch } from '@nuxt/test-utils/e2e'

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

  // a test, not afterAll: setup() stops the server in its own afterAll, which runs first
  it('drops the test collection', async () => {
    await $fetch(`${base}/mongodb/collections/${collection}`, { method: 'DELETE', headers: auth() })
    await expect($fetch(`${base}/mongodb/collections/${collection}/documents`, { headers: auth() }))
      .resolves.toEqual([])
  })
})
