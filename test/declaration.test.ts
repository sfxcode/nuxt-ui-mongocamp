import { describe, expect, it } from 'vitest'
import {
  behavioursOf,
  deletedMarkOf,
  isProtectedField,
  isServerOwnedField,
  isSystemField,
  normalizeDeclaration,
  preservedOnInsert,
  fileRefOf,
  draftStateOf,
  withoutDraftInternals,
  versionOf,
  declaredIndexNamed,
  isManagedIndexName,
  refOf,
} from '../src/runtime/utils/declaration'

// recorded from server 2.5.0 (2026-11-30, brain/project/mongocamp-server-2-3-behaviours.md)
const VERSIONED = {
  name: 'e2e_versioned',
  database: 'nuxt-ui-mongocamp-test',
  validation: 'warn',
  systemFields: ['createdAt', 'updatedAt', 'createdBy', 'updatedBy', '_v'],
  protectedFields: ['secret'],
  indexes: [],
  refs: [],
  timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt', createdBy: 'createdBy', updatedBy: 'updatedBy' },
  versioned: { mode: 'counter', field: '_v', required: true },
}
const SOFT = { name: 'e2e_soft', database: 'db', validation: 'warn', systemFields: ['deletedAt'], protectedFields: [], indexes: [], refs: [], softDelete: { field: 'deletedAt' }, audit: { retentionDays: 365 } }
const STAMPED = {
  name: 'e2e_stamped',
  database: 'db',
  validation: 'error',
  systemFields: ['metaData.created', 'metaData.updated'],
  protectedFields: [],
  timestamps: { createdAt: 'metaData.created', updatedAt: 'metaData.updated' },
  versioned: { mode: 'timestamp', field: 'metaData.updated', required: true },
}
const OWNED = { name: 'e2e_owned', database: 'db', validation: 'off', systemFields: ['owner'], protectedFields: [], owner: { field: 'owner', read: 'own' } }

describe('normalizeDeclaration', () => {
  it('reads every behaviour the server resolved', () => {
    expect(normalizeDeclaration(VERSIONED)).toEqual({
      name: 'e2e_versioned',
      database: 'nuxt-ui-mongocamp-test',
      validation: 'warn',
      systemFields: ['createdAt', 'updatedAt', 'createdBy', 'updatedBy', '_v'],
      protectedFields: ['secret'],
      timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt', createdBy: 'createdBy', updatedBy: 'updatedBy' },
      versioned: { mode: 'counter', field: '_v', required: true },
      indexes: [],
      refs: [],
      referencedBy: [],
      fileRefs: [],
      views: [],
    })
    expect(normalizeDeclaration(SOFT)).toMatchObject({ softDelete: { field: 'deletedAt' }, audit: { retentionDays: 365 } })
    expect(normalizeDeclaration(STAMPED)).toMatchObject({ validation: 'error', versioned: { mode: 'timestamp', field: 'metaData.updated', required: true } })
    expect(normalizeDeclaration(OWNED)).toMatchObject({ validation: 'off', owner: { field: 'owner', read: 'own' } })
    expect(normalizeDeclaration({ ...SOFT, softDelete: { field: 'gone', purgeAfterDays: 30 } })?.softDelete).toEqual({ field: 'gone', purgeAfterDays: 30 })
  })

  it('turns a garbled behaviour off instead of failing, and refuses what is no declaration', () => {
    const odd = normalizeDeclaration({ name: 'x', systemFields: ['a', 3, ''], versioned: { mode: 'counter' }, owner: { field: 'o', read: 'weird' }, timestamps: 'yes', audit: {} })
    expect(odd).toEqual({ name: 'x', database: '', validation: 'warn', systemFields: ['a'], protectedFields: [], indexes: [], refs: [], referencedBy: [], fileRefs: [], views: [], owner: { field: 'o', read: 'custom' }, audit: { retentionDays: 365 } })
    expect(normalizeDeclaration(null)).toBeNull()
    expect(normalizeDeclaration([])).toBeNull()
    expect(normalizeDeclaration({ systemFields: [] })).toBeNull()
  })
})

describe('behavioursOf', () => {
  it('flags each behaviour, all off without a declaration', () => {
    const off = { search: false, tenant: false, drafts: false, access: false, embedding: false }
    expect(behavioursOf(normalizeDeclaration(VERSIONED))).toEqual({ timestamps: true, owner: false, softDelete: false, versioned: true, audit: false, ...off })
    expect(behavioursOf(null)).toEqual({ timestamps: false, owner: false, softDelete: false, versioned: false, audit: false, ...off })
  })
})

