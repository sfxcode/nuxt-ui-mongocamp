import { describe, expect, it } from 'vitest'
import { idOf, isStringWrapper, isTextValue, leafWrapperText } from '../src/runtime/utils/relaxedValues'

describe('idOf', () => {
  it('reads every id shape of a relaxed read', () => {
    expect(idOf({ $oid: '64b000000000000000000001' })).toBe('64b000000000000000000001')
    expect(idOf('plain-string-id')).toBe('plain-string-id')
    expect(idOf(7)).toBe('7')
    expect(idOf({ $numberLong: '9007199254740993' })).toBe('9007199254740993')
    expect(idOf({ $string: '2024-06-15T12:00:00Z' })).toBe('2024-06-15T12:00:00Z')
  })

  it('gives undefined for ids without a text form', () => {
    expect(idOf({ a: 1 })).toBeUndefined()
    expect(idOf({ $binary: { base64: 'AA==', subType: '04' } })).toBeUndefined()
    expect(idOf({ $oid: 'x', other: 1 })).toBeUndefined()
    expect(idOf(null)).toBeUndefined()
    expect(idOf(Number.NaN)).toBeUndefined()
  })
})

describe('isStringWrapper / isTextValue', () => {
  it('recognises text in both forms', () => {
    expect(isStringWrapper({ $string: '2024-06-15T12:00:00Z' })).toBe(true)
    expect(isTextValue({ $string: 'x' })).toBe(true)
    expect(isTextValue('x')).toBe(true)
  })

  it('refuses everything else', () => {
    expect(isStringWrapper({ $string: 1 })).toBe(false)
    expect(isStringWrapper({ $string: 'x', b: 1 })).toBe(false)
    expect(isTextValue({ $date: '2024-06-15T12:00:00Z' })).toBe(false)
    expect(isTextValue(3)).toBe(false)
  })
})

describe('leafWrapperText', () => {
  it('writes a short text for wrappers without a plain value', () => {
    expect(leafWrapperText({ $binary: { base64: 'AAECAwQFBgcICQoL', subType: '00' } })).toBe('Binary(00, 12 bytes)')
    expect(leafWrapperText({ $binary: { base64: 'AA==', subType: '04' } })).toBe('Binary(04, 1 bytes)')
    expect(leafWrapperText({ $regularExpression: { pattern: 'a.c', options: 'i' } })).toBe('/a.c/i')
    expect(leafWrapperText({ $timestamp: { t: 1700000000, i: 1 } })).toBe('Timestamp(1700000000, 1)')
    expect(leafWrapperText({ $minKey: 1 })).toBe('MinKey')
    expect(leafWrapperText({ $maxKey: 1 })).toBe('MaxKey')
    expect(leafWrapperText({ $uuid: 'f81d4fae-7dec-11d0-a765-00a0c91e6bf6' })).toBe('UUID(f81d4fae-7dec-11d0-a765-00a0c91e6bf6)')
    expect(leafWrapperText({ $string: '2024-06-15T12:00:00Z' })).toBe('2024-06-15T12:00:00Z')
  })

  it('leaves dates, numbers, ids and plain objects to their own code', () => {
    expect(leafWrapperText({ $date: '2024-06-15T12:00:00Z' })).toBeUndefined()
    expect(leafWrapperText({ $numberDecimal: '10.25' })).toBeUndefined()
    expect(leafWrapperText({ $oid: '64b000000000000000000001' })).toBeUndefined()
    expect(leafWrapperText({ a: 1 })).toBeUndefined()
    expect(leafWrapperText('x')).toBeUndefined()
  })
})
