import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockDatabaseApi = {
  listDatabases: vi.fn(),
  databaseInfos: vi.fn(),
  getDatabaseInfo: vi.fn(),
  listCollectionsByDatabase: vi.fn(),
}

const mockApplicationApi = {
  settings: vi.fn(),
  listConfigurations: vi.fn(),
  getConfig: vi.fn(),
  // never called by this composable — present so a test can prove that
  shutdown: vi.fn(),
  updateConfiguration: vi.fn(),
}

const mockSystemApi = { viewCluster: vi.fn(), systemInfo: vi.fn(), systemStats: vi.fn(), systemCapabilities: vi.fn(), healthLiveRaw: vi.fn(), healthReadyRaw: vi.fn() }

vi.mock('#imports', () => ({
  useMongocampClientApi: () => ({ databaseApi: mockDatabaseApi, applicationApi: mockApplicationApi, systemApi: mockSystemApi }),
}))

const { useMongocampSystem } = await import('../src/runtime/composables/useMongocampSystem')

beforeEach(() => {
  vi.clearAllMocks()
})

const withAbortSignal = () => expect.objectContaining({ signal: expect.any(AbortSignal) })

describe('listDatabases', () => {
  it('calls databaseApi.listDatabases with a timeout signal', async () => {
    mockDatabaseApi.listDatabases.mockResolvedValueOnce(['admin', 'app'])

    const { listDatabases } = useMongocampSystem()
    const result = await listDatabases()

    expect(mockDatabaseApi.listDatabases).toHaveBeenCalledWith(withAbortSignal())
    expect(result).toEqual(['admin', 'app'])
  })
})

describe('getDatabaseInfos', () => {
  it('calls databaseApi.databaseInfos with a timeout signal', async () => {
    const infos = [{ name: 'app', sizeOnDisk: 1024, empty: false }]
    mockDatabaseApi.databaseInfos.mockResolvedValueOnce(infos)

    const { getDatabaseInfos } = useMongocampSystem()
    const result = await getDatabaseInfos()

    expect(mockDatabaseApi.databaseInfos).toHaveBeenCalledWith(withAbortSignal())
    expect(result).toBe(infos)
  })
})

describe('getDatabaseInfo', () => {
  it('passes databaseName and a timeout signal through', async () => {
    const info = { name: 'app', sizeOnDisk: 1024, empty: false }
    mockDatabaseApi.getDatabaseInfo.mockResolvedValueOnce(info)

    const { getDatabaseInfo } = useMongocampSystem()
    const result = await getDatabaseInfo('app')

    expect(mockDatabaseApi.getDatabaseInfo).toHaveBeenCalledWith({ databaseName: 'app' }, withAbortSignal())
    expect(result).toBe(info)
  })
})

describe('listCollectionsByDatabase', () => {
  it('passes databaseName and a timeout signal through', async () => {
    mockDatabaseApi.listCollectionsByDatabase.mockResolvedValueOnce(['users', 'orders'])

    const { listCollectionsByDatabase } = useMongocampSystem()
    const result = await listCollectionsByDatabase('app')

    expect(mockDatabaseApi.listCollectionsByDatabase).toHaveBeenCalledWith({ databaseName: 'app' }, withAbortSignal())
    expect(result).toEqual(['users', 'orders'])
  })
})

describe('scope boundary', () => {
  // The settings reads came back with plan 12 (read-only, masked, with a timeout); everything that
  // changes or stops the server stays out.
  it('does not expose deleteDatabase or any write/shutdown method', () => {
    const system = useMongocampSystem()
    for (const forbidden of ['deleteDatabase', 'shutdown', 'updateConfiguration', 'setConfig']) {
      expect(system).not.toHaveProperty(forbidden)
    }
  })
})

describe('read-only server settings', () => {
  const SECRET = 'jwt-secret-value-0123456789abcdef'

  it('listConfigurations returns masked rows, with a timeout signal', async () => {
    mockApplicationApi.listConfigurations.mockResolvedValueOnce([
      { key: 'SERVER_PORT', value: 8080, configType: 'Long', needsRestartForActivation: true, comment: '' },
      { key: 'AUTH_SECRET', value: SECRET, configType: 'String', needsRestartForActivation: true, comment: '' },
    ])

    const rows = await useMongocampSystem().listConfigurations()

    expect(mockApplicationApi.listConfigurations).toHaveBeenCalledWith(withAbortSignal())
    expect(rows.map(r => [r.key, r.value, r.masked])).toEqual([['AUTH_SECRET', '••••••••', true], ['SERVER_PORT', '8080', false]])
    expect(JSON.stringify(rows)).not.toContain(SECRET)
  })

  it('getConfig asks for one key and returns it masked', async () => {
    mockApplicationApi.getConfig.mockResolvedValueOnce({ key: 'CONNECTION_PASSWORD', value: { value: 'db-password' }, configType: 'Option[String]' })

    const row = await useMongocampSystem().getConfig('CONNECTION_PASSWORD')

    expect(mockApplicationApi.getConfig).toHaveBeenCalledWith({ configurationKey: 'CONNECTION_PASSWORD' }, withAbortSignal())
    expect(row).toMatchObject({ key: 'CONNECTION_PASSWORD', value: '••••••••', masked: true })
  })

  it('getConfig throws when the server answers with something that is not a configuration', async () => {
    mockApplicationApi.getConfig.mockResolvedValueOnce(null)

    await expect(useMongocampSystem().getConfig('X')).rejects.toThrow()
  })

  it('lets a failure reach the caller', async () => {
    const error = Object.assign(new Error('x'), { name: 'FetchError' })
    mockApplicationApi.listConfigurations.mockRejectedValueOnce(error)

    await expect(useMongocampSystem().listConfigurations()).rejects.toBe(error)
  })

  it('never writes: shutdown and updateConfiguration are not even exposed', async () => {
    mockApplicationApi.listConfigurations.mockResolvedValueOnce([])
    const system = useMongocampSystem()

    await system.listConfigurations()

    expect(Object.keys(system).sort()).toEqual(['getCapabilities', 'getCluster', 'getConfig', 'getDatabaseInfo', 'getDatabaseInfos', 'getHealth', 'getServerInfo', 'getStats', 'listCollectionsByDatabase', 'listConfigurations', 'listDatabases'])
    // GET /system/settings holds nothing but the configuration map with its secrets (server 2.2) — never asked
    expect(mockApplicationApi.settings).not.toHaveBeenCalled()
    expect(mockApplicationApi.shutdown).not.toHaveBeenCalled()
    expect(mockApplicationApi.updateConfiguration).not.toHaveBeenCalled()
  })
})

