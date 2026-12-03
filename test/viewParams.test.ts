import { describe, expect, it } from 'vitest'
import { MAX_VIEW_PARAMS_LENGTH, parseViewParams } from '../src/runtime/utils/viewParams'

describe('parseViewParams (server 2.10 views)', () => {
  it('takes one object, Extended JSON as written; empty text is no parameters', () => {
    expect(parseViewParams(' { "status": "open", "from": { "$date": "2026-01-01T00:00:00Z" } } ')).toEqual({ ok: true, params: { status: 'open', from: { $date: '2026-01-01T00:00:00Z' } } })
    expect(parseViewParams('   ')).toEqual({ ok: true, params: {} })
  })

  it('keeps an integer beyond 2^53 exact', () => {
    const parsed = parseViewParams('{ "id": 9007199254740993 }')
    expect(parsed.ok && JSON.stringify(parsed.params)).toContain('9007199254740993')
  })

  it('refuses broken JSON, anything but one object, and too much text', () => {
    expect(parseViewParams('{ status: open }')).toEqual({ ok: false, reason: 'json' })
    expect(parseViewParams('[1]')).toEqual({ ok: false, reason: 'object' })
    expect(parseViewParams('"open"')).toEqual({ ok: false, reason: 'object' })
    expect(parseViewParams('null')).toEqual({ ok: false, reason: 'object' })
    expect(parseViewParams(`{ "a": "${'x'.repeat(MAX_VIEW_PARAMS_LENGTH)}" }`)).toEqual({ ok: false, reason: 'tooLong' })
  })
})
