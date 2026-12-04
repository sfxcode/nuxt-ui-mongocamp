import { beforeEach, describe, expect, it, vi } from 'vitest'

const systemApi = { listWebhooks: vi.fn(), createWebhook: vi.fn(), updateWebhook: vi.fn(), deleteWebhook: vi.fn(), listWebhookDeliveries: vi.fn() }

vi.mock('#imports', () => ({
  useMongocampClientApi: () => ({ systemApi }),
}))

const { useMongocampWebhooks } = await import('../src/runtime/composables/useMongocampWebhooks')

const failure = (status: number) => Object.assign(new Error('Response returned an error code'), { response: new Response('{}', { status }) })
const hook = { id: 'w1', url: 'https://h', events: ['*'], active: true, includeDocuments: false, failures: 0, createdAt: new Date() }

beforeEach(() => {
  vi.resetAllMocks()
})

describe('useMongocampWebhooks', () => {
  it('create answers the row and the secret once; list never carries one', async () => {
    systemApi.createWebhook.mockResolvedValueOnce({ ...hook, secret: 's3cret' })
    const { row, secret } = await useMongocampWebhooks().create({ url: 'https://h', events: ['*'] })
    expect(secret).toBe('s3cret')
    expect(row).not.toHaveProperty('secret')
    expect(systemApi.createWebhook.mock.calls[0]![0]).toEqual({ webhookRequest: { url: 'https://h', events: ['*'] } })
    systemApi.listWebhooks.mockResolvedValueOnce([hook])
    expect((await useMongocampWebhooks().list())[0]).toMatchObject({ id: 'w1' })
  })

  it('update by id; remove treats a 404 as done and rejects others', async () => {
    const api = useMongocampWebhooks()
    systemApi.updateWebhook.mockResolvedValueOnce({ ...hook, active: false })
    expect(await api.update('w1', { active: false })).toMatchObject({ active: false })
    expect(systemApi.updateWebhook.mock.calls[0]![0]).toEqual({ webhookId: 'w1', webhookRequest: { active: false } })
    systemApi.deleteWebhook.mockRejectedValueOnce(failure(404))
    await expect(api.remove('w1')).resolves.toBeUndefined()
    systemApi.deleteWebhook.mockRejectedValueOnce(failure(403))
    await expect(api.remove('w1')).rejects.toThrow()
  })

  it('deliveries newest first, 50 by default', async () => {
    systemApi.listWebhookDeliveries.mockResolvedValueOnce([
      { id: 'a', webhookId: 'w1', event: 'document:create', collection: 'c', jobId: 'j', attempt: 1, ok: true, status: 200, durationMs: 3, at: new Date('2026-12-01') },
      { id: 'b', webhookId: 'w1', event: 'document:create', collection: 'c', jobId: 'j', attempt: 1, ok: true, status: 200, durationMs: 3, at: new Date('2026-12-03') },
    ])
    const rows = await useMongocampWebhooks().deliveries('w1')
    expect(rows.map(row => row.id)).toEqual(['b', 'a'])
    expect(systemApi.listWebhookDeliveries.mock.calls[0]![0]).toEqual({ webhookId: 'w1', rowsPerPage: 50 })
  })
})
