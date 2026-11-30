import { describe, expect, it } from 'vitest'
import { collapseRefs, refLabel, refState } from '../src/runtime/utils/references'

// recorded from server 2.5.0 with expand=customerId,tagIds (2026-11-30)
const ADA = { _id: { $oid: '6b0dbde0aa1e98e7be9d12ef' }, name: 'Ada', email: 'ada@example.com', big: { $numberLong: '9007199254740993' } }

describe('refState', () => {
  it('tells an expanded document, an id, an unreadable reference and anything else apart', () => {
    expect(refState(ADA)).toBe('expanded')
    expect(refState({ $oid: 'a'.repeat(24) })).toBe('id')
    expect(refState(null)).toBe('unreadable')
    expect(refState('x')).toBe('other')
    expect(refState({ name: 'no id' })).toBe('other')
    expect(refState([ADA])).toBe('other')
  })
})

describe('refLabel', () => {
  it('names a document by name, title, label or email, else by its id', () => {
    expect(refLabel(ADA)).toBe('Ada')
    expect(refLabel({ _id: { $oid: 'b'.repeat(24) }, title: 'Report' })).toBe('Report')
    expect(refLabel({ _id: { $oid: 'b'.repeat(24) }, name: '  ', email: 'x@y' })).toBe('x@y')
    expect(refLabel({ _id: { $oid: 'b'.repeat(24) } })).toBe('b'.repeat(24))
    expect(refLabel({ _id: 42 })).toBe('42')
    expect(refLabel({})).toBe('?')
  })
})

describe('collapseRefs', () => {
  it('writes expanded references back as their ids, arrays too, and leaves everything else alone', () => {
    const row = { _id: { $oid: 'o'.repeat(24) }, name: 'o1', customerId: ADA, tagIds: [{ _id: { $oid: 't'.repeat(24) }, name: 'red' }, { $oid: 'u'.repeat(24) }], other: { _id: 1, x: 2 } }
    const collapsed = collapseRefs(row, ['customerId', 'tagIds'])
    expect(collapsed).toEqual({ ...row, customerId: { $oid: '6b0dbde0aa1e98e7be9d12ef' }, tagIds: [{ $oid: 't'.repeat(24) }, { $oid: 'u'.repeat(24) }] })
    expect(row.customerId).toBe(ADA)
  })

  it('keeps an unreadable reference null and returns the row itself without fields', () => {
    expect(collapseRefs({ customerId: null }, ['customerId'])).toEqual({ customerId: null })
    const row = { a: 1 }
    expect(collapseRefs(row, [])).toBe(row)
    expect(collapseRefs(row, ['missing'])).toEqual({ a: 1 })
  })
})
