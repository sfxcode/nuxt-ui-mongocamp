// The declaration of a collection (server 2.3, `GET …/declaration`): which behaviours it has and the fields they write.
// Pure: no Nuxt/Vue imports. The server answers the behaviours already resolved (defaults filled in, `versioned.field` set
// for both modes) — see brain/project/mongocamp-server-2-3-behaviours.md. Everything is read defensively: an unexpected
// shape degrades to "behaviour off", never to an exception.
import { getPath, splitPath } from './documentPaths'

export type ValidationMode = 'off' | 'warn' | 'error'

export interface TimestampsSpec {
  createdAt: string
  updatedAt: string
  createdBy?: string
  updatedBy?: string
  /** Server 2.7: an administrator's insert (also one acting for a user) keeps the values it sends for these fields. */
  preserveOnInsert?: true
  /** Server 2.8: an administrator's update keeps the `updatedAt`/`updatedBy` it sends with `X-MONGOCAMP-KEEP-TIMESTAMPS`. */
  preserveOnUpdate?: true
}

export interface OwnerSpec {
  field: string
  /** `own`, `all`, or `custom` for a read rule written as a function (it cannot be sent). */
  read: 'own' | 'all' | 'custom'
  /** Server 2.7: an administrator's insert keeps the owner it sends. (2.8 honours it but does not answer it yet.) */
  preserveOnInsert?: true
}

export interface SoftDeleteSpec {
  field: string
  purgeAfterDays?: number
}

export interface VersionedSpec {
  mode: 'counter' | 'timestamp'
  /** The field that holds the version — the counter, or the update time in mode `timestamp`. A (dot) path. */
  field: string
  /** A replace or partial update without the version is refused (428). */
  required: boolean
}

export interface AuditSpec {
  retentionDays: number
}

/** Server 2.4: the most references one read may expand. */
export const MAX_EXPAND = 5
/** Server 2.4: the name prefix of the indexes a declaration owns; the server creates, changes and drops only these. */
export const MANAGED_INDEX_PREFIX = 'mongocamp_idx_'

export interface DeclaredIndex {
  name: string
  /** The keys in index order; direction `1`, `-1` or `text`. */
  keys: Array<{ field: string, direction: 1 | -1 | 'text' }>
  unique: boolean
  /** Server 2.6: the index leaves out documents without the field. */
  sparse: boolean
  /**
   * Server 2.6: who asked for it — `'declaration'` (the `indexes` of the declaration) or a behaviour that needs it (`'owner'`
   * for the owner field, …). Older answers: `'declaration'`.
   */
  origin: string
  /** Server 2.6: the partial filter (`{ deletedAt: null }` for a unique index of a soft-delete collection) … */
  partialFilterExpression?: Record<string, unknown>
  /** … and the behaviour that added it (`'softDelete'`). */
  partialFilterFrom?: string
  /** Server 2.6: an expiring index removes documents this many seconds after the date in its field. */
  expireAfterSeconds?: number
}

export interface DeclaredRef {
  /** The (dot) path of the field that holds the id (or an array of ids). */
  field: string
  /** The target as the routes name it: `customers`, or `otherdb:customers` for another database. */
  collection: string
  /** The target's database when it is not the server's default one. */
  database?: string
  /** Server 2.6: the field holds an array of ids (`false` when the declaration does not say so). */
  many: boolean
}

/** Server 2.6: a declared collection whose reference points at this one (`referencedBy` of the declaration). */
export interface ReferencingField {
  /** The referencing collection as the routes name it. */
  collection: string
  /** Its database when the answer names one. */
  database?: string
  /** The field there that holds this collection's ids. */
  field: string
  many: boolean
}

export interface Declaration {
  name: string
  database: string
  validation: ValidationMode
  /** Fields the behaviours write; the server ignores what a client sends for them. (Dot) paths. */
  systemFields: string[]
  /** Fields only server code writes; the server drops them from client writes. (Dot) paths. */
  protectedFields: string[]
  timestamps?: TimestampsSpec
  owner?: OwnerSpec
  softDelete?: SoftDeleteSpec
  versioned?: VersionedSpec
  audit?: AuditSpec
  /** Server 2.4: the indexes the server keeps in sync with the declaration (its own `mongocamp_idx_*` ones). */
  indexes: DeclaredIndex[]
  /** Server 2.4: references to other collections, for `expand` on reads. */
  refs: DeclaredRef[]
  /** Server 2.6: the references of other declared collections that point here. */
  referencedBy: ReferencingField[]
}

