import { describe, it, expect } from 'vitest'
import { bucketPermission, grantKind, isInternalName, permissionFromGrants } from '../src/runtime/utils/grantMatching'

const grant = (name: string, read: boolean, write: boolean, administrate = false, grantType: string | undefined = 'COLLECTION') => ({ name, read, write, administrate, grantType })

describe('permissionFromGrants', () => {
  const grants = [grant('customers', true, false), grant('orders', true, true, true)]

  it('answers from the flags of the grant with that name', () => {
    expect(permissionFromGrants(grants, 'customers', 'read')).toBe(true)
    expect(permissionFromGrants(grants, 'customers', 'write')).toBe(false)
    expect(permissionFromGrants(grants, 'customers', 'administrate')).toBe(false)
    expect(permissionFromGrants(grants, 'orders', 'write')).toBe(true)
    expect(permissionFromGrants(grants, 'orders', 'administrate')).toBe(true)
  })

  it('says no for a collection without a grant — and for every permission', () => {
    expect(permissionFromGrants(grants, 'invoices', 'read')).toBe(false)
    expect(permissionFromGrants(grants, 'invoices', 'write')).toBe(false)
    expect(permissionFromGrants([], 'customers', 'read')).toBe(false)
  })

  it('matches the name exactly, no prefixes — but `*` is every ordinary collection', () => {
    expect(permissionFromGrants([grant('cust*', true, true)], 'customers', 'read')).toBe(false)
    expect(permissionFromGrants([grant('customers', true, true)], 'customers_archive', 'read')).toBe(false)
    expect(permissionFromGrants([grant('customers_archive', true, true)], 'customers', 'read')).toBe(false)
    expect(permissionFromGrants([grant('*', true, false)], 'customers', 'read')).toBe(true)
    // server 3.0: a bucket's .files is the server's own — `*` no longer reaches it
    expect(permissionFromGrants([grant('*', true, false)], 'images.files', 'read')).toBe(false)
    expect(permissionFromGrants([grant('*', true, false)], 'customers', 'write')).toBe(false)
  })

  it('ignores case, like the server does, and whitespace around the name', () => {
    expect(permissionFromGrants([grant('Customers', true, true)], 'customers', 'write')).toBe(true)
    expect(permissionFromGrants([grant('customers', true, true)], 'CUSTOMERS', 'write')).toBe(true)
    expect(permissionFromGrants([grant(' customers ', true, true)], 'customers', 'read')).toBe(true)
  })

  it('does not let one flag imply another', () => {
    expect(permissionFromGrants([grant('c', false, true)], 'c', 'read')).toBe(false)
    expect(permissionFromGrants([grant('c', true, false, true)], 'c', 'write')).toBe(false)
  })

  it('adds up several grants for the same name: any one that allows it is enough', () => {
    const several = [grant('c', true, false), grant('C', false, true)]

    expect(permissionFromGrants(several, 'c', 'read')).toBe(true)
    expect(permissionFromGrants(several, 'c', 'write')).toBe(true)
    expect(permissionFromGrants(several, 'c', 'administrate')).toBe(false)
  })

  it('only counts collection grants (and a bucket+files grant for `<bucket>.files`); one without a type is a collection grant', () => {
    expect(permissionFromGrants([grant('c', true, true, false, 'BUCKET')], 'c', 'read')).toBe(false)
    expect(permissionFromGrants([grant('images', true, false, false, 'BUCKET')], 'images.files', 'read')).toBe(false)
    expect(permissionFromGrants([grant('images', true, false, false, 'BUCKET_META')], 'images.files', 'read')).toBe(true)
    expect(permissionFromGrants([grant('images', true, false, false, 'BUCKET_META')], 'images.chunks', 'read')).toBe(false)
    expect(permissionFromGrants([grant('*', true, false, false, 'BUCKET_META')], 'images.files', 'read')).toBe(true)
    expect(permissionFromGrants([grant('*', true, false, false, 'BUCKET_META')], 'orders', 'read')).toBe(false)
    expect(permissionFromGrants([grant('c', true, true, false, undefined)], 'c', 'read')).toBe(true)
    expect(permissionFromGrants([grant('c', true, true, false, 'collection')], 'c', 'read')).toBe(true)
  })

  it('cannot decide without a grant list; a bucket member is an ordinary collection for collection grants', () => {
    expect(permissionFromGrants(undefined, 'c', 'read')).toBeUndefined()
    expect(permissionFromGrants(null, 'c', 'read')).toBeUndefined()
    expect(permissionFromGrants('grants', 'c', 'read')).toBeUndefined()
    expect(permissionFromGrants(grants, 'images.files', 'write')).toBe(false)
    expect(permissionFromGrants([grant('images.chunks', true, false)], 'images.chunks', 'read')).toBe(true)
  })

  it('survives malformed entries and requires a real boolean true', () => {
    expect(permissionFromGrants([null, 'x', 5, {}, { name: 'c', read: 'true' }, { name: 5, read: true }], 'c', 'read')).toBe(false)
    expect(permissionFromGrants([null, { name: 'c', read: true }], 'c', 'read')).toBe(true)
  })
})

