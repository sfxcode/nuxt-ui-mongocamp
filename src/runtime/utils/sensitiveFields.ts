// Fields the data table never shows. MongoCamp's own `mc_users` documents carry the password hash and the API key. Since
// server 2.2 the document routes leave out `password` themselves, but an administrator's read still returns `apiKey`
// (verified 2026-11-29; since 3.6 the server stores only `apiKeyHash` and leaves both out); `password` stays listed so the module does not depend on the server for it. Users are managed on the users page
// (MongocampUsers), so the table hides the fields and treats the collection as read-only — an edit there would otherwise
// send the hidden fields back as removed. Pure: no Nuxt/Vue imports.

const SENSITIVE_FIELDS: Readonly<Record<string, readonly string[]>> = {
  mc_users: ['password', 'apiKey', 'apiKeyHash'],
}

/** The top-level fields of `collection` that are never shown; `[]` for ordinary collections. */
export function sensitiveFieldsOf(collection: string): readonly string[] {
  return Object.hasOwn(SENSITIVE_FIELDS, collection) ? SENSITIVE_FIELDS[collection]! : []
}

/** A copy of `row` without the sensitive fields of `collection` (the row itself when there are none). */
export function withoutSensitiveFields<T extends Record<string, unknown>>(row: T, collection: string): T {
  const hidden = sensitiveFieldsOf(collection)
  if (hidden.length === 0 || !hidden.some(field => Object.hasOwn(row, field))) return row
  return Object.fromEntries(Object.entries(row).filter(([key]) => !hidden.includes(key))) as T
}

// --- aggregations ------------------------------------------------------------------------------------------------------
// A pipeline can read `mc_users` directly or through `$lookup` / `$graphLookup` (`from`) and `$unionWith`; its results then
// carry the hidden fields at any depth (a join nests whole documents). Results are stripped of them, and a pipeline that
// refers to one of them by path (`'$password'`, `'$u.apiKey'`) is refused — `$project: { x: '$password' }` or
// `$group: { _id: '$password' }` would otherwise carry the value out under another name.

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The collections a pipeline value reads besides its own: `from` of a join, `$unionWith` (name or `{ coll }`). */
function joinedCollections(value: unknown, into: Set<string>, depth = 0): void {
  if (depth > 32) return
  if (Array.isArray(value)) {
    for (const entry of value) joinedCollections(entry, into, depth + 1)
    return
  }
  if (!isRecord(value)) return
  for (const [key, entry] of Object.entries(value)) {
    if (key === 'from' && typeof entry === 'string') into.add(entry)
    if (key === '$unionWith') {
      if (typeof entry === 'string') into.add(entry)
      else if (isRecord(entry) && typeof entry.coll === 'string') into.add(entry.coll)
    }
    joinedCollections(entry, into, depth + 1)
  }
}

interface PipelineStageLike { stage: string, value: unknown }

/** The hidden fields a pipeline over `collection` can reach (its own collection and every collection it joins). */
export function sensitiveFieldsOfPipeline(collection: string, pipeline: readonly PipelineStageLike[]): string[] {
  const read = new Set<string>([collection])
  for (const stage of pipeline) {
    if (stage.stage === '$unionWith' || stage.stage === 'unionWith') joinedCollections({ $unionWith: stage.value }, read)
    joinedCollections(stage.value, read)
  }
  return [...new Set([...read].flatMap(name => [...sensitiveFieldsOf(name)]))]
}

export interface SensitiveFieldUse {
  stageIndex: number
  /** The path as written, e.g. `$password` or `$u.apiKey`. */
  reference: string
}

/** Every string `'$…'` (a field path, not a `'$$variable'`) whose last segment is one of `fields`. */
export function sensitiveFieldReferences(pipeline: readonly PipelineStageLike[], fields: readonly string[]): SensitiveFieldUse[] {
  if (fields.length === 0) return []
  const found: SensitiveFieldUse[] = []
  const visit = (value: unknown, stageIndex: number, depth: number): void => {
    if (depth > 32 || found.length >= 20) return
    if (typeof value === 'string') {
      if (value.startsWith('$') && !value.startsWith('$$') && fields.includes(value.slice(1).split('.').pop()!)) found.push({ stageIndex, reference: value })
      return
    }
    if (Array.isArray(value)) value.forEach(entry => visit(entry, stageIndex, depth + 1))
    else if (isRecord(value)) Object.values(value).forEach(entry => visit(entry, stageIndex, depth + 1))
  }
  pipeline.forEach((stage, index) => visit(stage.value, index, 0))
  return found
}

/** A copy of `value` without any key named in `fields`, at any depth. */
export function withoutFieldsDeep<T>(value: T, fields: readonly string[]): T {
  if (fields.length === 0) return value
  const strip = (entry: unknown, depth: number): unknown => {
    if (depth > 64) return entry
    if (Array.isArray(entry)) return entry.map(item => strip(item, depth + 1))
    if (!isRecord(entry)) return entry
    return Object.fromEntries(Object.entries(entry).filter(([key]) => !fields.includes(key)).map(([key, inner]) => [key, strip(inner, depth + 1)]))
  }
  return strip(value, 0) as T
}
