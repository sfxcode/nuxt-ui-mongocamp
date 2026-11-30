// Counts the elements of a top-level JSON array while its bytes stream past, without parsing or holding anything: the
// structural characters of JSON are ASCII, so a byte of a multi-byte UTF-8 character can never be taken for one. Used for
// the JSON export, which has no end marker that would say how many documents it holds. Pure: no Nuxt/Vue imports.

export interface JsonArrayCounter {
  push: (chunk: Uint8Array) => void
  /** Elements started so far at the top level of the array. */
  readonly count: number
}

const QUOTE = 34
const BACKSLASH = 92
const COMMA = 44
const OPEN = new Set([91, 123]) // [ {
const CLOSE = new Set([93, 125]) // ] }
const WHITESPACE = new Set([32, 9, 10, 13])

export function createJsonArrayCounter(): JsonArrayCounter {
  let depth = 0
  let inString = false
  let escaped = false
  // after the opening `[` or a top-level `,`: the next value starts an element
  let expectValue = false
  let count = 0

  function startValue() {
    if (depth === 1 && expectValue) {
      count++
      expectValue = false
    }
  }

  return {
    push(chunk) {
      for (const byte of chunk) {
        if (inString) {
          if (escaped) escaped = false
          else if (byte === BACKSLASH) escaped = true
          else if (byte === QUOTE) inString = false
          continue
        }
        if (WHITESPACE.has(byte)) continue
        if (byte === QUOTE) {
          startValue()
          inString = true
        }
        else if (OPEN.has(byte)) {
          startValue()
          depth++
          if (depth === 1) expectValue = true
        }
        else if (CLOSE.has(byte)) {
          depth = Math.max(0, depth - 1)
        }
        else if (byte === COMMA) {
          if (depth === 1) expectValue = true
        }
        else {
          startValue()
        }
      }
    },
    get count() {
      return count
    },
  }
}
