// MongoCamp 2.0 matches wildcards and prefixes case-sensitively, so a prefix can use an index; `filterCaseInsensitive=true`
// gives the case-insensitive match the module's search had before. The flag is sent only when the filter has a wildcard
// and the user did not ask to match case — an exact filter keeps its index either way. Pure: no Nuxt/Vue imports.

const UNESCAPED_WILDCARD = /(?:^|[^\\])[*?]/

/** `true` when the server should match the wildcards of `filter` without regard to case; `undefined` = send nothing. */
export function caseInsensitiveFlag(filter: string | undefined, matchCase = false): true | undefined {
  return !matchCase && filter !== undefined && UNESCAPED_WILDCARD.test(filter) ? true : undefined
}

/** The options a filtered request takes besides the filter itself. */
export interface FilterCallOptions {
  signal?: AbortSignal
  /** Match the filter's wildcards without regard to case (see `caseInsensitiveFlag`). */
  filterCaseInsensitive?: boolean
}

/** Accepts the old positional `AbortSignal` as well as the options object. */
export function filterCallOptions(value: AbortSignal | FilterCallOptions | undefined): FilterCallOptions {
  if (value === undefined) return {}
  return typeof AbortSignal !== 'undefined' && value instanceof AbortSignal ? { signal: value } : value as FilterCallOptions
}
