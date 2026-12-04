// Which grants allow what — the pure part of `useMongocampPermissions` and the permission matrix. A grant is
// `{ name, read, write, administrate, grantType }`. The rules are server 2.6's, verified live on 2026-12-01 with a scratch
// non-admin (brain/project/mongocamp-server-2-6-behavior.md "Grant types and buckets", server-core `AuthorizedUser`):
// - `COLLECTION` grants a collection, its `name` matched exactly but ignoring case — or `*` for every collection except the
//   server's own (server 3.0, `isInternalName` below). It never opens a bucket's file API, not even on `<bucket>.files` / `.chunks`.
// - `BUCKET` grants the file API of a GridFS bucket (`/mongodb/buckets/{bucket}/files…`) by bucket name or `*`.
// - `BUCKET_META` grants the bucket like `BUCKET` and its `<bucket>.files` collection like `COLLECTION` (`*` ⇒ every
//   `*.files`); not `<bucket>.chunks`.
// The `read` / `write` / `administrate` flags are independent; several grants add up. Server 3.0 (security review H5/M1,
// server-core `src/auth/model.ts` `isInternalName`): a `*` grant does not reach the server's own collections and buckets —
// only a grant that names them, or an administrator.

export type GrantPermission = 'read' | 'write' | 'administrate'
export type GrantKind = 'collection' | 'bucket' | 'bucketMeta' | 'other'

const ALL = '*'
const FILES_SUFFIX = '.files'
/** The server's default `AUTH_PREFIX` of its internal collections and buckets. */
export const DEFAULT_INTERNAL_PREFIX = 'mc_'

/**
 * Server 3.0: a collection or bucket of the server itself, which a `*` grant does not reach — the `AUTH_PREFIX` (`mc_*`:
 * users, roles, configuration, audit, backups, …) and `system.*` names, a bucket's `.files` / `.chunks` collections and the
 * `.variants` buckets of image variants. `database:name` is judged by `name`.
 */
export function isInternalName(name: string, kind: 'collection' | 'bucket', prefix: string = DEFAULT_INTERNAL_PREFIX): boolean {
  const separator = name.indexOf(':')
  const plain = (separator === -1 ? name : name.slice(separator + 1)).toLowerCase()
  if (plain.startsWith('system.') || (prefix !== '' && plain.startsWith(prefix.toLowerCase()))) return true
  return kind === 'collection' ? plain.endsWith(FILES_SUFFIX) || plain.endsWith('.chunks') : plain.endsWith('.variants')
}

const normalise = (value: unknown): string => (typeof value === 'string' ? value.trim().toLowerCase() : '')

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** The kind of a grant by its `grantType` (any case); a grant without one is a collection grant (the module writes it so). */
export function grantKind(grant: { grantType?: unknown }): GrantKind {
  const type = normalise(grant.grantType)
  if (type === '' || type === 'collection') return 'collection'
  if (type === 'bucket') return 'bucket'
  if (type === 'bucket_meta') return 'bucketMeta'
  return 'other'
}

// a grant that names `wanted`, or `*` unless `wanted` is one of the server's own names
const named = (grant: Record<string, unknown>, wanted: string, internal: boolean) => {
  const name = normalise(grant.name)
  return name === wanted || (name === ALL && !internal)
}

/**
 * Whether the grants allow `permission` on the collection `collection`: `true` / `false`, or `undefined` without a grant
 * list (callers then show the action and let the server refuse). A `BUCKET_META` grant counts for `<bucket>.files`.
 */
export function permissionFromGrants(grants: unknown, collection: string, permission: GrantPermission): boolean | undefined {
  if (!Array.isArray(grants)) return undefined
  const wanted = normalise(collection)
  const internal = isInternalName(wanted, 'collection')
  const files = wanted.endsWith(FILES_SUFFIX) ? wanted.slice(0, -FILES_SUFFIX.length) : undefined
  // a bucket's `.files` is reached by a bucket meta grant of that bucket, or of every bucket that is not the server's own
  const filesOfOrdinaryBucket = files !== undefined && !isInternalName(files, 'bucket')
  return grants.some((grant) => {
    if (!isObject(grant) || grant[permission] !== true) return false
    const kind = grantKind(grant)
    if (kind === 'collection') return named(grant, wanted, internal) || (filesOfOrdinaryBucket && normalise(grant.name) === `${ALL}${FILES_SUFFIX}`)
    return kind === 'bucketMeta' && files !== undefined && named(grant, files, !filesOfOrdinaryBucket)
  })
}

/** Whether the grants allow `permission` on the file API of the GridFS bucket `bucket` (`undefined` without a grant list). */
export function bucketPermission(grants: unknown, bucket: string, permission: GrantPermission): boolean | undefined {
  if (!Array.isArray(grants)) return undefined
  const wanted = normalise(bucket)
  const internal = isInternalName(wanted, 'bucket')
  return grants.some((grant) => {
    if (!isObject(grant) || grant[permission] !== true) return false
    const kind = grantKind(grant)
    return (kind === 'bucket' || kind === 'bucketMeta') && named(grant, wanted, internal)
  })
}