// the bucket file API (`/mongodb/buckets/{bucket}/files…`) — live on server 2.6, 2026-12-01
describe('bucketPermission', () => {
  it('BUCKET and BUCKET_META grants open the bucket, by name (any case) or `*`', () => {
    expect(bucketPermission([grant('images', true, false, false, 'BUCKET')], 'images', 'read')).toBe(true)
    expect(bucketPermission([grant('Images', true, false, false, 'BUCKET_META')], 'images', 'read')).toBe(true)
    expect(bucketPermission([grant('*', true, true, false, 'BUCKET')], 'images', 'write')).toBe(true)
    expect(bucketPermission([grant('images', true, false, false, 'BUCKET')], 'images', 'write')).toBe(false)
    expect(bucketPermission([grant('images', true, false, false, 'BUCKET')], 'photos', 'read')).toBe(false)
  })

  it('collection grants never open a bucket — not on its .files/.chunks, not `*`', () => {
    expect(bucketPermission([grant('images.files', true, true), grant('images.chunks', true, true)], 'images', 'read')).toBe(false)
    expect(bucketPermission([grant('*', true, true)], 'images', 'read')).toBe(false)
  })

  it('cannot decide without a grant list', () => {
    expect(bucketPermission(undefined, 'images', 'read')).toBeUndefined()
  })
})

describe('grantKind', () => {
  it('reads the type ignoring case; none is a collection grant', () => {
    expect(grantKind({ grantType: 'COLLECTION' })).toBe('collection')
    expect(grantKind({})).toBe('collection')
    expect(grantKind({ grantType: 'bucket' })).toBe('bucket')
    expect(grantKind({ grantType: 'BUCKET_META' })).toBe('bucketMeta')
    expect(grantKind({ grantType: 'OTHER' })).toBe('other')
  })
})

// server 3.0 (server-core `isInternalName`; contract test `a * grant does not reach the server's own collections`)
describe('server-owned names (server 3.0)', () => {
  it('isInternalName: mc_* and system.* (collections and buckets), .files/.chunks collections, .variants buckets', () => {
    for (const name of ['mc_users', 'MC_roles', 'system.views', 'images.files', 'images.chunks', 'db:mc_audit']) expect(isInternalName(name, 'collection')).toBe(true)
    for (const name of ['orders', 'my_mc', 'db:orders', 'files']) expect(isInternalName(name, 'collection')).toBe(false)
    for (const name of ['mc_backups', 'avatars.variants', 'system.x']) expect(isInternalName(name, 'bucket')).toBe(true)
    for (const name of ['avatars', 'images.files']) expect(isInternalName(name, 'bucket')).toBe(false)
    expect(isInternalName('app_users', 'collection', 'app_')).toBe(true)
    expect(isInternalName('mc_users', 'collection', '')).toBe(false)
  })

  it('`*` reaches none of them; a grant that names one does', () => {
    const star = [grant('*', true, true, true)]
    expect(permissionFromGrants(star, 'mc_users', 'read')).toBe(false)
    expect(permissionFromGrants(star, 'images.chunks', 'read')).toBe(false)
    expect(permissionFromGrants([grant('mc_users', true, false)], 'mc_users', 'read')).toBe(true)
    expect(bucketPermission([grant('*', true, true, false, 'BUCKET')], 'mc_backups', 'read')).toBe(false)
    expect(bucketPermission([grant('*', true, true, false, 'BUCKET')], 'avatars.variants', 'read')).toBe(false)
    expect(bucketPermission([grant('mc_backups', true, false, false, 'BUCKET')], 'mc_backups', 'read')).toBe(true)
  })

  it('bucket meta: `*` and `*.files` reach the .files of ordinary buckets only', () => {
    expect(permissionFromGrants([grant('*', true, false, false, 'BUCKET_META')], 'images.files', 'read')).toBe(true)
    expect(permissionFromGrants([grant('*', true, false, false, 'BUCKET_META')], 'mc_backups.files', 'read')).toBe(false)
    expect(permissionFromGrants([grant('*.files', true, false)], 'images.files', 'read')).toBe(true)
    expect(permissionFromGrants([grant('*.files', true, false)], 'mc_backups.files', 'read')).toBe(false)
    expect(permissionFromGrants([grant('mc_backups', true, false, false, 'BUCKET_META')], 'mc_backups.files', 'read')).toBe(true)
  })
})
