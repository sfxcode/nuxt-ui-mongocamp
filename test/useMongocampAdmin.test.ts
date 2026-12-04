import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockAdminApi = {
  listUsers: vi.fn(),
  addUser: vi.fn(),
  updateUser: vi.fn(),
  deleteUser: vi.fn(),
  updateRolesForUser: vi.fn(),
  updatePasswordForUser: vi.fn(),
  listRoles: vi.fn(),
  addRole: vi.fn(),
  updateRole: vi.fn(),
  deleteRole: vi.fn(),
  getUser: vi.fn(),
  getRole: vi.fn(),
  generateNewApiKeyForUser: vi.fn(),
}

const mockCollectionApi = {
  listCollections: vi.fn(),
  clearCollection: vi.fn(),
  deleteCollection: vi.fn(),
  getJsonSchema: vi.fn(),
  getSchemaAnalysis: vi.fn(),
}

const mockAuthApi = { inviteUser: vi.fn() }

vi.mock('#imports', () => ({
  useMongocampClientApi: () => ({ adminApi: mockAdminApi, authApi: mockAuthApi, collectionApi: mockCollectionApi }),
}))

const { default: useMongocampAdmin } = await import('../src/runtime/composables/useMongocampAdmin')

beforeEach(() => {
  vi.clearAllMocks()
})

describe('listUsers', () => {
  it('passes the filter through', async () => {
    mockAdminApi.listUsers.mockResolvedValueOnce([{ user: 'alice' }])

    const { listUsers } = useMongocampAdmin()
    const result = await listUsers('ali')

    expect(mockAdminApi.listUsers).toHaveBeenCalledWith({ filter: 'ali' })
    expect(result).toEqual([{ user: 'alice' }])
  })

  it('defaults filter to an empty string', async () => {
    mockAdminApi.listUsers.mockResolvedValueOnce([])

    const { listUsers } = useMongocampAdmin()
    await listUsers()

    expect(mockAdminApi.listUsers).toHaveBeenCalledWith({ filter: '' })
  })
})

describe('addUser', () => {
  it('nests fields under userInformation', async () => {
    mockAdminApi.addUser.mockResolvedValueOnce({ user: 'alice' })

    const { addUser } = useMongocampAdmin()
    await addUser('alice', 'secret', 'key-123', ['admin'])

    expect(mockAdminApi.addUser).toHaveBeenCalledWith({
      userInformation: { userId: 'alice', password: 'secret', apiKey: 'key-123', roles: ['admin'] },
    })
  })

  it('leaves an empty api key out (no key) and defaults the roles', async () => {
    mockAdminApi.addUser.mockResolvedValue({ user: 'alice' })

    const { addUser } = useMongocampAdmin()
    await addUser('alice', 'secret')
    await addUser('alice', 'secret', '', ['reader'])

    expect(mockAdminApi.addUser).toHaveBeenNthCalledWith(1, { userInformation: { userId: 'alice', password: 'secret', roles: [] } })
    expect(mockAdminApi.addUser).toHaveBeenNthCalledWith(2, { userInformation: { userId: 'alice', password: 'secret', roles: ['reader'] } })
  })

  it('sends a trimmed e-mail and display name (server 3.0) and leaves empty ones out', async () => {
    mockAdminApi.addUser.mockResolvedValue({ user: 'alice' })
    const useMongocampAdmin = (await import('../src/runtime/composables/useMongocampAdmin')).default
    const { addUser } = useMongocampAdmin()
    await addUser('alice', 'secret', '', [], { email: ' alice@example.org ', displayName: '  ' })
    expect(mockAdminApi.addUser).toHaveBeenLastCalledWith({ userInformation: { userId: 'alice', password: 'secret', roles: [], email: 'alice@example.org' } })
  })
})