describe('server-owned fields', () => {
  const versioned = normalizeDeclaration(VERSIONED)
  const stamped = normalizeDeclaration(STAMPED)

  it('matches a system field, anything inside it, never a sibling or a mere prefix', () => {
    expect(isSystemField(versioned, '_v')).toBe(true)
    expect(isSystemField(versioned, 'createdAt')).toBe(true)
    expect(isSystemField(versioned, 'name')).toBe(false)
    expect(isSystemField(stamped, 'metaData.updated')).toBe(true)
    expect(isSystemField(stamped, 'metaData.updated.x')).toBe(true)
    expect(isSystemField(stamped, 'metaData')).toBe(false)
    expect(isSystemField(stamped, 'metaData.tags')).toBe(false)
    expect(isSystemField(stamped, 'metaData.updatedBy')).toBe(false)
    // a key with a literal dot is one key, not the nested path
    expect(isSystemField(stamped, 'metaData\\.updated')).toBe(false)
    expect(isSystemField(null, '_v')).toBe(false)
  })

  it('tells protected fields apart and joins both', () => {
    expect(isProtectedField(versioned, 'secret')).toBe(true)
    expect(isProtectedField(versioned, '_v')).toBe(false)
    expect(isServerOwnedField(versioned, 'secret')).toBe(true)
    expect(isServerOwnedField(versioned, '_v')).toBe(true)
    expect(isServerOwnedField(versioned, 'qty')).toBe(false)
  })
})

describe('versionOf / deletedMarkOf', () => {
  it('returns the version as it was read, wrappers kept', () => {
    expect(versionOf({ _v: 3 }, normalizeDeclaration(VERSIONED))).toBe(3)
    expect(versionOf({ _v: { $numberInt: '0' } }, normalizeDeclaration(VERSIONED))).toEqual({ $numberInt: '0' })
    const updated = { $date: { $numberLong: '1796059603654' } }
    expect(versionOf({ metaData: { updated } }, normalizeDeclaration(STAMPED))).toBe(updated)
  })

  it('is undefined without versioning, without the field, or for null', () => {
    expect(versionOf({ _v: 3 }, normalizeDeclaration(SOFT))).toBeUndefined()
    expect(versionOf({ name: 'x' }, normalizeDeclaration(VERSIONED))).toBeUndefined()
    expect(versionOf({ _v: null }, normalizeDeclaration(VERSIONED))).toBeUndefined()
    expect(versionOf({ _v: 1 }, null)).toBeUndefined()
  })

  it('reads the deleted mark of a soft-deleted document', () => {
    const soft = normalizeDeclaration(SOFT)
    expect(deletedMarkOf({ deletedAt: { $date: '2026-11-30T17:24:25.436Z' } }, soft)).toEqual({ $date: '2026-11-30T17:24:25.436Z' })
    expect(deletedMarkOf({ name: 'x' }, soft)).toBeUndefined()
    expect(deletedMarkOf({ deletedAt: null }, soft)).toBeUndefined()
    expect(deletedMarkOf({ deletedAt: { $date: 'x' } }, normalizeDeclaration(VERSIONED))).toBeUndefined()
  })
})

