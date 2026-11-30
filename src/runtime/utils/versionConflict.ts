// A version conflict (server 2.3, 409 / code 4092): someone changed the document between my read and my save, and the
// server answered the stored document (`current`). Pure: no Nuxt/Vue imports.
//
// The editor saves a partial update — only the paths I changed — so "my changes applied on top of the stored version" is
// simply the same changes sent with `current`'s version: everything the other side changed and I did not stays as they
// left it. What needs the user's decision is the overlap: a path I changed that they changed too (or one inside the
// other). Server-owned fields (timestamps, version, …) always differ and are never a conflict.
import type { DocumentChanges } from './documentDiff'
import { diffDocument } from './documentDiff'
import type { Declaration } from './declaration'
import { withoutServerOwnedChanges } from './declaredWrite'
import { setPath, splitPath } from './documentPaths'

export interface RebaseResult {
  /** My changes, to send with the version of `current` (they win where they overlap). */
  changes: DocumentChanges
  /** The paths I changed that the other side changed too (or a path inside / around one of theirs), in my order. */
  conflicts: string[]
  /** What the other side changed since my read (server-owned fields left out). */
  theirs: string[]
}

const paths = (changes: DocumentChanges) => [...Object.keys(changes.set), ...changes.unset]

function overlaps(a: string[], b: string[]): boolean {
  const shorter = Math.min(a.length, b.length)
  return a.slice(0, shorter).every((part, i) => part === b[i])
}

/**
 * `original` = the document my edit started from, `mine` = what I want it to be, `current` = what is stored now. `null`
 * when either difference cannot be written as a partial update (a top-level key with a dot or `$`): the caller can then
 * only offer to discard or to reload.
 */
export function rebaseChanges(
  original: Record<string, unknown>,
  mine: Record<string, unknown>,
  current: Record<string, unknown>,
  declaration: Declaration | null | undefined,
): RebaseResult | null {
  const myDiff = diffDocument(original, mine)
  const theirDiff = diffDocument(original, current)
  if (!myDiff || !theirDiff) return null
  const changes = withoutServerOwnedChanges(myDiff, declaration)
  const theirs = paths(withoutServerOwnedChanges(theirDiff, declaration))
  const theirParts = theirs.map(splitPath)
  const conflicts = paths(changes).filter((path) => {
    const parts = splitPath(path)
    return theirParts.some(other => overlaps(parts, other))
  })
  return { changes, conflicts, theirs }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function withoutPath(value: unknown, parts: string[]): unknown {
  if (!isRecord(value) || parts.length === 0) return value
  const [head, ...rest] = parts as [string, ...string[]]
  if (!Object.hasOwn(value, head)) return value
  if (rest.length === 0) return Object.fromEntries(Object.entries(value).filter(([key]) => key !== head))
  return { ...value, [head]: withoutPath(value[head], rest) }
}

/**
 * What the server will store when `changes` are sent as a partial update to `document`: every set path written (missing
 * parents created), every unset path removed. A copy; for showing the outcome of a merge before it is sent.
 */
export function applyChanges(document: Record<string, unknown>, changes: DocumentChanges): Record<string, unknown> {
  let result: Record<string, unknown> = document
  for (const [path, value] of Object.entries(changes.set)) result = setPath(result, path, value)
  for (const path of changes.unset) result = withoutPath(result, splitPath(path)) as Record<string, unknown>
  return result === document ? { ...document } : result
}
