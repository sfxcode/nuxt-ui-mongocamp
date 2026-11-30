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
}

export interface OwnerSpec {
  field: string
  /** `own`, `all`, or `custom` for a read rule written as a function (it cannot be sent). */
  read: 'own' | 'all' | 'custom'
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
  }
}

function ownerOf(value: unknown): OwnerSpec | undefined {
  if (!isRecord(value)) return undefined
  const field = text(value.field)
  if (!field) return undefined
  const read = value.read === 'own' || value.read === 'all' ? value.read : 'custom'
  return { field, read }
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
