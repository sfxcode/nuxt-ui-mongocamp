// Server 2.5 `PAGING_MAX_ROWS`: a document read asked for more rows per page than the server allows reads fewer, and the
// pagination headers say how many (`x-pagination-rows-per-page`; the page count is computed with it). Pure: no Nuxt/Vue
// imports. Verified 2026-11-30 (brain/project/mongocamp-server-2-5-behavior.md).

/** The rows per page the server used: the header when it is a positive whole number, otherwise what was asked for. */
export function effectiveRowsPerPage(headers: { get: (name: string) => string | null } | undefined, requested: number): number {
  const raw = headers?.get('x-pagination-rows-per-page')
  const value = raw === null || raw === undefined || raw === '' ? Number.NaN : Number(raw)
  return Number.isInteger(value) && value > 0 ? value : requested
}

/** The page sizes worth offering under a server cap: those up to it, plus the cap itself when it is not one of them. */
export function sizesUnderCap(sizes: readonly number[], cap: number | null): number[] {
  if (cap === null) return [...sizes]
  const kept = sizes.filter(size => size <= cap)
  return kept.includes(cap) ? kept : [...kept, cap]
}
