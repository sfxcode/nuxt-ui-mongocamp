import { parseJsonKeepingLongs } from '@sfxcode/nuxt-mongocamp-server/client'

// MongoCamp sends a 64-bit integer as a bare JSON number with every digit (`"big": 9007199254740993`, verified on server
// 1.6.3 with the raw response text), but the generated client reads a response with `JSON.parse`, which rounds anything
// beyond ±(2^53 − 1) to the nearest double — the table, the edit form and an export would silently show another number.
// This module reads the response text itself and keeps such an integer exact by writing it as the extended-JSON wrapper
// `{ "$numberLong": "<digits>" }`, which `unwrapExtendedJson` turns into a string and `wrapExtendedJson` back into the wrapper.

// Since server 2.6 the client entry of the dependency ships the same parser (identical output, checked 2026-12-01 in plan 33);
// this module re-exports it, so there is one implementation.
export { parseJsonKeepingLongs }

/**
 * The parsed body of an API response with large integers kept exact. Reads the text of a clone of the raw response, so
 * the generated client's own `value()` still works; falls back to `value()` when there is no readable raw response
 * (or the text is not JSON), which is also what a test double without a body gets.
 */
export async function readJsonKeepingLongs<T = unknown>(response: { raw?: Response, value: () => Promise<unknown> }): Promise<T> {
  const raw = response.raw
  if (raw && typeof raw.clone === 'function') {
    try {
      return parseJsonKeepingLongs(await raw.clone().text()) as T
    }
    catch {
      // not readable as JSON here — let the client's own reading decide
    }
  }
  return await response.value() as T
}
