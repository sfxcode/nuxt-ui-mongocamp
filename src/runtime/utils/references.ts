// References of a declared collection read with `expand` (server 2.4): the field holds the referenced document instead of
// its id, `null` when it is missing or the reader may not see it, and in an array the missing ones are left out
// (brain/project/mongocamp-server-2-5-behavior.md). Pure: no Nuxt/Vue imports.
import { idOf } from './relaxedValues'

export type RefState = 'expanded' | 'id' | 'unreadable' | 'other'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const LABEL_FIELDS = ['name', 'title', 'label', 'email'] as const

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

function collapse(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(collapse)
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
