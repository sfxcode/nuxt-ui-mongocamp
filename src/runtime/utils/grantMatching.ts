// Which grants allow what — the pure part of `useMongocampPermissions` and the permission matrix. A grant is
// `{ name, read, write, administrate, grantType }`. The rules are server 2.6's, verified live on 2026-12-01 with a scratch
// non-admin (brain/project/mongocamp-server-2-6-behavior.md "Grant types and buckets", server-core `AuthorizedUser`):
// - `COLLECTION` grants a collection, its `name` matched exactly but ignoring case — or `*` for every collection
//   (`mc_*` included). It never opens a bucket's file API, not even on `<bucket>.files` / `.chunks`.
// - `BUCKET` grants the file API of a GridFS bucket (`/mongodb/buckets/{bucket}/files…`) by bucket name or `*`.
// - `BUCKET_META` grants the bucket like `BUCKET` and its `<bucket>.files` collection like `COLLECTION` (`*` ⇒ every
//   `*.files`); not `<bucket>.chunks`.
// The `read` / `write` / `administrate` flags are independent; several grants add up.

export type GrantPermission = 'read' | 'write' | 'administrate'
export type GrantKind = 'collection' | 'bucket' | 'bucketMeta' | 'other'

const ALL = '*'
const FILES_SUFFIX = '.files'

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

const named = (grant: Record<string, unknown>, wanted: string) => {
  const name = normalise(grant.name)
  return name === ALL || name === wanted
}

/**
 * Whether the grants allow `permission` on the collection `collection`: `true` / `false`, or `undefined` without a grant
 * list (callers then show the action and let the server refuse). A `BUCKET_META` grant counts for `<bucket>.files`.
 */
export function permissionFromGrants(grants: unknown, collection: string, permission: GrantPermission): boolean | undefined {
  if (!Array.isArray(grants)) return undefined
  const wanted = normalise(collection)
  const files = wanted.endsWith(FILES_SUFFIX) ? wanted.slice(0, -FILES_SUFFIX.length) : undefined
  return grants.some((grant) => {
    if (!isObject(grant) || grant[permission] !== true) return false
    const kind = grantKind(grant)
    if (kind === 'collection') return named(grant, wanted)
    return kind === 'bucketMeta' && files !== undefined && named(grant, files)
  })
}

/** Whether the grants allow `permission` on the file API of the GridFS bucket `bucket` (`undefined` without a grant list). */
export function bucketPermission(grants: unknown, bucket: string, permission: GrantPermission): boolean | undefined {
  if (!Array.isArray(grants)) return undefined
  const wanted = normalise(bucket)
  return grants.some((grant) => {
    if (!isObject(grant) || grant[permission] !== true) return false
    const kind = grantKind(grant)
    return (kind === 'bucket' || kind === 'bucketMeta') && named(grant, wanted)
  })
}
