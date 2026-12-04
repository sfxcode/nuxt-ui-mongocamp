import { beforeEach, describe, expect, it, vi } from 'vitest'

const authApi = { listSessions: vi.fn(), revokeSession: vi.fn() }

vi.mock('#imports', () => ({
  useMongocampClientApi: () => ({ authApi }),
}))

const { useMongocampSessions } = await import('../src/runtime/composables/useMongocampSessions')

const failure = (status: number) => Object.assign(new Error('Response returned an error code'), { response: new Response('{}', { status }) })
const session = (id: string, current = false) => ({ id, current, createdAt: new Date(), lastUsedAt: new Date(), expiresAt: new Date() })

beforeEach(() => {
  vi.resetAllMocks()
})

describe('useMongocampSessions', () => {
  it('lists the sessions as rows, with a timeout; a server without sessions (404) answers null', async () => {
    authApi.listSessions.mockResolvedValueOnce([session('a'), session('b', true)])
    const { list } = useMongocampSessions()
    expect((await list())!.map(row => row.id)).toEqual(['b', 'a'])
    expect(authApi.listSessions.mock.calls[0]![0].signal).toBeInstanceOf(AbortSignal)
    authApi.listSessions.mockRejectedValueOnce(failure(404))
    expect(await list()).toBeNull()
    authApi.listSessions.mockRejectedValueOnce(failure(500))
    await expect(list()).rejects.toThrow()
  })

  it('revokes one session; one that is already gone counts as done', async () => {
    const { revoke } = useMongocampSessions()
    authApi.revokeSession.mockResolvedValueOnce({ value: true })
    await revoke('a')
    expect(authApi.revokeSession.mock.calls[0]![0]).toEqual({ sessionId: 'a' })
    authApi.revokeSession.mockRejectedValueOnce(failure(404))
    await expect(revoke('a')).resolves.toBeUndefined()
    authApi.revokeSession.mockRejectedValueOnce(failure(403))
    await expect(revoke('a')).rejects.toThrow()
  })

  it('revokeOthers keeps the current session', async () => {
    authApi.revokeSession.mockResolvedValue({ value: true })
    const { revokeOthers } = useMongocampSessions()
    const rows = [{ id: 'me', current: true }, { id: 'x', current: false }, { id: 'y', current: false }] as never
    expect(await revokeOthers(rows)).toBe(2)
    expect(authApi.revokeSession.mock.calls.map(call => call[0].sessionId)).toEqual(['x', 'y'])
  })
})
