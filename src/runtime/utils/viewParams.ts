// The parameters of a declared view (server 2.10, `POST …/views/{name}` with `{ params }`): one JSON object, Extended JSON
// allowed (`{ "$date": … }`, `{ "$oid": … }`), validated by the server against the view's schema (400 code 4010 with
// `issues`). The declaration does not answer that schema, so the user writes the object. Pure: no Nuxt/Vue imports.
import { parseJsonKeepingLongs } from './bigIntJson'

/** The longest parameter text sent (a view's parameters are a few values, not documents). */
export const MAX_VIEW_PARAMS_LENGTH = 20_000

export type ViewParamsResult
  = | { ok: true, params: Record<string, unknown> }
    | { ok: false, reason: 'json' | 'object' | 'tooLong' }

/** The parameters out of the editor's text: empty text is `{}`, anything but one object is refused. Longs stay exact. */
export function parseViewParams(text: string): ViewParamsResult {
  const trimmed = text.trim()
  if (trimmed === '') return { ok: true, params: {} }
  if (trimmed.length > MAX_VIEW_PARAMS_LENGTH) return { ok: false, reason: 'tooLong' }
  let value: unknown
  try {
    value = parseJsonKeepingLongs(trimmed)
  }
  catch {
    return { ok: false, reason: 'json' }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, reason: 'object' }
  return { ok: true, params: value as Record<string, unknown> }
}