describe('updateUser / setUserDisabled (server 3.0)', () => {
  it('patches the user with the changes and a timeout', async () => {
    mockAdminApi.updateUser.mockResolvedValue({ user: 'alice', disabled: true })
    const useMongocampAdmin = (await import('../src/runtime/composables/useMongocampAdmin')).default
    const { updateUser, setUserDisabled } = useMongocampAdmin()
    await updateUser('alice', { displayName: 'Alice', email: null })
    expect(mockAdminApi.updateUser).toHaveBeenLastCalledWith({ userId: 'alice', userUpdateRequest: { displayName: 'Alice', email: null } }, { signal: expect.any(AbortSignal) })
    expect(await setUserDisabled('alice', true)).toEqual({ user: 'alice', disabled: true })
    expect(mockAdminApi.updateUser).toHaveBeenLastCalledWith({ userId: 'alice', userUpdateRequest: { disabled: true } }, { signal: expect.any(AbortSignal) })
  })
})

describe('inviteUser (server 3.0)', () => {
  it('posts the trimmed address and the roles, with a timeout', async () => {
    mockAuthApi.inviteUser.mockResolvedValue({ value: true })
    const useMongocampAdmin = (await import('../src/runtime/composables/useMongocampAdmin')).default
    await useMongocampAdmin().inviteUser(' new@example.org ', ['reader'])
    expect(mockAuthApi.inviteUser).toHaveBeenCalledWith({ inviteRequest: { email: 'new@example.org', roles: ['reader'] } }, { signal: expect.any(AbortSignal) })
  })
})

describe('deleteUser', () => {
  it('passes userId through', async () => {
    const { deleteUser } = useMongocampAdmin()
    await deleteUser('alice')

    expect(mockAdminApi.deleteUser).toHaveBeenCalledWith({ userId: 'alice' })
  })

  it('treats a user that is already gone (404) as deleted', async () => {
    mockAdminApi.deleteUser.mockRejectedValueOnce(Object.assign(new Error('Response returned an error code'), { name: 'ResponseError', response: { status: 404 } }))
    await expect(useMongocampAdmin().deleteUser('gone')).resolves.toEqual({ value: true })
  })

  it('still rejects other failures', async () => {
    mockAdminApi.deleteUser.mockRejectedValueOnce(new Error('boom'))
    await expect(useMongocampAdmin().deleteUser('alice')).rejects.toThrow('boom')
  })
})

describe('updateUserRoles', () => {
  it('sends roles as requestBody', async () => {
    mockAdminApi.updateRolesForUser.mockResolvedValueOnce({ user: 'alice' })

    const { updateUserRoles } = useMongocampAdmin()
    await updateUserRoles('alice', ['admin', 'editor'])

    expect(mockAdminApi.updateRolesForUser).toHaveBeenCalledWith({ userId: 'alice', requestBody: ['admin', 'editor'] })
  })
})

describe('updateUserPassword', () => {
  it('nests password under passwordUpdateRequest', async () => {
    const { updateUserPassword } = useMongocampAdmin()
    await updateUserPassword('alice', 'new-secret')

    expect(mockAdminApi.updatePasswordForUser).toHaveBeenCalledWith({
      userId: 'alice',
      passwordUpdateRequest: { password: 'new-secret' },
    })
  })
})

describe('listRoles', () => {
  it('passes the filter through', async () => {
    mockAdminApi.listRoles.mockResolvedValueOnce([{ name: 'admin' }])

    const { listRoles } = useMongocampAdmin()
    const result = await listRoles('adm')

    expect(mockAdminApi.listRoles).toHaveBeenCalledWith({ filter: 'adm' })
    expect(result).toEqual([{ name: 'admin' }])
  })

  it('defaults filter to an empty string', async () => {
    mockAdminApi.listRoles.mockResolvedValueOnce([])

    const { listRoles } = useMongocampAdmin()
    await listRoles()

    expect(mockAdminApi.listRoles).toHaveBeenCalledWith({ filter: '' })
  })
})

