// Helpers for documents read as relaxed Extended JSON, the default of MongoCamp server 2.0: ids `{ $oid }`, dates
// `{ $date }`, integers beyond 2^53 `{ $numberLong }`, decimals `{ $numberDecimal }`, date-looking text `{ $string }`, plus
// the wrappers that have no plain form (binary, regular expression, timestamp, min/max key). Pure: no Nuxt/Vue imports.

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function onlyKey(value: Record<string, unknown>): string | undefined {
  const keys = Object.keys(value)
  return keys.length === 1 ? keys[0] : undefined
}

const ID_WRAPPERS = new Set(['$oid', '$numberLong', '$numberInt', '$string'])

/**
 * A document id as text: the hex of `{ $oid }`, the value of `{ $numberLong }` / `{ $numberInt }` / `{ $string }`, a plain
 * string or number as it is. `undefined` for anything else (an object id, a binary id). Mirrors `documentId` of
 * `@sfxcode/nuxt-mongocamp-server`, without needing `bson`.
 */
export function idOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (isRecord(value)) {
    const key = onlyKey(value)
    const inner = key && ID_WRAPPERS.has(key) ? value[key] : undefined
    if (typeof inner === 'string' || typeof inner === 'number') return String(inner)
  }
  return undefined
}

/** `true` for `{ $string: '…' }`, the server's marker for text that would otherwise be read as a date. */
export function isStringWrapper(value: unknown): value is { $string: string } {
  return isRecord(value) && onlyKey(value) === '$string' && typeof value.$string === 'string'
}

/** `true` for a plain string or a `{ $string }` wrapper — a field that holds text. */
export function isTextValue(value: unknown): boolean {
  return typeof value === 'string' || isStringWrapper(value)
}

/**
 * A short text for the wrappers that have no plain JavaScript value: `Binary(00, 12 bytes)`, `/a.c/i`,
 * `Timestamp(1700000000, 1)`, `MinKey`, `MaxKey`; also the text of `{ $string }`. `undefined` for anything else.
 */
export function leafWrapperText(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined
  const key = onlyKey(value)
  const inner = key ? value[key] : undefined
  switch (key) {
    case '$string':
      return typeof inner === 'string' ? inner : undefined
    case '$binary': {
      if (!isRecord(inner)) return undefined
      const base64 = typeof inner.base64 === 'string' ? inner.base64 : ''
      const bytes = Math.floor((base64.replace(/=+$/, '').length * 3) / 4)
      return `Binary(${String(inner.subType ?? '00')}, ${bytes} bytes)`
    }
    case '$uuid':
      return typeof inner === 'string' ? `UUID(${inner})` : undefined
    case '$regularExpression':
      return isRecord(inner) ? `/${String(inner.pattern ?? '')}/${String(inner.options ?? '')}` : undefined
    case '$timestamp':
      return isRecord(inner) ? `Timestamp(${String(inner.t ?? '')}, ${String(inner.i ?? '')})` : undefined
    case '$minKey':
      return 'MinKey'
    case '$maxKey':
      return 'MaxKey'
    default:
      return undefined
  }
}
