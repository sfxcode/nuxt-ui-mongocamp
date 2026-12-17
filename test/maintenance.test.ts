import { describe, expect, it } from 'vitest'
import { backupRows, migrationRows, runnableCount } from '../src/runtime/utils/maintenance'

// answers as server 2.11 sent them (plan 38 phase 1)
describe('backups', () => {
  it('counts collections and documents, newest first, garbled entries dropped', () => {
    const rows = backupRows([
      { id: 'old', createdAt: '2026-12-01T10:00:00.000Z', database: 'db', collections: [{ name: 'a', count: 2, indexes: [] }] },
      { id: '2026-12-03T20-48-53-892Z-60df59', createdAt: new Date('2026-12-03T20:48:53.892Z'), database: 'nuxt-ui-mongocamp-test', coreVersion: '2.11.0', collections: [{ name: 'e2e_access', count: 2, indexes: [] }, { name: 'e2e_orders', count: 218, indexes: [] }, 'x'] },
      { createdAt: 'no id' },
    ])
    expect(rows.map(row => row.id)).toEqual(['2026-12-03T20-48-53-892Z-60df59', 'old'])
    expect(rows[0]).toMatchObject({ collections: 2, documents: 220, names: ['e2e_access', 'e2e_orders'], coreVersion: '2.11.0', database: 'nuxt-ui-mongocamp-test' })
    expect(rows[1]).not.toHaveProperty('coreVersion')
    expect(backupRows(null)).toEqual([])
  })
})

describe('migrations', () => {
  it('maps state and record, in id order; counts what Run pending runs', () => {
    const rows = migrationRows([
      { id: '2026-12-04-b', state: 'pending', defined: true, reversible: false },
      { id: '2026-12-03-e2e-noop', description: 'e2e: nothing to change', state: 'applied', defined: true, reversible: false, record: { checksum: '51e9', description: 'e2e: nothing to change', durationMs: 37, startedAt: '2026-12-03T20:49:35.230Z', finishedAt: '2026-12-03T20:49:35.267Z' } },
      { id: '2026-12-04-c', state: 'failed', defined: true, reversible: true, record: { checksum: 'x', startedAt: '2026-12-04T01:00:00Z', error: 'boom' } },
      { id: '2026-12-04-d', state: 'weird' },
    ])
    expect(rows.map(row => [row.id, row.state])).toEqual([['2026-12-03-e2e-noop', 'applied'], ['2026-12-04-b', 'pending'], ['2026-12-04-c', 'failed'], ['2026-12-04-d', 'other']])
    expect(rows[0]).toMatchObject({ description: 'e2e: nothing to change', durationMs: 37, startedAt: new Date('2026-12-03T20:49:35.230Z') })
    expect(rows[2]).toMatchObject({ error: 'boom', reversible: true })
    // server 3.4: the recorded checksum
    expect(rows.map(row => row.checksum)).toEqual(['51e9', undefined, 'x', undefined])
    expect(runnableCount(rows)).toBe(2)
  })
})
