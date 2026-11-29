// Fields the data table never shows. MongoCamp's own `mc_users` documents carry the password hash and the API key; an
// administrator's document read returns both (server 2.0, verified 2026-11-29). Users are managed on the users page
// (MongocampUsers), so the table hides the fields and treats the collection as read-only — an edit there would otherwise
// send the hidden fields back as removed. Pure: no Nuxt/Vue imports.

const SENSITIVE_FIELDS: Readonly<Record<string, readonly string[]>> = {
  mc_users: ['password', 'apiKey'],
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
