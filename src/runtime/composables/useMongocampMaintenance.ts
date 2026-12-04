import { useMongocampClientApi } from '#imports'
import { backupRowOf, backupRows, migrationRows } from '../utils/maintenance'
import type { BackupRow, MigrationRow } from '../utils/maintenance'

const READ_TIMEOUT_MS = 15_000
// a backup writes every chosen collection, a migration run waits for another instance's lock
const RUN_TIMEOUT_MS = 120_000

const init = (ms: number) => ({ signal: AbortSignal.timeout(ms) })

/**
 * Backups and migrations of the server (2.11), for administrators (403 otherwise). `runBackup` writes a backup now
 * (`BACKUP_COLLECTIONS`, default the declared and internal ones, into the bucket `<AUTH_PREFIX>backups` or
 * `BACKUP_DIRECTORY`); while another instance writes one the server answers 409 ⇒ `{ refused: 'running' }`.
 * `runMigrations` applies the pending ones in id order (up to `to`), a failed one rejects with the server's message.
 * Restoring a backup is a server command (`mongocamp restore`), not an API.
 */
export function useMongocampMaintenance() {
  const { adminApi } = useMongocampClientApi()

  async function listBackups(): Promise<BackupRow[]> {
    return backupRows(await adminApi.listBackups(init(READ_TIMEOUT_MS)))
  }

  async function runBackup(): Promise<{ backup: BackupRow | null } | { refused: 'running' }> {
    try {
      return { backup: backupRowOf(await adminApi.runBackup(init(RUN_TIMEOUT_MS))) }
    }
    catch (error) {
      if ((error as { response?: { status?: number } } | null)?.response?.status === 409) return { refused: 'running' }
      throw error
    }
  }

  async function listMigrations(): Promise<MigrationRow[]> {
    return migrationRows(await adminApi.listMigrations(init(READ_TIMEOUT_MS)))
  }

  async function runMigrations(to?: string): Promise<string[]> {
    const result = await adminApi.runMigrations({ migrationRunRequest: to ? { to } : {} }, init(RUN_TIMEOUT_MS))
    return Array.isArray(result?.applied) ? result.applied.filter((id): id is string => typeof id === 'string') : []
  }

  return { listBackups, runBackup, listMigrations, runMigrations }
}
