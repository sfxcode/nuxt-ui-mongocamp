import { beforeEach, describe, expect, it, vi } from 'vitest'

const systemApi = { listQueuedJobsRaw: vi.fn(), retryQueuedJob: vi.fn(), deleteQueuedJob: vi.fn() }

vi.mock('#imports', () => ({
  useMongocampClientApi: () => ({ systemApi }),
}))

const { useMongocampQueue } = await import('../src/runtime/composables/useMongocampQueue')

const failure = (status: number) => Object.assign(new Error('Response returned an error code'), { response: new Response('{}', { status }) })
const raw = (jobs: unknown[], count?: number) => ({
  value: async () => jobs,
  raw: new Response('[]', { headers: count === undefined ? {} : { 'x-pagination-count-rows': String(count) } }),
})
const job = { id: 'j1', name: 'sendMail', state: 'failed', runAt: new Date(), attempts: 4, maxAttempts: 4, createdAt: new Date() }

beforeEach(() => {
  vi.resetAllMocks()
})

describe('useMongocampQueue', () => {
  it('lists by state and trimmed name with paging, the total from the header', async () => {
    systemApi.listQueuedJobsRaw.mockResolvedValueOnce(raw([job], 31))
    const page = await useMongocampQueue().list({ state: 'failed', name: ' sendMail ', page: 2, rowsPerPage: 10 })
    expect(systemApi.listQueuedJobsRaw.mock.calls[0]![0]).toEqual({ state: 'failed', name: 'sendMail', page: 2, rowsPerPage: 10 })
    expect(systemApi.listQueuedJobsRaw.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal)
    expect(page.total).toBe(31)
    expect(page.rows[0]).toMatchObject({ id: 'j1', state: 'failed' })
  })

  it('without filters it sends none; a missing header counts the rows', async () => {
    systemApi.listQueuedJobsRaw.mockResolvedValueOnce(raw([job, job]))
    const page = await useMongocampQueue().list()
    expect(systemApi.listQueuedJobsRaw.mock.calls[0]![0]).toEqual({ page: 1, rowsPerPage: 25 })
    expect(page.total).toBe(2)
  })

  it('retry and remove report a 404 as gone, a running job (409, 4094) as running, and reject anything else', async () => {
    const queue = useMongocampQueue()
    systemApi.retryQueuedJob.mockResolvedValueOnce({ value: true })
    expect(await queue.retry('j1')).toBe('retried')
    expect(systemApi.retryQueuedJob.mock.calls[0]![0]).toEqual({ jobId: 'j1' })
    systemApi.retryQueuedJob.mockRejectedValueOnce(failure(404))
    expect(await queue.retry('j1')).toBe('gone')
    systemApi.deleteQueuedJob.mockResolvedValueOnce({ value: true })
    expect(await queue.remove('j1')).toBe('removed')
    systemApi.deleteQueuedJob.mockRejectedValueOnce(failure(404))
    expect(await queue.remove('j1')).toBe('gone')
    systemApi.deleteQueuedJob.mockRejectedValueOnce(Object.assign(new Error('x'), { response: new Response('{"code":4094,"msg":"the job is running and cannot be deleted"}', { status: 409 }) }))
    expect(await queue.remove('j1')).toBe('running')
    systemApi.deleteQueuedJob.mockRejectedValueOnce(failure(403))
    await expect(queue.remove('j1')).rejects.toThrow()
  })
})
