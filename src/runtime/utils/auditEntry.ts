// Audit records of a declared collection with `audit` (server 2.3, `…/history`), shaped for display. Pure: no Nuxt/Vue
// imports. Entries arrive as relaxed Extended JSON, read from the response text so longs stay exact
// (brain/project/mongocamp-server-2-3-behaviours.md): `{ _id, collection, database, operation, user, at: { $date },
// expiresAt, documentId: { $oid }, before?, after?, summary? }`, newest first.
import { idOf } from './relaxedValues'
import { compareDocuments } from './documentCompare'

// server 2.11 adds the drafts operations: `publish`, `unpublish`, `discardDraft`
export const AUDIT_OPERATIONS = ['insert', 'replace', 'update', 'delete', 'softDelete', 'restore', 'publish', 'unpublish', 'discardDraft'] as const
export type AuditOperation = typeof AUDIT_OPERATIONS[number]

export interface HistoryRow {
  /** The record's own id (a stable key for lists). */
  id: string
  /** `other` for an operation this module does not know yet. */
  operation: AuditOperation | 'other'
  user: string
  /** Server 3.1.1: the administrator who wrote for `user` (`X-AUTH-ACT-AS`); absent for a write the user made themselves. */
  actedBy?: string
  /** When the write happened; `null` when the record has no readable time. */
  at: Date | null
  /** The changed document's id as text; absent for a summary of a many-write. */
  documentId?: string
  before?: Record<string, unknown>
  after?: Record<string, unknown>
  /** A many-write beyond the per-document records: what the server wrote about it. */
  summary?: Record<string, unknown>
  /** Server 2.11: a `restore` that put the document back to the state of this record (its id). */
  restoredFrom?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The time of a `{ $date: iso }` / `{ $date: { $numberLong } }` / ISO text, or `null`. */
export function auditTime(value: unknown): Date | null {
  let raw: unknown = value
  if (isRecord(raw) && '$date' in raw) raw = raw.$date
  if (isRecord(raw) && typeof raw.$numberLong === 'string') raw = Number(raw.$numberLong)
  if (typeof raw !== 'string' && typeof raw !== 'number') return null
  const date = new Date(raw)
  return Number.isNaN(date.getTime()) ? null : date
}

/** One record for display, or `null` for something that is no record at all. */
export function toHistoryRow(entry: unknown, index = 0): HistoryRow | null {
  if (!isRecord(entry)) return null
  const operation = (AUDIT_OPERATIONS as readonly unknown[]).includes(entry.operation) ? entry.operation as AuditOperation : 'other'
  const documentId = idOf(entry.documentId)
  return {
    // server 3.1.2 names the record's id `id` (the `auditId` of `restoreVersion`); older servers sent `_id`
    id: idOf(entry.id) ?? idOf(entry._id) ?? `entry-${index}`,
    operation,
    user: typeof entry.user === 'string' ? entry.user : '',
    ...(typeof entry.actedBy === 'string' && entry.actedBy !== '' ? { actedBy: entry.actedBy } : {}),
    at: auditTime(entry.at),
    ...(documentId !== undefined ? { documentId } : {}),
    ...(isRecord(entry.before) ? { before: entry.before } : {}),
    ...(isRecord(entry.after) ? { after: entry.after } : {}),
    ...(isRecord(entry.summary) ? { summary: entry.summary } : {}),
    ...(idOf(entry.restoredFrom) !== undefined ? { restoredFrom: idOf(entry.restoredFrom) } : {}),
  }
}

/** The records of a response body (an array); anything else is no record. */
export function toHistoryRows(body: unknown): HistoryRow[] {
  if (!Array.isArray(body)) return []
  return body.flatMap((entry, i) => {
    const row = toHistoryRow(entry, i)
    return row ? [row] : []
  })
}

/** The paths a record changed (before vs after, `_id` left out); empty when it has only one side. */
export function changedPaths(row: Pick<HistoryRow, 'before' | 'after'>): string[] {
  if (!row.before || !row.after) return []
  return compareDocuments(row.before, row.after).rows
    .filter(r => r.status !== 'same' && r.path !== '_id' && !r.path.startsWith('_id.'))
    .map(r => r.path)
}
