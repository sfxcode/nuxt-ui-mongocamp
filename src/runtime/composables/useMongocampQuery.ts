import { escapeFieldName } from '../utils/escapeFieldName'
import { isIsoDateTimeString } from '../utils/isoDate'
import { isObjectIdHex } from '../utils/objectId'
import { useMongocampQueryBuilder } from './useMongocampQueryBuilder'
import { idOf } from '../utils/relaxedValues'

/** Scalar value accepted by all query helpers. `null` and `undefined` produce an empty (no-op) expression. */
export type QueryValue = string | number | boolean | null | undefined

/**
 * What kind of values a field holds. Server 2.0 tests existence the same way for every type, so this no longer changes the
 * query; it is still accepted so existing calls keep compiling.
 * @deprecated not needed with MongoCamp 2.0
 */
export type ExistsFieldType = 'text' | 'number' | 'date'

export interface MongocampQueryHelper {
  /**
   * `_exists_:field` — the field is present, whatever its type (text, number, date, boolean, array, object). Like
   * MongoDB's `$exists`, a field holding `null`, `''` or `[]` exists too. `type` is ignored (kept for older calls).
   */
  exists: (fieldName: string, type?: ExistsFieldType) => string
  /** `-_exists_:field` — the field is absent. */
  notExists: (fieldName: string, type?: ExistsFieldType) => string
  /** Alias for `notExists`. */
  isEmpty: (fieldName: string, type?: ExistsFieldType) => string
  /** Alias for `exists`. */
  isNotEmpty: (fieldName: string, type?: ExistsFieldType) => string
  /**
   * `field:"value"` — exact match.
   * Returns `''` when value is `null`, `undefined`, or an empty string.
   */
  equals: (fieldName: string, value: QueryValue) => string
  /**
   * `-field:"value"` — excluded match.
   * Returns `''` when value is `null`, `undefined`, or an empty string.
   */
  notEquals: (fieldName: string, value: QueryValue) => string
  /**
   * `field:[from TO to]` — inclusive range.
   *
   * Pass `null` (or `'*'`) for an open end (`[x TO *]`); both ends open is `exists(field)`.
   *
   * A date without a time is midnight UTC for the server, so as the **upper** bound it is widened to the end of that day
   * (`T23:59:59.999Z`) — "up to 2024-06-15" includes the 15th. Characters that would break out of the range (brackets,
   * quotes, whitespace…) in a bound are escaped.
   */
  inRange: (fieldName: string, from: QueryValue, to: QueryValue) => string
  /**
   * `-field:[from TO to]` — excluded range. Open ends behave as in `inRange`; with both open it is
   * `notExists(field)`.
   */
  notInRange: (fieldName: string, from: QueryValue, to: QueryValue) => string
  /** Alias for `inRange`. */
  between: (fieldName: string, from: QueryValue, to: QueryValue) => string
  /**
   * `field:*value*` — contains substring (leading and trailing wildcard).
   * Falls back to `field:*` when value is `null` or empty.
   */
  like: (fieldName: string, value: QueryValue) => string
  /** `-field:*value*` — does not contain substring. */
  notLike: (fieldName: string, value: QueryValue) => string
  /**
   * `field:value*` — prefix match.
   * Falls back to `field:*` when value is `null` or empty.
   */
  startsWith: (fieldName: string, value: QueryValue) => string
  /** `-field:value*` — not a prefix match. */
  notStartsWith: (fieldName: string, value: QueryValue) => string
  /**
   * `field:*value` — suffix match (leading wildcard).
   * Falls back to `field:*` when value is `null` or empty.
   */
  endsWith: (fieldName: string, value: QueryValue) => string
  /** `-field:*value` — not a suffix match. */
  notEndsWith: (fieldName: string, value: QueryValue) => string
  /**
   * `field:("v1" OR "v2" ...)` — matches any one of the values (OR semantics).
   * Numbers are left unquoted; strings are quoted and escaped.
   * Returns `''` for an empty array.
   */
  inClause: (fieldName: string, parameter: QueryValue[]) => string
  /**
   * `-field:"v1" AND -field:"v2" ...` — excludes all listed values (AND of negations).
   * Returns `''` for an empty array.
   */
  notInClause: (fieldName: string, parameter: QueryValue[]) => string
  /**
   * `(field:"v1" AND field:"v2" ...)` — all values must match (AND semantics).
   * Returns `''` for an empty array.
   */
  containsAll: (fieldName: string, parameter: QueryValue[]) => string
  /**
   * Joins non-empty parts with `AND`, wrapping the result in `()`.
   * Filters out `null`, `undefined`, and empty-string parts automatically.
   * A single surviving part is returned unwrapped (no outer parens).
   */
  and: (...queryParts: (string | null | undefined)[]) => string
  /**
   * Joins non-empty parts with `OR`, wrapping the result in `()`.
   * Filters out `null`, `undefined`, and empty-string parts automatically.
   * A single surviving part is returned unwrapped (no outer parens).
   */
  or: (...queryParts: (string | null | undefined)[]) => string
  /**
   * `_id:"<hex>"` — the document with this id. The id must be a 24-character hex ObjectId (any case); anything else
   * **throws** a `TypeError` instead of returning `''`, because "no filter" would match every document. (A wildcard on
   * `_id` matches nothing on the server, so there is no `like` for ids.) Takes the id as text or as a relaxed read returns
   * it, `{ $oid }`.
   */
  byId: (id: string | { $oid: string }) => string
  /**
   * `_id:("a" OR "b")` — any of these documents. Every id must be a 24-character hex ObjectId or it throws, like `byId`.
   * An empty array returns `''` (no clause), as `inClause` does.
   */
  byIds: (ids: Array<string | { $oid: string }>) => string
  /** `field:true` — a boolean field that is true. A document without the field does not match. */
  isTrue: (fieldName: string) => string
  /** `field:false` — a boolean field that is false. A document without the field does not match. */
  isFalse: (fieldName: string) => string
  /**
   * `field:"x"` / `field:5` — the array contains this element (text quoted, numbers not). Any one array element
   * matching is enough, so `arrayContains('tags', 'a')` finds `["a","b"]`.
   */
  arrayContains: (fieldName: string, value: QueryValue) => string
  /**
   * `field.0:*` — the field is an array with at least one element, of any type (an empty array and a missing field do
   * not match). `type` is ignored (kept for older calls).
   */
  hasItems: (fieldName: string, type?: ExistsFieldType) => string
  /**
   * The whole UTC day `YYYY-MM-DD`: `field:[YYYY-MM-DD TO YYYY-MM-DDT23:59:59.999Z]` (a bare date is midnight, so the upper
   * bound is the end of the day). Throws a `TypeError` for anything that is not a real calendar date.
   */
  onDay: (fieldName: string, day: string) => string
  /** `-field:[the whole UTC day]` — everything except that day (documents without the field included). */
  notOnDay: (fieldName: string, day: string) => string
  /**
   * The negation of any expression: `-(expression)` — server 2.0 follows Lucene, so `-(A AND B)` is "not both". A single
   * clause becomes `-clause` and `-clause` becomes `clause`. Returns `''` for an empty expression.
   */
  not: (queryPart: string | null | undefined) => string
  /** The negation of "all of these": `notAnd(a, b)` = `-(a AND b)`. Empty parts are ignored. */
  notAnd: (...queryParts: (string | null | undefined)[]) => string
  /** The negation of "any of these": `notOr(a, b)` = `-(a OR b)`. Empty parts are ignored. */
  notOr: (...queryParts: (string | null | undefined)[]) => string
}