export interface BehaviourFlags {
  timestamps: boolean
  owner: boolean
  softDelete: boolean
  versioned: boolean
  audit: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const text = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined)

function texts(value: unknown): string[] {
  return Array.isArray(value) ? value.flatMap(item => (typeof item === 'string' && item !== '' ? [item] : [])) : []
}

function positive(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

function timestampsOf(value: unknown): TimestampsSpec | undefined {
  if (!isRecord(value)) return undefined
  const createdAt = text(value.createdAt)
  const updatedAt = text(value.updatedAt)
  if (!createdAt || !updatedAt) return undefined
  return {
    createdAt,
    updatedAt,
    ...(text(value.createdBy) ? { createdBy: text(value.createdBy) } : {}),
    ...(text(value.updatedBy) ? { updatedBy: text(value.updatedBy) } : {}),
    ...(value.preserveOnInsert === true ? { preserveOnInsert: true as const } : {}),
    ...(value.preserveOnUpdate === true ? { preserveOnUpdate: true as const } : {}),
  }
}

function ownerOf(value: unknown): OwnerSpec | undefined {
  if (!isRecord(value)) return undefined
  const field = text(value.field)
  if (!field) return undefined
  const read = value.read === 'own' || value.read === 'all' ? value.read : 'custom'
  return { field, read, ...(value.preserveOnInsert === true ? { preserveOnInsert: true as const } : {}) }
}

function softDeleteOf(value: unknown): SoftDeleteSpec | undefined {
  if (!isRecord(value)) return undefined
  const field = text(value.field)
  if (!field) return undefined
  const purgeAfterDays = positive(value.purgeAfterDays)
  return purgeAfterDays === undefined ? { field } : { field, purgeAfterDays }
}

function versionedOf(value: unknown): VersionedSpec | undefined {
  if (!isRecord(value)) return undefined
  const field = text(value.field)
  if (!field) return undefined
  return { mode: value.mode === 'timestamp' ? 'timestamp' : 'counter', field, required: value.required === true }
}

function indexesOf(value: unknown): DeclaredIndex[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => {
    if (!isRecord(entry) || !text(entry.name) || !isRecord(entry.key)) return []
    const keys = Object.entries(entry.key).flatMap((pair): DeclaredIndex['keys'] => {
      const [field, direction] = pair
      if (direction === 1 || direction === -1 || direction === 'text') return [{ field, direction }]
      if (direction === '1' || direction === '-1') return [{ field, direction: direction === '1' ? 1 : -1 }]
      return []
    })
    if (keys.length === 0) return []
    const index: DeclaredIndex = { name: entry.name as string, keys, unique: entry.unique === true, sparse: entry.sparse === true, origin: text(entry.origin) ?? 'declaration' }
    if (isRecord(entry.partialFilterExpression)) index.partialFilterExpression = entry.partialFilterExpression
    if (text(entry.partialFilterFrom)) index.partialFilterFrom = text(entry.partialFilterFrom)
    const expire = entry.expireAfterSeconds
    if (typeof expire === 'number' && Number.isFinite(expire) && expire >= 0) index.expireAfterSeconds = expire
    return [index]
  })
}

function refsOf(value: unknown): DeclaredRef[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => {
    if (!isRecord(entry)) return []
    const field = text(entry.field)
    const collection = text(entry.collection)
    if (!field || !collection) return []
    const separator = collection.indexOf(':')
    const many = entry.many === true
    return [separator > 0 ? { field, collection, database: collection.slice(0, separator), many } : { field, collection, many }]
  })
}

function referencedByOf(value: unknown): ReferencingField[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => {
    if (!isRecord(entry)) return []
    const collection = text(entry.collection)
    const field = text(entry.field)
    if (!collection || !field) return []
    const database = text(entry.database)
    return [{ collection, ...(database ? { database } : {}), field, many: entry.many === true }]
  })
}

function auditOf(value: unknown): AuditSpec | undefined {
  if (!isRecord(value)) return undefined
  return { retentionDays: positive(value.retentionDays) ?? 365 }
}