describe('getCluster', () => {
  const node = { name: 'node-1', siteMaster: false, siteAddress: false, multicast: false, coordinator: true }

  it('returns coordinator and members, with a timeout signal', async () => {
    const other = { ...node, name: 'node-2', coordinator: false }
    mockSystemApi.viewCluster.mockResolvedValueOnce({ coordinator: node, members: [node, other] })

    const { getCluster } = useMongocampSystem()

    expect(await getCluster()).toEqual({ coordinator: node, members: [node, other] })
    expect(mockSystemApi.viewCluster).toHaveBeenCalledWith(withAbortSignal())
  })

  it.each([undefined, []])('falls back to the coordinator when members is %j', async (members) => {
    mockSystemApi.viewCluster.mockResolvedValueOnce({ coordinator: node, members })

    const { getCluster } = useMongocampSystem()

    expect((await getCluster()).members).toEqual([node])
  })
})

describe('getServerInfo', () => {
  it('returns the MongoDB version with a timeout signal', async () => {
    mockSystemApi.systemInfo.mockResolvedValueOnce({ mongoDbVersion: '9.0.4', mongoDbVersionArray: [9, 0, 4, 0] })

    const { getServerInfo } = useMongocampSystem()

    expect(await getServerInfo()).toEqual({ mongoDbVersion: '9.0.4', mongoDbVersionArray: [9, 0, 4, 0] })
    expect(mockSystemApi.systemInfo).toHaveBeenCalledWith(withAbortSignal())
  })

  it('defaults a missing version array to empty', async () => {
    mockSystemApi.systemInfo.mockResolvedValueOnce({ mongoDbVersion: '8.0.1' })

    const { getServerInfo } = useMongocampSystem()

    expect((await getServerInfo()).mongoDbVersionArray).toEqual([])
  })
})

describe('getStats / getCapabilities', () => {
  it('passes the stats through with a timeout signal', async () => {
    const stats = { partial: false, uptimeSeconds: 10 }
    mockSystemApi.systemStats.mockResolvedValueOnce(stats)

    const { getStats } = useMongocampSystem()

    expect(await getStats()).toBe(stats)
    expect(mockSystemApi.systemStats).toHaveBeenCalledWith(withAbortSignal())
  })

  it('passes the capabilities through with a timeout signal', async () => {
    const capabilities = { serverVersion: '1.9.0', limits: { importMaxBytes: 1, grantDeniedStatus: 401 } }
    mockSystemApi.systemCapabilities.mockResolvedValueOnce(capabilities)

    const { getCapabilities } = useMongocampSystem()

    expect(await getCapabilities()).toBe(capabilities)
    expect(mockSystemApi.systemCapabilities).toHaveBeenCalledWith(withAbortSignal())
  })
})

// server 2.11 health, answers as plan 38 phase 1 recorded them
describe('getHealth', () => {
  const ready = { status: 'ok', checks: [{ name: 'mongodb', ok: true }, { name: 'migrations', ok: true }, { name: 'shutdown', ok: true }] }

  it('reads readiness (default) and liveness', async () => {
    mockSystemApi.healthReadyRaw.mockResolvedValueOnce({ raw: new Response(JSON.stringify(ready), { status: 200 }) })
    expect(await useMongocampSystem().getHealth()).toEqual({ ok: true, checks: ready.checks })
    mockSystemApi.healthLiveRaw.mockResolvedValueOnce({ raw: new Response(JSON.stringify({ status: 'ok', checks: [] }), { status: 200 }) })
    expect(await useMongocampSystem().getHealth('live')).toEqual({ ok: true, checks: [] })
  })

  it('a 503 is an answer naming the failing check; no answer rejects', async () => {
    const body = { status: 'unavailable', checks: [{ name: 'mongodb', ok: true }, { name: 'migrations', ok: false, message: 'pending: 2026-12-04-x' }] }
    mockSystemApi.healthReadyRaw.mockRejectedValueOnce(Object.assign(new Error('Response returned an error code'), { name: 'ResponseError', response: new Response(JSON.stringify(body), { status: 503 }) }))
    expect(await useMongocampSystem().getHealth()).toEqual({ ok: false, checks: [{ name: 'mongodb', ok: true }, { name: 'migrations', ok: false, message: 'pending: 2026-12-04-x' }] })
    mockSystemApi.healthReadyRaw.mockRejectedValueOnce(Object.assign(new Error('The request failed'), { name: 'FetchError' }))
    await expect(useMongocampSystem().getHealth()).rejects.toMatchObject({ name: 'FetchError' })
  })
})
