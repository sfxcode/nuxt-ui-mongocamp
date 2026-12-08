import { describe, expect, it } from 'vitest'
import { auditTime, changedPaths, toHistoryRow, toHistoryRows } from '../src/runtime/utils/auditEntry'

// recorded from server 2.5.0 (2026-11-30, brain/project/mongocamp-server-2-3-behaviours.md)
const UPDATE = {
  _id: { $oid: '6b0db149612b4dbe005661d2' },
  collection: 'e2e_soft',
  database: 'db',
  operation: 'update',
  user: 'e2e-admin',
  at: { $date: '2026-11-30T17:24:25.434Z' },
  expiresAt: { $date: '2027-11-30T17:24:25.434Z' },
  documentId: { $oid: '6b0db149612b4dbe005661d0' },
  before: { _id: { $oid: '6b0db149612b4dbe005661d0' }, name: 'soft', qty: 1 },
  after: { _id: { $oid: '6b0db149612b4dbe005661d0' }, name: 'soft', qty: 2 },
}
const INSERT = { ...UPDATE, _id: { $oid: '6b0db149612b4dbe005661d1' }, operation: 'insert', before: undefined, after: { name: 'soft', qty: 1, _id: { $oid: '6b0db149612b4dbe005661d0' } } }

describe('toHistoryRow', () => {
  it('reads a record of every operation', () => {
    expect(toHistoryRow(UPDATE)).toEqual({
      id: '6b0db149612b4dbe005661d2',
      operation: 'update',
      user: 'e2e-admin',
      at: new Date('2026-11-30T17:24:25.434Z'),
      documentId: '6b0db149612b4dbe005661d0',
      before: UPDATE.before,
      after: UPDATE.after,
    })
    for (const operation of ['insert', 'replace', 'delete', 'softDelete', 'restore']) {
      expect(toHistoryRow({ ...UPDATE, operation })?.operation).toBe(operation)
    }
    expect(toHistoryRow(INSERT)).not.toHaveProperty('before')
  })

  it('keeps a summary record of a many-write, without document', () => {
    const row = toHistoryRow({ _id: { $oid: 'c'.repeat(24) }, operation: 'update', user: 'u', at: { $date: '2026-01-01T00:00:00Z' }, documentId: null, summary: { matched: 20000, recorded: 10000 } })
    expect(row).toMatchObject({ operation: 'update', summary: { matched: 20000, recorded: 10000 } })
    expect(row).not.toHaveProperty('documentId')
  })

  it('degrades unknown or broken parts instead of failing', () => {
    expect(toHistoryRow({ operation: 'purge', at: 'yesterday', user: 3 }, 4)).toEqual({ id: 'entry-4', operation: 'other', user: '', at: null })
  })

  it('reads the record id from `id` (server 3.1.2), falling back to `_id`, and keeps `actedBy` (3.1.1)', () => {
    const at = { $date: '2026-12-03T20:48:53.272Z' }
    const row = toHistoryRow({ id: 'a'.repeat(24), _id: { $oid: 'b'.repeat(24) }, operation: 'update', user: 'ann', actedBy: 'root', at })
    expect(row?.id).toBe('a'.repeat(24))
    expect(row?.actedBy).toBe('root')
    expect(toHistoryRow({ _id: { $oid: 'b'.repeat(24) }, operation: 'update', user: 'ann', at })?.id).toBe('b'.repeat(24))
    // no actor, or an empty one: the field is left out
    expect(toHistoryRow({ id: 'a'.repeat(24), operation: 'insert', user: 'ann', at })).not.toHaveProperty('actedBy')
    expect(toHistoryRow({ id: 'a'.repeat(24), operation: 'insert', user: 'ann', actedBy: '', at })).not.toHaveProperty('actedBy')
    expect(toHistoryRow(null)).toBeNull()
    expect(toHistoryRows({ rows: [] })).toEqual([])
    expect(toHistoryRows([UPDATE, 'x', INSERT]).map(row => row.operation)).toEqual(['update', 'insert'])
  })

  it('keeps a long in before/after exact', () => {
    const row = toHistoryRow({ ...UPDATE, after: { big: { $numberLong: '9007199254740993' } } })
    expect(row?.after).toEqual({ big: { $numberLong: '9007199254740993' } })
  })
})

describe('auditTime', () => {
  it('reads relaxed and canonical dates and ISO text', () => {
    expect(auditTime({ $date: '2026-11-30T17:24:25.434Z' })?.toISOString()).toBe('2026-11-30T17:24:25.434Z')
    expect(auditTime({ $date: { $numberLong: '1796059465354' } })?.getTime()).toBe(1796059465354)
    expect(auditTime('2026-01-01T00:00:00Z')?.toISOString()).toBe('2026-01-01T00:00:00.000Z')
    expect(auditTime({ $date: 'garbage' })).toBeNull()
    expect(auditTime(undefined)).toBeNull()
  })
})

describe('changedPaths', () => {
  it('lists what changed between before and after, never _id', () => {
    expect(changedPaths({ before: { _id: 1, a: 1, b: { c: 1 } }, after: { _id: 2, a: 2, b: { c: 1 }, d: true } }).sort()).toEqual(['a', 'd'])
    expect(changedPaths({ after: { a: 1 } })).toEqual([])
  })
})

describe('drafts operations (server 2.11)', () => {
  it('knows publish, unpublish and discardDraft', () => {
    for (const operation of ['publish', 'unpublish', 'discardDraft']) {
      expect(toHistoryRow({ _id: { $oid: '1'.repeat(24) }, operation, user: 'ann', at: { $date: '2026-12-03T20:48:53.272Z' }, documentId: { $oid: 'd'.repeat(24) } })?.operation).toBe(operation)
    }
  })
})

describe('restoredFrom (server 2.11)', () => {
  it('reads the record a restore came from', () => {
    expect(toHistoryRow({ _id: { $oid: '1'.repeat(24) }, operation: 'restore', at: { $date: '2026-12-03T20:49:35.799Z' }, restoredFrom: { $oid: '2'.repeat(24) }, documentId: { $oid: 'd'.repeat(24) } })?.restoredFrom).toBe('2'.repeat(24))
    expect(toHistoryRow({ _id: { $oid: '1'.repeat(24) }, operation: 'restore', at: { $date: '2026-12-03T20:49:35.799Z' } })).not.toHaveProperty('restoredFrom')
  })
})
