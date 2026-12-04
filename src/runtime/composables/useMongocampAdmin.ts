import { useMongocampClientApi } from '#imports'
import type { Grant, JsonSchema, JsonValueBoolean, Role, SchemaAnalysis, SuggestedValidator, UserProfile, UserUpdateRequest } from '@sfxcode/nuxt-mongocamp-server'
import { analysisSampleSize, analysisTimeoutMs } from '../utils/schemaAnalysis'
import { ignoringNotFound } from '../utils/serverError'

const REQUEST_TIMEOUT_MS = 15000

// The generated client has no timeout; a hung server would leave the confirm modal spinning forever.
function withTimeout(): RequestInit {
  return { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
}

export default () => {
  const { adminApi, authApi, collectionApi } = useMongocampClientApi()

  async function listUsers(filter: string = ''): Promise<UserProfile[]> {
    return adminApi.listUsers({ filter })
  }

  // an empty api key means "no key": it is left out (server 2.9 stores `""` as no key too)
  // server 3.0: optional `email` / `displayName` (empty ones are left out)
  async function addUser(userId: string, password: string, apiKey: string = '', roles: string[] = [], fields: { email?: string, displayName?: string } = {}): Promise<UserProfile> {
    const email = fields.email?.trim()
    const displayName = fields.displayName?.trim()
    return adminApi.addUser({
      userInformation: {
        userId,
        password,
        ...(apiKey ? { apiKey } : {}),
        roles,
        ...(email ? { email } : {}),
        ...(displayName ? { displayName } : {}),
      },
    })
  }

  // server 3.0 `PATCH /admin/users/{id}`: e-mail, display name, verified flag, disabled. `null` removes a field;
  // an address another user has is a 409 (code 4093); disabling revokes the user's tokens and sessions.
  async function updateUser(userId: string, changes: UserUpdateRequest): Promise<UserProfile> {
    return adminApi.updateUser({ userId, userUpdateRequest: changes }, withTimeout())
  }

  // server 3.0 `POST /auth/invite` (AUTH_REGISTRATION=invite, administrators): the server mails a registration link
  // (`/register?token=`) through the app's `mongocamp:auth:mail` hook; with another setting it is a 400 naming it
  async function inviteUser(email: string, roles: string[] = []): Promise<void> {
    await authApi.inviteUser({ inviteRequest: { email: email.trim(), roles } }, withTimeout())
  }

  async function setUserDisabled(userId: string, disabled: boolean): Promise<UserProfile> {
    return updateUser(userId, { disabled })
  }

  // a user that is already gone (server 2.0: 404) counts as deleted, as it did on 1.x
  async function deleteUser(userId: string): Promise<JsonValueBoolean> {
    return (await ignoringNotFound(() => adminApi.deleteUser({ userId }))) ?? { value: true }
  }

  async function updateUserRoles(userId: string, roles: string[]): Promise<UserProfile> {
    return adminApi.updateRolesForUser({ userId, requestBody: roles })
  }

  async function updateUserPassword(userId: string, password: string) {
    return adminApi.updatePasswordForUser({ userId, passwordUpdateRequest: { password } })
  }

  async function listRoles(filter: string = ''): Promise<Role[]> {
    return adminApi.listRoles({ filter })
  }

  async function listCollections(): Promise<string[]> {
    return collectionApi.listCollections()
  }

  async function addRole(name: string, isAdmin: boolean = false, collectionGrants: Grant[] = []): Promise<Role> {
    return adminApi.addRole({
      role: {
        name,
        isAdmin,
        collectionGrants,
      },
    })
  }

  async function updateRole(roleName: string, isAdmin: boolean, collectionGrants: Grant[] = []): Promise<Role> {
    return adminApi.updateRole({ roleName, updateRoleRequest: { isAdmin, collectionGrants } })
  }

  async function deleteRole(roleName: string): Promise<JsonValueBoolean> {
    return (await ignoringNotFound(() => adminApi.deleteRole({ roleName }))) ?? { value: true }
  }

  // Irreversible: removes every document / the collection itself. Callers gate these behind a
  // type-the-name confirmation and `isProtectedCollection`. A collection that no longer exists (server 2.0: 404) has
  // nothing to clear and is already dropped, so both resolve.
  async function clearCollection(collectionName: string): Promise<JsonValueBoolean> {
    return (await ignoringNotFound(() => collectionApi.clearCollection({ collectionName }, withTimeout()))) ?? { value: true }
  }

  async function deleteCollection(collectionName: string): Promise<JsonValueBoolean> {
    return (await ignoringNotFound(() => collectionApi.deleteCollection({ collectionName }, withTimeout()))) ?? { value: true }
  }

  async function getJsonSchema(collectionName: string): Promise<JsonSchema> {
    return collectionApi.getJsonSchema({ collectionName }, withTimeout())
  }

  // The server's own field analysis of up to `documents` documents (default depth 3; server 2.0 reads ~86 000 documents per
  // second), so the timeout grows with the size. Not used by default: the client-side `$sample` statistics need no extra
  // request, this is the explicit "analyse everything" action.
  async function getSchemaAnalysis(collectionName: string, documents: number, depth: number = 3): Promise<SchemaAnalysis> {
    const sampleSize = analysisSampleSize(documents)
    return collectionApi.getSchemaAnalysis({ collectionName, sampleSize, depth }, { signal: AbortSignal.timeout(analysisTimeoutMs(sampleSize)) })
  }

  // Server 2.3: a MongoDB `$jsonSchema` validator suggested from a sample of the documents (default 1 000 on the server);
  // 404 for a collection that does not exist. Nothing is changed on the server.
  async function getSuggestedValidator(collectionName: string, sampleSize?: number): Promise<SuggestedValidator> {
    return collectionApi.getSuggestedValidator({ collectionName, ...(sampleSize === undefined ? {} : { sampleSize }) }, withTimeout())
  }

  async function getUser(userId: string): Promise<UserProfile> {
    return adminApi.getUser({ userId }, withTimeout())
  }

  async function getRole(roleName: string): Promise<Role> {
    return adminApi.getRole({ roleName }, withTimeout())
  }

  // Invalidates the user's current key immediately (`generateNewApiKeyForUser`, the fixed name since server 2.6). The new
  // key is returned once, for the caller to show and discard — it is never stored here.
  async function regenerateUserApiKey(userId: string): Promise<string> {
    const result = await adminApi.generateNewApiKeyForUser({ userId }, withTimeout())
    return result.value
  }

  return { listUsers, addUser, updateUser, setUserDisabled, inviteUser, deleteUser, updateUserRoles, updateUserPassword, listRoles, addRole, updateRole, deleteRole, listCollections, clearCollection, deleteCollection, getJsonSchema, getSchemaAnalysis, getSuggestedValidator, getUser, getRole, regenerateUserApiKey }
}