describe('listCollections', () => {
  it('delegates to collectionApi.listCollections with no arguments', async () => {
    mockCollectionApi.listCollections.mockResolvedValueOnce(['users', 'orders'])

    const { listCollections } = useMongocampAdmin()
    const result = await listCollections()

    expect(mockCollectionApi.listCollections).toHaveBeenCalledWith()
    expect(result).toEqual(['users', 'orders'])
  })
})

describe('addRole', () => {
  it('nests fields under role', async () => {
    mockAdminApi.addRole.mockResolvedValueOnce({ name: 'editor' })

    const { addRole } = useMongocampAdmin()
    await addRole('editor', true, [{ name: 'users', read: true, write: false, administrate: false, grantType: 'COLLECTION' }])

    expect(mockAdminApi.addRole).toHaveBeenCalledWith({
      role: {
        name: 'editor',
        isAdmin: true,
        collectionGrants: [{ name: 'users', read: true, write: false, administrate: false, grantType: 'COLLECTION' }],
      },
    })
  })

  it('defaults isAdmin to false and collectionGrants to an empty array', async () => {
    mockAdminApi.addRole.mockResolvedValueOnce({ name: 'editor' })

    const { addRole } = useMongocampAdmin()
    await addRole('editor')

    expect(mockAdminApi.addRole).toHaveBeenCalledWith({
      role: { name: 'editor', isAdmin: false, collectionGrants: [] },
    })
  })
})

describe('updateRole', () => {
  it('nests fields under updateRoleRequest', async () => {
    mockAdminApi.updateRole.mockResolvedValueOnce({ name: 'editor' })

    const { updateRole } = useMongocampAdmin()
    await updateRole('editor', true, [{ name: 'users', read: true, write: true, administrate: false, grantType: 'COLLECTION' }])

    expect(mockAdminApi.updateRole).toHaveBeenCalledWith({
      roleName: 'editor',
      updateRoleRequest: {
        isAdmin: true,
        collectionGrants: [{ name: 'users', read: true, write: true, administrate: false, grantType: 'COLLECTION' }],
      },
    })
  })

  it('defaults collectionGrants to an empty array', async () => {
    mockAdminApi.updateRole.mockResolvedValueOnce({ name: 'editor' })

    const { updateRole } = useMongocampAdmin()
    await updateRole('editor', false)

    expect(mockAdminApi.updateRole).toHaveBeenCalledWith({
      roleName: 'editor',
      updateRoleRequest: { isAdmin: false, collectionGrants: [] },
    })
  })
})

describe('deleteRole', () => {
  it('passes roleName through', async () => {
    const { deleteRole } = useMongocampAdmin()
    await deleteRole('editor')

    expect(mockAdminApi.deleteRole).toHaveBeenCalledWith({ roleName: 'editor' })
  })
})

describe('collection lifecycle', () => {
  it.each([
    ['clearCollection', 'clearCollection'],
    ['deleteCollection', 'deleteCollection'],
    ['getJsonSchema', 'getJsonSchema'],
  ] as const)('%s calls the API with the collection name and a timeout signal', async (method, apiMethod) => {
    mockCollectionApi[apiMethod].mockResolvedValueOnce({ ok: true })

    const result = await useMongocampAdmin()[method]('scratch')

    expect(mockCollectionApi[apiMethod]).toHaveBeenCalledWith({ collectionName: 'scratch' }, { signal: expect.any(AbortSignal) })
    expect(result).toEqual({ ok: true })
  })

  it('lets a rejected call (timeout, 403) reach the caller', async () => {
    const error = Object.assign(new Error('forbidden'), { response: { status: 403 } })
    mockCollectionApi.deleteCollection.mockRejectedValueOnce(error)

    await expect(useMongocampAdmin().deleteCollection('scratch')).rejects.toBe(error)
  })
})