describe('declared indexes and references (server 2.4)', () => {
  // recorded from server 2.5.0 (2026-11-30, brain/project/mongocamp-server-2-5-behavior.md)
  const ORDERS = normalizeDeclaration({
    name: 'e2e_orders',
    systemFields: ['deletedAt'],
    indexes: [
      { name: 'mongocamp_idx_status_1', key: { status: 1 }, unique: false },
      { name: 'mongocamp_idx_customerId_1_number_-1', key: { customerId: 1, number: -1 }, unique: false },
      { name: 'mongocamp_idx_number_1', key: { number: 1 }, unique: true },
      { name: 'mongocamp_idx_name_text_notes_text', key: { name: 'text', notes: 'text' }, unique: false },
      { name: 'broken', key: { a: 'sideways' } },
      { key: { a: 1 } },
    ],
    refs: [
      { field: 'customerId', collection: 'e2e_customers' },
      { field: 'tagIds', collection: 'shop:tags', many: true },
      { field: '', collection: 'x' },
    ],
  })

  it('reads the indexes in key order and drops garbled ones', () => {
    expect(ORDERS?.indexes).toEqual([
      { name: 'mongocamp_idx_status_1', keys: [{ field: 'status', direction: 1 }], unique: false, sparse: false, origin: 'declaration' },
      { name: 'mongocamp_idx_customerId_1_number_-1', keys: [{ field: 'customerId', direction: 1 }, { field: 'number', direction: -1 }], unique: false, sparse: false, origin: 'declaration' },
      { name: 'mongocamp_idx_number_1', keys: [{ field: 'number', direction: 1 }], unique: true, sparse: false, origin: 'declaration' },
      { name: 'mongocamp_idx_name_text_notes_text', keys: [{ field: 'name', direction: 'text' }, { field: 'notes', direction: 'text' }], unique: false, sparse: false, origin: 'declaration' },
    ])
    expect(declaredIndexNamed(ORDERS, 'mongocamp_idx_number_1')?.unique).toBe(true)
    expect(declaredIndexNamed(ORDERS, 'mongocamp_idx_gone_1')).toBeUndefined()
  })

  it('reads the references, a target in another database included', () => {
    expect(ORDERS?.refs).toEqual([
      { field: 'customerId', collection: 'e2e_customers', many: false },
      { field: 'tagIds', collection: 'shop:tags', database: 'shop', many: true },
    ])
    expect(refOf(ORDERS, 'tagIds')?.database).toBe('shop')
    expect(refOf(ORDERS, 'name')).toBeUndefined()
    expect(refOf(null, 'customerId')).toBeUndefined()
  })

  it('server 2.6: reads origin, sparse, partial filter and expiry of an index, and referencedBy', () => {
    // recorded from server 2.6.0 (2026-12-01, playground orders/customers)
    const orders = normalizeDeclaration({
      name: 'orders',
      indexes: [
        { name: 'mongocamp_idx_number_1', key: { number: 1 }, unique: true, sparse: false, origin: 'declaration', partialFilterExpression: { deletedAt: null }, partialFilterFrom: 'softDelete' },
        { name: 'mongocamp_idx_createdBy_1', key: { createdBy: 1 }, unique: false, sparse: false, origin: 'owner' },
        { name: 'mongocamp_idx_seen_1', key: { seen: 1 }, unique: false, sparse: true, origin: 'declaration', expireAfterSeconds: 3600, partialFilterExpression: 'garbled' },
      ],
      refs: [{ field: 'customerId', collection: 'customers', many: false }],
      referencedBy: [],
    })
    expect(orders?.indexes).toEqual([
      { name: 'mongocamp_idx_number_1', keys: [{ field: 'number', direction: 1 }], unique: true, sparse: false, origin: 'declaration', partialFilterExpression: { deletedAt: null }, partialFilterFrom: 'softDelete' },
      { name: 'mongocamp_idx_createdBy_1', keys: [{ field: 'createdBy', direction: 1 }], unique: false, sparse: false, origin: 'owner' },
      { name: 'mongocamp_idx_seen_1', keys: [{ field: 'seen', direction: 1 }], unique: false, sparse: true, origin: 'declaration', expireAfterSeconds: 3600 },
    ])
    const customers = normalizeDeclaration({
      name: 'customers',
      referencedBy: [{ collection: 'orders', database: 'nuxt-ui-mongocamp-playground', field: 'customerId', many: false }, { collection: 'tags', field: 'x', many: true }, { field: 'y' }],
    })
    expect(customers?.referencedBy).toEqual([
      { collection: 'orders', database: 'nuxt-ui-mongocamp-playground', field: 'customerId', many: false },
      { collection: 'tags', field: 'x', many: true },
    ])
  })

  it('tells the indexes the server manages by their name', () => {
    expect(isManagedIndexName('mongocamp_idx_status_1')).toBe(true)
    expect(isManagedIndexName('status_1')).toBe(false)
    expect(isManagedIndexName('_id_')).toBe(false)
  })
})

