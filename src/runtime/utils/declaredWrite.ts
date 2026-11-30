// Writes to a declared collection (server 2.3). Pure: no Nuxt/Vue imports. Facts from brain/project/mongocamp-server-2-3-behaviours.md:
// - system fields (timestamps, owner, version, deleted mark) and protected fields are the server's: it silently ignores
//   or drops what a client sends for them, so the editor never sends them as a change;
// - a versioned collection wants the version of the document an edit is based on: a top-level key named by
//   `versioned.field` (a dotted key for a nested field) of a partial update, the field itself in a replaced document — an
//   outdated edit is then refused (409) instead of overwriting someone else's change, and a `required` collection does
//   not refuse the edit (428).
import type { DocumentChanges } from './documentDiff'
import { buildPartialBody } from './documentDiff'
import type { Declaration } from './declaration'
import { versionOf } from './declaration'
import { setPath, splitPath } from './documentPaths'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The server-owned fields of a declaration as segment lists (server paths are plain dot paths). */
function ownedFields(declaration: Declaration | null | undefined): string[][] {
  if (!declaration) return []
  const fields = [...declaration.systemFields, ...declaration.protectedFields]
  if (declaration.versioned) fields.push(declaration.versioned.field)
  return fields.map(field => field.split('.'))
}

const startsWith = (long: string[], short: string[]) => short.length <= long.length && short.every((part, i) => part === long[i])

/** A copy of `value` without the nested key path `rest` (missing parts are fine). */
function withoutNested(value: unknown, rest: string[]): unknown {
  if (!isRecord(value) || rest.length === 0) return value
  const [head, ...tail] = rest as [string, ...string[]]
  if (!Object.hasOwn(value, head)) return value
  if (tail.length === 0) return Object.fromEntries(Object.entries(value).filter(([key]) => key !== head))
  return { ...value, [head]: withoutNested(value[head], tail) }
}

/**
 * The changes without anything the server owns: a change of a system or protected field, or anything inside one, is
 * dropped; a changed object that holds one keeps everything else. Use this before `hasChanges`, so editing only a
 * server-owned field (JSON edit mode) is "nothing changed". Unchanged for an undeclared collection.
 */
export function withoutServerOwnedChanges(changes: DocumentChanges, declaration: Declaration | null | undefined): DocumentChanges {
  const owned = ownedFields(declaration)
  if (owned.length === 0) return changes
  const set: Record<string, unknown> = {}
  for (const [path, value] of Object.entries(changes.set)) {
    const parts = splitPath(path)
    if (owned.some(field => startsWith(parts, field))) continue
    let kept = value
    for (const field of owned) {
      if (field.length > parts.length && startsWith(field, parts)) kept = withoutNested(kept, field.slice(parts.length))
    }
    set[path] = kept
  }
  const unset = changes.unset.filter((path) => {
    const parts = splitPath(path)
    // an unset of an object that holds a server-owned field is dropped too: the server keeps that field anyway
    return !owned.some(field => startsWith(parts, field) || startsWith(field, parts))
  })
  return { set, unset }
}

/** A copy of a whole document (an insert) without the server-owned fields; the server would ignore them anyway. */
export function withoutServerOwnedFields(document: Record<string, unknown>, declaration: Declaration | null | undefined): Record<string, unknown> {
  let result: unknown = document
  for (const field of ownedFields(declaration)) result = withoutNested(result, field)
  return result === document ? { ...document } : result as Record<string, unknown>
}

/**
 * The body of a partial update: the changes without server-owned fields (`buildPartialBody`), plus the version of
 * `original` under its field name. No version for a collection that is not versioned, or an original without one (a
 * document stored before the behaviour).
 */
export function declaredPartialBody(changes: DocumentChanges, declaration: Declaration | null | undefined, original: unknown): Record<string, unknown> {
  const body = buildPartialBody(withoutServerOwnedChanges(changes, declaration))
  const field = declaration?.versioned?.field
  const version = versionOf(original, declaration)
  if (field && version !== undefined) body[field] = version
  return body
}

/**
 * A whole document for a replace, with the version of `original` in its field (whatever the edited document holds there).
 * Returns a copy; unchanged for a collection that is not versioned or an original without version. Other server-owned
 * fields may stay: on a replace the server keeps their stored values.
 */
export function versionedReplaceBody(document: Record<string, unknown>, declaration: Declaration | null | undefined, original: unknown): Record<string, unknown> {
  const field = declaration?.versioned?.field
  const version = versionOf(original, declaration)
  if (!field || version === undefined) return { ...document }
  return setPath(document, field, version)
}