describe('getUser / getRole / regenerateUserApiKey', () => {
  it('getUser asks the API for one user by id, with a timeout signal', async () => {
    mockAdminApi.getUser.mockResolvedValueOnce({ user: 'alice' })

    const result = await useMongocampAdmin().getUser('alice')

    expect(mockAdminApi.getUser).toHaveBeenCalledWith({ userId: 'alice' }, { signal: expect.any(AbortSignal) })
    expect(result).toEqual({ user: 'alice' })
  })

  it('getRole asks the API for one role by name, with a timeout signal', async () => {
    mockAdminApi.getRole.mockResolvedValueOnce({ name: 'support' })

    const result = await useMongocampAdmin().getRole('support')

    expect(mockAdminApi.getRole).toHaveBeenCalledWith({ roleName: 'support' }, { signal: expect.any(AbortSignal) })
    expect(result).toEqual({ name: 'support' })
  })

  it('regenerateUserApiKey calls the misspelled client method exactly once and returns the plain key', async () => {
    mockAdminApi.generateNewApiKeyForUser.mockResolvedValueOnce({ value: 'new-key' })

    const result = await useMongocampAdmin().regenerateUserApiKey('alice')

    expect(mockAdminApi.generateNewApiKeyForUser).toHaveBeenCalledTimes(1)
    expect(mockAdminApi.generateNewApiKeyForUser).toHaveBeenCalledWith({ userId: 'alice' }, { signal: expect.any(AbortSignal) })
    expect(result).toBe('new-key')
  })

  it('lets a rejected regeneration reach the caller (the old key may still be valid)', async () => {
    const error = Object.assign(new Error('forbidden'), { response: { status: 403 } })
    mockAdminApi.generateNewApiKeyForUser.mockRejectedValueOnce(error)

    await expect(useMongocampAdmin().regenerateUserApiKey('alice')).rejects.toBe(error)
  })
})

describe('getSchemaAnalysis', () => {
  const withSignal = () => expect.objectContaining({ signal: expect.any(AbortSignal) })

  it('asks the server for an explicit sample size (never 0) and depth 3, with an abort signal', async () => {
    mockCollectionApi.getSchemaAnalysis.mockResolvedValueOnce({ count: 5000, sample: 5000, percentageOfAnalysed: 1, fields: [] })

    const { getSchemaAnalysis } = useMongocampAdmin()
    const result = await getSchemaAnalysis('people', 5000)

    expect(mockCollectionApi.getSchemaAnalysis).toHaveBeenCalledWith({ collectionName: 'people', sampleSize: 5000, depth: 3 }, withSignal())
    expect(result.count).toBe(5000)
  })

  it('never sends 0 or a negative size, which the server answers with no fields / a 500', async () => {
    mockCollectionApi.getSchemaAnalysis.mockResolvedValue({ count: 0, sample: 0, percentageOfAnalysed: 0 })
    const { getSchemaAnalysis } = useMongocampAdmin()

    await getSchemaAnalysis('people', 0)
    await getSchemaAnalysis('people', -1)

    expect(mockCollectionApi.getSchemaAnalysis.mock.calls.map(call => call[0].sampleSize)).toEqual([1, 1])
  })

  it('caps the size at 1 000 000 documents and passes a custom depth', async () => {
    mockCollectionApi.getSchemaAnalysis.mockResolvedValueOnce({ count: 1, sample: 1, percentageOfAnalysed: 1 })

    await useMongocampAdmin().getSchemaAnalysis('big', 5_000_000, 1)

    expect(mockCollectionApi.getSchemaAnalysis).toHaveBeenCalledWith({ collectionName: 'big', sampleSize: 1_000_000, depth: 1 }, withSignal())
  })

  it('lets a failure through to the caller', async () => {
    mockCollectionApi.getSchemaAnalysis.mockRejectedValueOnce(new Error('boom'))

    await expect(useMongocampAdmin().getSchemaAnalysis('people', 10)).rejects.toThrow('boom')
  })
})
