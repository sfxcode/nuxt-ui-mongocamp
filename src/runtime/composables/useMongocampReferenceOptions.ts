import { useMongocampClientApi, useMongocampStorage, useState } from '#imports'
import { readJsonKeepingLongs } from '../utils/bigIntJson'
import { isObjectIdHex } from '../utils/objectId'
import type { DeclaredRef } from '../utils/declaration'
import { idsFilter, LABEL_FIELDS, PICKER_ROWS, pickerOption, pickerQuery } from '../utils/references'
import type { ReferenceOption } from '../utils/references'
import { useMongocampPermissions } from './useMongocampPermissions'

const REQUEST_TIMEOUT_MS = 15_000
const PROJECTION = ['_id', ...LABEL_FIELDS]

interface LabelCache {
  // whose answers these are — another user (or a logout) starts empty
  user: string
  /** target collection → id → its option, `null` = missing or not readable */
  byTarget: Record<string, Record<string, ReferenceOption | null>>
}

function signalOf(signal: AbortSignal | undefined): AbortSignal {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

/**
 * The choices of the reference picker (plan 32): searches the target collection of a declared reference by its label
 * fields (`name`, `title`, `label`, `email`) or an id start, and names the ids a form already holds. Labels are cached per
 * target and signed-in user (`useState`); a search is not cached (the picker debounces and aborts a stale one).
 */
export function useMongocampReferenceOptions() {
  const { documentApi } = useMongocampClientApi()
  const storage = useMongocampStorage()
  const permissions = useMongocampPermissions()
  const cache = useState<LabelCache>('mongocamp-reference-labels', () => ({ user: '', byTarget: {} }))
  const currentUser = () => storage.value?.profile?.user ?? ''
  const own = (): LabelCache => (cache.value && cache.value.user === currentUser() ? cache.value : { user: currentUser(), byTarget: {} })

  function remember(target: string, options: Record<string, ReferenceOption | null>) {
    const user = currentUser()
    const current = own()
    if (current.user !== user) return
    cache.value = { user, byTarget: { ...current.byTarget, [target]: { ...current.byTarget[target], ...options } } }
  }

  async function read(target: string, filter: string, rows: number, signal?: AbortSignal): Promise<Record<string, unknown>[]> {
    const response = await documentApi.searchDocumentsRaw({
      collectionName: target,
      searchRequest: { filter: filter || undefined, projection: PROJECTION, sort: ['name', '_id'] },
      rowsPerPage: rows,
      count: 'none',
      extendedJson: 'relaxed',
      ...(filter ? { filterCaseInsensitive: true } : {}),
    }, { signal: signalOf(signal) })
    return readJsonKeepingLongs<Record<string, unknown>[]>(response)
  }

  /**
   * The documents of the target that match `term` (all when empty), as options. Rejects when the request fails or is
   * aborted — the caller keeps what it showed.
   */
  async function search(ref: DeclaredRef, term: string, options: { signal?: AbortSignal } = {}): Promise<ReferenceOption[]> {
    const rows = await read(ref.collection, pickerQuery(term), PICKER_ROWS, options.signal)
    const found = rows.map(pickerOption).filter((option): option is ReferenceOption => option !== null)
    remember(ref.collection, Object.fromEntries(found.map(option => [option.value, option])))
    return found
  }

  /**
   * Names the ids (24-hex) a form holds: one search for the ones not known yet. An id the answer lacks is `null` — missing
   * or not readable. Never throws: on a failure the unknown ids stay out of the map.
   */
  async function label(ref: DeclaredRef, ids: readonly string[], options: { signal?: AbortSignal } = {}): Promise<Map<string, ReferenceOption | null>> {
    const wanted = [...new Set(ids.filter(isObjectIdHex).map(id => id.toLowerCase()))]
    const known = own().byTarget[ref.collection] ?? {}
    const missing = wanted.filter(id => !(id in known))
    if (missing.length > 0) {
      try {
        const rows = await read(ref.collection, idsFilter(missing), missing.length, options.signal)
        const found = Object.fromEntries(rows.map(pickerOption).filter((option): option is ReferenceOption => option !== null).map(option => [option.value, option]))
        remember(ref.collection, Object.fromEntries(missing.map(id => [id, found[id] ?? null])))
      }
      catch {
        // unknown stays unknown: the picker shows the bare id
      }
    }
    const answered = own().byTarget[ref.collection] ?? {}
    return new Map(wanted.filter(id => id in answered).map(id => [id, answered[id]!]))
  }

  /** Whether the user may read the target (fail-open like `useMongocampPermissions`; a cross-database target: no). */
  function canPick(ref: DeclaredRef): boolean {
    return ref.database === undefined && permissions.canRead(ref.collection)
  }

  /** Asks the permissions of the target once, so `canPick` answers from the server. Never throws. */
  async function loadPermission(ref: DeclaredRef): Promise<void> {
    if (ref.database === undefined) await permissions.load(ref.collection)
  }

  return { search, label, canPick, loadPermission }
}