/**
 * High-level Lucene query helpers for MongoCamp collection filters.
 *
 * All helpers return a Lucene expression string. A return value of `''` means "no filter"
 * and is safe to pass directly to `and`/`or` — they filter it out automatically.
 *
 * @example
 * const h = useMongocampQuery()
 * h.and(
 *   h.or(h.like('name', 'alice'), h.like('email', 'alice')),
 *   h.inClause('role', ['admin', 'user']),
 *   h.between('createdAt', '2024-01-01', null),
 * )
 * // => '((name:*alice* OR email:*alice*) AND role:("admin" OR "user") AND createdAt:[2024-01-01 TO *])'
 *
 * Written for MongoCamp server 2.0 (Lucene's boolean rules, open ranges, `_exists_`). Wildcards match case-sensitively
 * there unless the request sends `filterCaseInsensitive=true` (the module's components do, see `caseInsensitiveFlag`).
 */
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/

// null / '' / '*' all mean "open end"
function boundText(value: QueryValue): string | null {
  if (value == null) return null
  const text = value.toString().trim()
  return text === '' || text === '*' ? null : text
}

// Keeps ':' (timestamps) and the sign of a number, escapes what could end the range or start a new clause.
function escapeBound(value: string): string {
  return value.replace(/[\s[\]{}()"\\^~!&|]/g, '\\$&')
}

// a bare date is midnight UTC for the server: as an upper bound "up to that day" means up to its last millisecond
function endOfDay(value: string): string {
  return DATE_ONLY_REGEX.test(value) && isIsoDateTimeString(value) ? `${value}T23:59:59.999Z` : value
}

// a single term (`name:"a b"`, `-age:[1 TO 5]`, `role:(a OR b)`, `_exists_:x`): no whitespace outside quotes, ranges and a
// field's value list, and not a group of its own
function isSingleTerm(text: string): boolean {
  if (text.startsWith('(') || text.startsWith('-(')) return false
  let quoted = false
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!
    if (char === '\\') i++
    else if (char === '"') quoted = !quoted
    else if (quoted) continue
    else if (char === '[' || char === '{' || char === '(') depth++
    else if (char === ']' || char === '}' || char === ')') depth--
    else if (depth === 0 && /\s/.test(char)) return false
  }
  return true
}

// `( … )` whose opening parenthesis closes only at the very end — the whole text is one group already
function isWrappedGroup(text: string): boolean {
  if (!text.startsWith('(') || !text.endsWith(')')) return false
  let quoted = false
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!
    if (char === '\\') i++
    else if (char === '"') quoted = !quoted
    else if (quoted) continue
    else if (char === '(') depth++
    else if (char === ')' && --depth === 0 && i < text.length - 1) return false
  }
  return depth === 0
}

