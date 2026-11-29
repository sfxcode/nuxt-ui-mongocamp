// Next/previous by cursor in a paged table (server 2.0): the server answers a request with `after=<cursor>` with the page
// after that cursor and a `x-pagination-next` header for the one after it, so stepping forward costs the same on every page.
// A jump to a page whose cursor is not known (first/last/typed page) uses the page number. Both must list the documents in
// the same order: without a sort the cursor orders by `_id` but a page number by the natural order, and ties of a sort
// would be broken differently — so every request gets a total order ending in `_id` (`stableSort`; verified live
// 2026-11-29). Pure: no Nuxt/Vue imports.

/** The sort the server uses for a cursor, also for page numbers: the given keys, then `_id` unless it is already there. */
export function stableSort(sort: readonly string[] | undefined): string[] {
  const keys = [...(sort ?? [])]
  return keys.some(key => key === '_id' || key === '-_id') ? keys : [...keys, '_id']
}

/** The cursors of the pages reached by stepping forward, for one list (`key`: filter, sort, fields, page size, …). */
export interface CursorMemory {
  key: string
  /** page number → the `after` that loads it; page 1 is always `''`. */
  cursors: Record<number, string>
}

export function emptyCursorMemory(): CursorMemory {
  return { key: '', cursors: {} }
}

/** The `after` that loads `page` of the list `key`, or `undefined` when only its page number can load it. */
export function cursorFor(memory: CursorMemory, key: string, page: number): string | undefined {
  if (page === 1) return ''
  return memory.key === key ? memory.cursors[page] : undefined
}

/**
 * The memory after `page` of the list `key` was loaded and answered with `next` (absent on the last page). Another list
 * starts afresh; a missing `next` forgets what lay beyond.
 */
export function rememberNext(memory: CursorMemory, key: string, page: number, next: string | undefined): CursorMemory {
  const kept = memory.key === key ? Object.entries(memory.cursors).filter(([p]) => Number(p) !== page + 1) : []
  const cursors: Record<number, string> = Object.fromEntries(kept)
  if (next) cursors[page + 1] = next
  return { key, cursors }
}