// server 2.7/2.8 (plan 37 phase 7): what an administrator's write may keep; the raw answer recorded in phase 1
describe('preserve flags', () => {
  const PRESERVED = {
    name: 'e2e_preserved', database: 'db', validation: 'warn', systemFields: ['createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'owner'], protectedFields: [],
    indexes: [], refs: [], referencedBy: [],
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt', createdBy: 'createdBy', updatedBy: 'updatedBy', preserveOnInsert: true, preserveOnUpdate: true },
    owner: { field: 'owner', read: 'all' },
  }

  it('keeps the flags that are true, and only those', () => {
    const declaration = normalizeDeclaration(PRESERVED)!
    expect(declaration.timestamps).toEqual({ createdAt: 'createdAt', updatedAt: 'updatedAt', createdBy: 'createdBy', updatedBy: 'updatedBy', preserveOnInsert: true, preserveOnUpdate: true })
    expect(declaration.owner).toEqual({ field: 'owner', read: 'all' })
    const odd = normalizeDeclaration({ ...PRESERVED, timestamps: { createdAt: 'c', updatedAt: 'u', preserveOnInsert: 'yes', preserveOnUpdate: false }, owner: { field: 'o', read: 'own', preserveOnInsert: true } })!
    expect(odd.timestamps).toEqual({ createdAt: 'c', updatedAt: 'u' })
    expect(odd.owner).toEqual({ field: 'o', read: 'own', preserveOnInsert: true })
  })

  it('preservedOnInsert: the timestamp fields (and the owner when the server says so) an administrator\'s insert keeps', () => {
    expect(preservedOnInsert(normalizeDeclaration(PRESERVED))).toEqual(['createdAt', 'updatedAt', 'createdBy', 'updatedBy'])
    expect(preservedOnInsert(normalizeDeclaration({ ...PRESERVED, owner: { field: 'owner', read: 'all', preserveOnInsert: true } }))).toEqual(['createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'owner'])
    expect(preservedOnInsert(normalizeDeclaration({ ...PRESERVED, timestamps: { createdAt: 'c', updatedAt: 'u' } }))).toEqual([])
    expect(preservedOnInsert(null)).toEqual([])
  })
})

// answers of server 2.11 as phase 1 recorded them (brain/project/mongocamp-server-2-11-behavior.md)
describe('server 2.10/2.11 declaration parts', () => {
  const base = { database: 'db', validation: 'warn', protectedFields: [], referencedBy: [] }

  it('search: weighted fields and language (garbled weights dropped, none left = off)', () => {
    const search = normalizeDeclaration({ ...base, name: 'e2e_search', systemFields: [], indexes: [{ name: 'mongocamp_idx_search', key: { title: 'text', body: 'text' }, unique: false, sparse: false, origin: 'search' }], refs: [], search: { fields: { title: 10, body: 1 }, language: 'english' } })
    expect(search?.search).toEqual({ fields: { title: 10, body: 1 }, language: 'english' })
    expect(search?.indexes[0]).toMatchObject({ origin: 'search', keys: [{ field: 'title', direction: 'text' }, { field: 'body', direction: 'text' }] })
    expect(normalizeDeclaration({ name: 'x', search: { fields: { a: 0, b: 'x' } } })?.search).toBeUndefined()
    expect(normalizeDeclaration({ name: 'x', search: { fields: { a: 2 } } })?.search).toEqual({ fields: { a: 2 }, language: 'english' })
  })

  it('views: name, hasParams, description only when given', () => {
    const views = normalizeDeclaration({ ...base, name: 'e2e_views', views: [{ name: 'byStatus', hasParams: true, description: 'Documents of one status' }, { name: 'totals', hasParams: false }, { hasParams: true }, 'x'] })
    expect(views?.views).toEqual([{ name: 'byStatus', hasParams: true, description: 'Documents of one status' }, { name: 'totals', hasParams: false }])
  })

  it('drafts: the readers rule; the draft fields come as system fields', () => {
    const drafts = normalizeDeclaration({ ...base, name: 'e2e_drafts', systemFields: ['_status', '_draft', '_draftReplace', 'publishedAt', 'publishedBy'], audit: { retentionDays: 365 }, drafts: { readers: { kind: 'all' } } })
    expect(drafts?.drafts).toEqual({ readers: { kind: 'all' } })
    expect(isSystemField(drafts, '_draft.qty')).toBe(true)
    expect(normalizeDeclaration({ name: 'x', drafts: {} })?.drafts).toEqual({ readers: { kind: 'all' } })
  })

  it('access: one rule per operation (`delete` on the wire, `_delete` accepted), unknown kinds are custom, missing ones all', () => {
    const access = normalizeDeclaration({ ...base, name: 'e2e_access', access: { read: { kind: 'all' }, create: { kind: 'roles', roles: ['e2e-access-writer'] }, update: { kind: 'custom' }, delete: { kind: 'none' }, adminBypass: true } })
    expect(access?.access).toEqual({
      rules: { read: { kind: 'all' }, create: { kind: 'roles', roles: ['e2e-access-writer'] }, update: { kind: 'custom' }, delete: { kind: 'none' } },
      adminBypass: true,
    })
    const odd = normalizeDeclaration({ name: 'x', access: { _delete: { kind: 'none' }, update: { kind: 'later' }, create: 'x', adminBypass: false } })
    expect(odd?.access).toEqual({ rules: { read: { kind: 'all' }, create: { kind: 'custom' }, update: { kind: 'custom' }, delete: { kind: 'none' } }, adminBypass: false })
    expect(normalizeDeclaration({ name: 'x', access: 'all' })?.access).toBeUndefined()
  })

  it('tenant: field and adminBypass (true unless false)', () => {
    expect(normalizeDeclaration({ ...base, name: 'e2e_tenant', systemFields: ['tenantId'], tenant: { field: 'tenantId', adminBypass: true } })?.tenant).toEqual({ field: 'tenantId', adminBypass: true })
    expect(normalizeDeclaration({ name: 'x', tenant: { field: 't' } })?.tenant).toEqual({ field: 't', adminBypass: true })
    expect(normalizeDeclaration({ name: 'x', tenant: { adminBypass: false } })?.tenant).toBeUndefined()
  })

  it('a file reference goes to fileRefs, never to refs', () => {
    const profiles = normalizeDeclaration({ ...base, name: 'e2e_profiles', refs: [
      { field: 'avatarId', collection: 'e2e_avatars.files', bucket: 'e2e_avatars', many: false },
      { field: 'customerId', collection: 'e2e_customers', many: false },
      { field: 'photos', bucket: 'other:pics', many: true },
    ] })
    expect(profiles?.refs).toEqual([{ field: 'customerId', collection: 'e2e_customers', many: false }])
    expect(profiles?.fileRefs).toEqual([
      { field: 'avatarId', bucket: 'e2e_avatars', collection: 'e2e_avatars.files', many: false },
      { field: 'photos', bucket: 'other:pics', collection: 'other:pics.files', database: 'other', many: true },
    ])
    expect(refOf(profiles, 'avatarId')).toBeUndefined()
    expect(fileRefOf(profiles, 'avatarId')?.bucket).toBe('e2e_avatars')
    expect(fileRefOf(profiles, 'customerId')).toBeUndefined()
  })

  it('behavioursOf flags the new parts', () => {
    const all = normalizeDeclaration({ name: 'x', search: { fields: { a: 1 } }, tenant: { field: 't' }, drafts: {}, access: {} })
    expect(behavioursOf(all)).toMatchObject({ search: true, tenant: true, drafts: true, access: true })
  })
})

describe('embedding (server 3.0)', () => {
  it('reads the answer of the server; incomplete is no embedding', () => {
    const declared = normalizeDeclaration({ name: 'e2e_embedded', systemFields: ['embedding', 'embeddingHash'], embedding: { from: ['name', 'body'], field: 'embedding', dimensions: 3, readable: false } })
    expect(declared!.embedding).toEqual({ from: ['name', 'body'], field: 'embedding', dimensions: 3, readable: false })
    expect(behavioursOf(declared).embedding).toBe(true)
    expect(isSystemField(declared, 'embedding')).toBe(true)
    expect(normalizeDeclaration({ name: 'x', embedding: { from: 'title', field: 'vec' } })!.embedding).toEqual({ from: ['title'], field: 'vec', dimensions: 0, readable: false })
    expect(normalizeDeclaration({ name: 'x', embedding: { field: 'vec' } })!.embedding).toBeUndefined()
    expect(normalizeDeclaration({ name: 'x', embedding: true })!.embedding).toBeUndefined()
  })
})

describe('drafts (server 2.11)', () => {
  const drafts = normalizeDeclaration({ name: 'articles', drafts: { readers: { kind: 'all' } } })

  it('draftStateOf: draft, published, changed (a pending _draft), nothing without drafts or status', () => {
    expect(draftStateOf({ _status: 'draft' }, drafts)).toBe('draft')
    expect(draftStateOf({ _status: 'published' }, drafts)).toBe('published')
    expect(draftStateOf({ _status: 'published', _draft: { qty: 3 }, _draftReplace: true }, drafts)).toBe('changed')
    expect(draftStateOf({ _status: 'published', _draft: null }, drafts)).toBe('published')
    expect(draftStateOf({ name: 'x' }, drafts)).toBeUndefined()
    expect(draftStateOf({ _status: 'draft' }, normalizeDeclaration({ name: 'plain' }))).toBeUndefined()
  })

  it('withoutDraftInternals drops _draft and _draftReplace, keeps the rest (same object when there is nothing to drop)', () => {
    expect(withoutDraftInternals({ name: 'd1', _status: 'published', _draft: { qty: 3 }, _draftReplace: true })).toEqual({ name: 'd1', _status: 'published' })
    const plain = { name: 'd1' }
    expect(withoutDraftInternals(plain)).toBe(plain)
  })
})
