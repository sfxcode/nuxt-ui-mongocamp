// Backups and migrations of the server (2.11, administrators): the manifests of `GET /system/backups` and the states of
// `GET /system/migrations` as table rows. Pure: no Nuxt/Vue imports.

export interface BackupRow {
  id: string
  createdAt: Date | null
  database: string
  coreVersion?: string
  /** How many collections and documents it holds. */
  collections: number
  documents: number
  /** The collection names, for a tooltip. */
  names: string[]
}

export type MigrationState = 'applied' | 'pending' | 'failed' | 'changed' | 'other'

export interface MigrationRow {
  id: string
  description: string
  state: MigrationState
  /** Defined in the app (false: recorded in the database only, e.g. a removed file). */
  defined: boolean
  reversible: boolean
  /** Server 3.4: the checksum of the definition the run was recorded with (a differing one is the state `changed`). */
  checksum?: string
  startedAt: Date | null
  durationMs?: number
  error?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function dateOf(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function backupRowOf(manifest: unknown): BackupRow | null {
  if (!isRecord(manifest) || typeof manifest.id !== 'string' || !manifest.id) return null
  const collections = Array.isArray(manifest.collections) ? manifest.collections.filter(isRecord) : []
  return {
    id: manifest.id,
    createdAt: dateOf(manifest.createdAt),
    database: typeof manifest.database === 'string' ? manifest.database : '',
    ...(typeof manifest.coreVersion === 'string' && manifest.coreVersion ? { coreVersion: manifest.coreVersion } : {}),
    collections: collections.length,
    documents: collections.reduce((sum, entry) => sum + (typeof entry.count === 'number' && Number.isFinite(entry.count) ? entry.count : 0), 0),
    names: collections.flatMap(entry => (typeof entry.name === 'string' ? [entry.name] : [])),
  }
}

/** The backups, newest first (the server's order; kept stable for equal times). */
export function backupRows(manifests: unknown): BackupRow[] {
  if (!Array.isArray(manifests)) return []
  return manifests
    .map(backupRowOf)
    .filter((row): row is BackupRow => row !== null)
    .map((row, index) => ({ row, index }))
    .sort((a, b) => (b.row.createdAt?.getTime() ?? 0) - (a.row.createdAt?.getTime() ?? 0) || a.index - b.index)
    .map(entry => entry.row)
}

const STATES: readonly MigrationState[] = ['applied', 'pending', 'failed', 'changed']

export function migrationRowOf(status: unknown): MigrationRow | null {
  if (!isRecord(status) || typeof status.id !== 'string' || !status.id) return null
  const record = isRecord(status.record) ? status.record : undefined
  const state = (STATES as readonly unknown[]).includes(status.state) ? status.state as MigrationState : 'other'
  const description = typeof status.description === 'string' ? status.description : typeof record?.description === 'string' ? record.description : ''
  return {
    id: status.id,
    description,
    state,
    defined: status.defined !== false,
    reversible: status.reversible === true,
    ...(typeof record?.checksum === 'string' && record.checksum ? { checksum: record.checksum } : {}),
    startedAt: dateOf(record?.startedAt),
    ...(typeof record?.durationMs === 'number' ? { durationMs: record.durationMs } : {}),
    ...(typeof record?.error === 'string' && record.error ? { error: record.error } : {}),
  }
}

/** The migrations in the order of their ids (the order they run in). */
export function migrationRows(statuses: unknown): MigrationRow[] {
  if (!Array.isArray(statuses)) return []
  return statuses.map(migrationRowOf).filter((row): row is MigrationRow => row !== null).sort((a, b) => a.id.localeCompare(b.id))
}

/** How many would run with "Run pending" (failed ones are tried again). */
export function runnableCount(rows: readonly MigrationRow[]): number {
  return rows.filter(row => row.state === 'pending' || row.state === 'failed').length
}
