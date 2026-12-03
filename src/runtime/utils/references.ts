// References of a declared collection read with `expand` (server 2.4): the field holds the referenced document instead of
// its id, `null` when it is missing or the reader may not see it, and in an array the missing ones are left out
// (brain/project/mongocamp-server-2-5-behavior.md). Pure: no Nuxt/Vue imports.
import { idOf } from './relaxedValues'
import { isObjectIdHex } from './objectId'
import type { Declaration, DeclaredRef, ReferencingField } from './declaration'
import { useMongocampQuery } from '../composables/useMongocampQuery'
import { isFilterTooLong } from './requestLimits'

export type RefState = 'expanded' | 'id' | 'unreadable' | 'other'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The fields that name a referenced document, in this order (also what the picker searches and projects). */
export const LABEL_FIELDS = ['name', 'title', 'label', 'email'] as const

/** What a reference value is: a document in place, still an id, `null` (missing or not readable), or anything else. */
export function refState(value: unknown): RefState {
  if (value === null) return 'unreadable'
  if (isRecord(value)) {
    const keys = Object.keys(value)
    if (keys.length === 1 && keys[0] === '$oid') return 'id'
    if ('_id' in value) return 'expanded'
  }
  return 'other'
}

/** A short name for a referenced document: its `name`, `title`, `label` or `email`, else its id. */
export function refLabel(document: Record<string, unknown>): string {
  for (const field of LABEL_FIELDS) {
    const value = document[field]
    if (typeof value === 'string' && value.trim() !== '') return value
  }
  return idOf(document._id) ?? '?'
}

// ---- file references (server 2.11): `expand` puts the file information in place, `_id` as hex text ----

/** An expanded file reference: `{ _id: hex, filename, length, chunkSize, uploadDate: { $string }, metadata, link? }`. */
export function isExpandedFile(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && typeof value._id === 'string' && typeof value.filename === 'string'
}

/** The information of an expanded file reference in the shape of the file API (`id`, …), or `undefined`. */
export function fileInfoOf(value: unknown): { id: string, filename: string, length: number, chunkSize: number, uploadDate: Date, metadata: Record<string, unknown> } | undefined {
  if (!isExpandedFile(value)) return undefined
  // server 2.11 sends the upload date as a `{ $string }` wrapper
  const date = isRecord(value.uploadDate) ? value.uploadDate.$string : value.uploadDate
  return {
    id: value._id as string,
    filename: value.filename as string,
    length: typeof value.length === 'number' ? value.length : 0,
    chunkSize: typeof value.chunkSize === 'number' ? value.chunkSize : 0,
    uploadDate: new Date(typeof date === 'string' ? date : 0),
    metadata: isRecord(value.metadata) ? value.metadata : {},
  }
}

function collapse(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(collapse)
  // a file's id comes as hex text: written back as the ObjectId it is stored as
  if (isExpandedFile(value)) return isObjectIdHex(value._id) ? { $oid: value._id } : value._id
  return refState(value) === 'expanded' ? (value as Record<string, unknown>)._id : value
}

/**
 * A copy of a row with every expanded reference of `fields` written back as its id (`{ $oid }` as read) — for anything
 * that hands a page row to an export or a write. A `null` (a reference that could not be read) stays `null`: its id is
 * not in the answer. Top-level fields only, like the table's columns.
 */
export function collapseRefs<T extends Record<string, unknown>>(row: T, fields: readonly string[]): T {
  if (fields.length === 0) return row
  const copy: Record<string, unknown> = { ...row }
  for (const field of fields) {
    if (Object.hasOwn(copy, field)) copy[field] = collapse(copy[field])
  }
  return copy as T
}

// ---- picker and lookups (plan 32, server 2.6) ----

/** The most choices one picker search shows — the picker narrows by typing, not by scrolling. */
export const PICKER_ROWS = 20

/** One choice of the reference picker: the id as hex (the form's value), the document's name, the id as a hint. */
export interface ReferenceOption {
  value: string
  label: string
  description?: string
}

/**
 * The Lucene filter the picker searches a target with: the typed text in any label field (`name`, `title`, `label`, `email`;
 * send it with `filterCaseInsensitive`), or — when the text is hex — the start of the id (server 2.2 matches ObjectIds by
 * their hex text). An empty text is no filter: the first documents of the target.
 */
export function pickerQuery(term: string): string {
  const text = term.trim()
  if (text === '') return ''
  const { like } = useMongocampQuery()
  const byLabel = LABEL_FIELDS.map(field => like(field, text))
  if (/^[\da-f]{1,24}$/i.test(text)) byLabel.push(`_id:${text.toLowerCase()}*`)
  return `(${byLabel.join(' OR ')})`
}

/**
 * The Lucene filter for documents whose reference `field` holds one of `ids` (24-hex): `field:<hex>` or
 * `field:(<hex> OR <hex>)`. Server 2.6 matches the ObjectId for a **declared** ref (an array ref: one element equals).
 * Throws on an id that is not 24 hex characters — an empty filter would match everything.
 */
export function refFilter(field: string, ids: readonly string[]): string {
  if (ids.length === 0) throw new TypeError('refFilter needs at least one id')
  for (const id of ids) {
    if (!isObjectIdHex(id)) throw new TypeError(`refFilter needs 24-hex ids, got "${id}"`)
  }
  const unique = [...new Set(ids.map(id => id.toLowerCase()))]
  return unique.length === 1 ? `${field}:${unique[0]}` : `${field}:(${unique.join(' OR ')})`
}

/** The Lucene filter that labels several ids of a target in one search: `_id:(<hex> OR …)`. */
export function idsFilter(ids: readonly string[]): string {
  return refFilter('_id', ids)
}

/** A picker option from a target document (read relaxed): `null` for a row without an id. */
export function pickerOption(document: Record<string, unknown>): ReferenceOption | null {
  const id = idOf(document._id)
  if (!id) return null
  const label = refLabel(document)
  return label === id ? { value: id, label } : { value: id, label, description: id }
}

/**
 * The references worth offering to expand: the target is in this database and the user may read it — the server answers
 * `null` for any other, so the cell could only say "not readable". `canRead` is the (fail-open) permission check.
 */
export function readableRefs(refs: readonly DeclaredRef[] | undefined, canRead: (collection: string) => boolean, database?: string): DeclaredRef[] {
  return (refs ?? []).filter(ref => (!ref.database || ref.database === database) && canRead(ref.collection))
}

/** The declared references of other collections that point to this one (server 2.6 `referencedBy`). */
export function referencesTo(declaration: Declaration | null | undefined): ReferencingField[] {
  return declaration?.referencedBy ?? []
}

/**
 * The data page of a collection, opened with a Lucene filter (`<collectionsPath>/<name>/data?filter=…`, the module's page
 * convention). `undefined` when the filter would make the app URL too long for proxies (over 6 000 encoded characters).
 */
export function collectionDataLink(collectionsPath: string, collection: string, filter?: string): string | undefined {
  const base = `${collectionsPath}/${encodeURIComponent(collection)}/data`
  if (!filter) return base
  if (isFilterTooLong(filter)) return undefined
  return `${base}?filter=${encodeURIComponent(filter)}`
}
