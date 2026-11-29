import { describe, expect, it } from 'vitest'
import { caseInsensitiveFlag, filterCallOptions } from '../src/runtime/utils/caseInsensitive'

describe('caseInsensitiveFlag', () => {
  it('asks for a case-insensitive match of every wildcard filter unless the case should match', () => {
    expect(caseInsensitiveFlag('name:*ali*')).toBe(true)
    expect(caseInsensitiveFlag('(name:Ali* OR city:?erlin)')).toBe(true)
    expect(caseInsensitiveFlag('name:*ali*', true)).toBeUndefined()
  })

  it('sends nothing for exact filters, escaped wildcards or no filter, so indexes stay usable', () => {
    expect(caseInsensitiveFlag('name:"Alice"')).toBeUndefined()
    expect(caseInsensitiveFlag('n:[1 TO 5]')).toBeUndefined()
    expect(caseInsensitiveFlag('name:a\\*b')).toBeUndefined()
    expect(caseInsensitiveFlag(undefined)).toBeUndefined()
    expect(caseInsensitiveFlag('')).toBeUndefined()
  })
})

describe('filterCallOptions', () => {
  it('takes the old positional signal and the options object', () => {
    const signal = new AbortController().signal
    expect(filterCallOptions(signal)).toEqual({ signal })
    expect(filterCallOptions({ filterCaseInsensitive: true })).toEqual({ filterCaseInsensitive: true })
    expect(filterCallOptions(undefined)).toEqual({})
  })
})
