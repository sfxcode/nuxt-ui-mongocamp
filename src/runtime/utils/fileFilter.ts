// The file list of a GridFS bucket takes its `filter` as a MongoDB query (a JSON map), not as Lucene: a Lucene string is
// silently ignored and every file comes back (verified on server 2.0). Pure: no Nuxt/Vue imports.

const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g

/** The text as a regular expression that matches it literally. */
export function escapeRegex(text: string): string {
  return text.replace(REGEX_SPECIAL, '\\$&')
}

/**
 * The `filter` for files whose name contains `term` (case-insensitive unless `matchCase`), as the JSON text the list
 * route takes: `{"filename":{"$regex":"…","$options":"i"}}`. `undefined` for a blank term = no filter.
 */
export function filenameFilter(term: string, matchCase = false): string | undefined {
  const trimmed = term.trim()
  if (trimmed === '') return undefined
  const condition: Record<string, string> = { $regex: escapeRegex(trimmed) }
  if (!matchCase) condition.$options = 'i'
  return JSON.stringify({ filename: condition })
}