export function useMongocampQuery(): MongocampQueryHelper {
  const { q } = useMongocampQueryBuilder()

  // every helper that takes a field name goes through here, so names are escaped in one place
  function fieldTerm(fieldName: string, value: string): string {
    return q.field(escapeFieldName(fieldName), value)
  }

  function exists(fieldName: string, _type?: ExistsFieldType): string {
    return q.field('_exists_', escapeFieldName(fieldName))
  }

  function notExists(fieldName: string, type?: ExistsFieldType): string {
    return `-${exists(fieldName, type)}`
  }

  function isEmpty(fieldName: string, type?: ExistsFieldType): string {
    return notExists(fieldName, type)
  }

  function isNotEmpty(fieldName: string, type?: ExistsFieldType): string {
    return exists(fieldName, type)
  }

  function equals(fieldName: string, value: QueryValue): string {
    if (value == null || value.toString().length === 0) return ''
    return fieldTerm(fieldName, q.terms(value.toString()))
  }

  function notEquals(fieldName: string, value: QueryValue): string {
    const expr = equals(fieldName, value)
    return expr ? `-${expr}` : ''
  }

  function inRange(fieldName: string, from: QueryValue, to: QueryValue): string {
    const lower = boundText(from)
    const upper = boundText(to)
    if (lower === null && upper === null) return exists(fieldName)

    const fromStr = lower === null ? '*' : escapeBound(lower)
    const toStr = upper === null ? '*' : escapeBound(endOfDay(upper))
    return fieldTerm(fieldName, q.range(fromStr, toStr))
  }

  function notInRange(fieldName: string, from: QueryValue, to: QueryValue): string {
    if (boundText(from) === null && boundText(to) === null) return notExists(fieldName)
    return `-${inRange(fieldName, from, to)}`
  }

  function between(fieldName: string, from: QueryValue, to: QueryValue): string {
    return inRange(fieldName, from, to)
  }

  function like(fieldName: string, value: QueryValue): string {
    const term = value != null && value.toString().length !== 0 ? q.phrase(`*${value}*`) : '*'
    return fieldTerm(fieldName, term)
  }

  function notLike(fieldName: string, value: QueryValue): string {
    return `-${like(fieldName, value)}`
  }

  function startsWith(fieldName: string, value: QueryValue): string {
    const term = value != null && value.toString().length !== 0 ? q.phrase(`${value}*`) : '*'
    return fieldTerm(fieldName, term)
  }

  function notStartsWith(fieldName: string, value: QueryValue): string {
    return `-${startsWith(fieldName, value)}`
  }

  function endsWith(fieldName: string, value: QueryValue): string {
    const term = value != null && value.toString().length !== 0 ? q.phrase(`*${value}`) : '*'
    return fieldTerm(fieldName, term)
  }

  function notEndsWith(fieldName: string, value: QueryValue): string {
    return `-${endsWith(fieldName, value)}`
  }

  function toTerms(value: QueryValue): string {
    // Numbers are not quoted so Lucene treats them as numeric, not string tokens
    if (typeof value === 'number') return String(value)
    return q.terms(String(value ?? ''))
  }

  function inClause(fieldName: string, parameter: QueryValue[]): string {
    if (parameter.length === 0) return ''
    const fields = parameter.map(toTerms)
    const inner = fields.length === 1 ? fields[0]! : `(${fields.join(' OR ')})`
    return fieldTerm(fieldName, inner)
  }

  function notInClause(fieldName: string, parameter: QueryValue[]): string {
    if (parameter.length === 0) return ''
    return and(...parameter.map(v => notEquals(fieldName, v)))
  }

  function containsAll(fieldName: string, parameter: QueryValue[]): string {
    if (parameter.length === 0) return ''
    return and(...parameter.map(v => equals(fieldName, v)))
  }

  function logicalOperators(operator: string, queryParts: (string | null | undefined)[]): string {
    const parts = queryParts.filter((x): x is string => x != null && x.length > 0 && x !== '()')
    if (parts.length === 0) return ''
    if (parts.length === 1) return parts[0]!
    // Negated terms (-fieldName:value) must be wrapped in parens when combined
    return '(' + parts.map(x => x.startsWith('-') ? `(${x})` : x).join(` ${operator} `) + ')'
  }

  function and(...queryParts: (string | null | undefined)[]): string {
    return logicalOperators('AND', queryParts)
  }

  function or(...queryParts: (string | null | undefined)[]): string {
    return logicalOperators('OR', queryParts)
  }

  function requireObjectId(id: unknown, helper: string): string {
    if (!isObjectIdHex(id)) throw new TypeError(`${helper} needs a 24-character hex ObjectId, got ${typeof id === 'string' ? `"${id}"` : String(id)}`)
    return id
  }

  // an id as the server's default (relaxed) read returns it — `{ $oid }` — or as its hex text
  function byId(id: string | { $oid: string }): string {
    return equals('_id', requireObjectId(idOf(id) ?? id, 'byId'))
  }

  function byIds(ids: Array<string | { $oid: string }>): string {
    return inClause('_id', ids.map(id => requireObjectId(idOf(id) ?? id, 'byIds')))
  }

  function isTrue(fieldName: string): string {
    return fieldTerm(fieldName, 'true')
  }

  function isFalse(fieldName: string): string {
    return fieldTerm(fieldName, 'false')
  }

  function arrayContains(fieldName: string, value: QueryValue): string {
    if (value == null || value.toString().length === 0) return ''
    return inClause(fieldName, [value])
  }

  // the first element exists: a non-empty array of any element type
  function hasItems(fieldName: string, _type?: ExistsFieldType): string {
    return q.field(`${escapeFieldName(fieldName)}.0`, '*')
  }

  function requireDay(day: string, helper: string): string {
    // a regex alone lets 2024-13-01 through, and Date rolls 2024-04-31 over to May 1 — so compare the round trip
    const parsed = DATE_ONLY_REGEX.test(day) ? new Date(`${day}T00:00:00Z`) : null
    const valid = parsed !== null && !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(day)
    if (!valid) throw new TypeError(`${helper} needs a calendar date like 2024-03-01, got "${day}"`)
    return day
  }

  function onDay(fieldName: string, day: string): string {
    const checked = requireDay(day, 'onDay')
    return inRange(fieldName, checked, checked)
  }

  function notOnDay(fieldName: string, day: string): string {
    return `-${onDay(fieldName, requireDay(day, 'notOnDay'))}`
  }

  function not(queryPart: string | null | undefined): string {
    const text = (queryPart ?? '').trim()
    if (text === '' || text === '()') return ''
    if (isSingleTerm(text)) return text.startsWith('-') ? text.slice(1) : `-${text}`
    if (text.startsWith('-') && isWrappedGroup(text.slice(1))) return text.slice(1)
    return isWrappedGroup(text) ? `-${text}` : `-(${text})`
  }

  function notAnd(...queryParts: (string | null | undefined)[]): string {
    return not(and(...queryParts))
  }

  function notOr(...queryParts: (string | null | undefined)[]): string {
    return not(or(...queryParts))
  }

  return {
    exists,
    notExists,
    isEmpty,
    isNotEmpty,
    equals,
    notEquals,
    inRange,
    notInRange,
    between,
    like,
    notLike,
    startsWith,
    notStartsWith,
    endsWith,
    notEndsWith,
    inClause,
    notInClause,
    containsAll,
    byId,
    byIds,
    isTrue,
    isFalse,
    arrayContains,
    hasItems,
    onDay,
    notOnDay,
    and,
    or,
    not,
    notAnd,
    notOr,
  }
}