/** The declaration out of the server's answer, or `null` when it is not one (no name). */
export function normalizeDeclaration(raw: unknown): Declaration | null {
  if (!isRecord(raw)) return null
  const name = text(raw.name)
  if (!name) return null
  const validation: ValidationMode = raw.validation === 'off' || raw.validation === 'error' ? raw.validation : 'warn'
  const declaration: Declaration = {
    name,
    database: text(raw.database) ?? '',
    validation,
    systemFields: texts(raw.systemFields),
    protectedFields: texts(raw.protectedFields),
    indexes: indexesOf(raw.indexes),
    refs: refsOf(raw.refs),
    referencedBy: referencedByOf(raw.referencedBy),
  }
  const timestamps = timestampsOf(raw.timestamps)
  const owner = ownerOf(raw.owner)
  const softDelete = softDeleteOf(raw.softDelete)
  const versioned = versionedOf(raw.versioned)
  const audit = auditOf(raw.audit)
  if (timestamps) declaration.timestamps = timestamps
  if (owner) declaration.owner = owner
  if (softDelete) declaration.softDelete = softDelete
  if (versioned) declaration.versioned = versioned
  if (audit) declaration.audit = audit
  return declaration
}

/**
 * The fields an administrator's insert keeps when it sends them (server 2.7 `preserveOnInsert`): the timestamp fields, and
 * the owner field when the declaration says so. Every other caller's values for them are replaced by the server. `[]` for
 * none or no declaration.
 */
export function preservedOnInsert(declaration: Declaration | null | undefined): string[] {
  const timestamps = declaration?.timestamps
  const owner = declaration?.owner
  return [
    ...(timestamps?.preserveOnInsert ? [timestamps.createdAt, timestamps.updatedAt, timestamps.createdBy, timestamps.updatedBy].filter((path): path is string => Boolean(path)) : []),
    ...(owner?.preserveOnInsert ? [owner.field] : []),
  ]
}

/** Which behaviours are on; all `false` for no declaration. */
export function behavioursOf(declaration: Declaration | null | undefined): BehaviourFlags {
  return {
    timestamps: Boolean(declaration?.timestamps),
    owner: Boolean(declaration?.owner),
    softDelete: Boolean(declaration?.softDelete),
    versioned: Boolean(declaration?.versioned),
    audit: Boolean(declaration?.audit),
  }
}

// a server field path ('metaData.created') in the escaped form of utils/documentPaths ('a\.b' is one key)
function covers(field: string, path: string): boolean {
  const fieldParts = field.split('.')
  const pathParts = splitPath(path)
  return fieldParts.length <= pathParts.length && fieldParts.every((part, i) => part === pathParts[i])
}

/** `true` when `path` (a document path, `utils/documentPaths` form) is a system field or lies inside one. */
export function isSystemField(declaration: Declaration | null | undefined, path: string): boolean {
  return (declaration?.systemFields ?? []).some(field => covers(field, path))
}

/** `true` when `path` is a protected field or lies inside one. */
export function isProtectedField(declaration: Declaration | null | undefined, path: string): boolean {
  return (declaration?.protectedFields ?? []).some(field => covers(field, path))
}

/** `true` when the server owns `path`: a client write of it is ignored (system field) or dropped (protected field). */
export function isServerOwnedField(declaration: Declaration | null | undefined, path: string): boolean {
  return isSystemField(declaration, path) || isProtectedField(declaration, path)
}

/**
 * The version of a document as it was read (a number, or an Extended JSON wrapper such as `{ $numberInt }` or `{ $date }`,
 * kept as it is so the server compares the exact value), or `undefined` when the collection is not versioned or the
 * document has none.
 */
export function versionOf(document: unknown, declaration: Declaration | null | undefined): unknown {
  const field = declaration?.versioned?.field
  if (!field) return undefined
  // server field paths are plain dot paths (no escaped dots), which `getPath` reads as nested keys
  const value = getPath(document, field)
  return value === null ? undefined : value
}

/** The deleted mark of a soft-deleted document (its `{ $date }`), or `undefined` when it is not deleted. */
export function deletedMarkOf(document: unknown, declaration: Declaration | null | undefined): unknown {
  const field = declaration?.softDelete?.field
  if (!field) return undefined
  const value = getPath(document, field)
  return value === null ? undefined : value
}

/** `true` for an index name the server manages for a declaration (it is re-created at the next start when dropped). */
export function isManagedIndexName(name: string): boolean {
  return name.startsWith(MANAGED_INDEX_PREFIX)
}

/** The declared index of that name, or `undefined` (a hand-made index, or one no longer declared). */
export function declaredIndexNamed(declaration: Declaration | null | undefined, name: string): DeclaredIndex | undefined {
  return declaration?.indexes.find(index => index.name === name)
}

/** The reference declared for a field, or `undefined`. */
export function refOf(declaration: Declaration | null | undefined, field: string): DeclaredRef | undefined {
  return declaration?.refs.find(ref => ref.field === field)
}
