import { describe, expect, it } from 'vitest'
import { effectiveRowsPerPage, sizesUnderCap } from '../src/runtime/utils/pagingHeaders'

const headers = (value: string | null) => ({ get: (name: string) => (name === 'x-pagination-rows-per-page' ? value : null) })

describe('effectiveRowsPerPage', () => {
  it('reads the rows per page the server used', () => {
    expect(effectiveRowsPerPage(headers('2'), 10)).toBe(2)
    expect(effectiveRowsPerPage(headers('10'), 10)).toBe(10)
  })

  it('falls back to what was asked for when the header is missing or garbage', () => {
    expect(effectiveRowsPerPage(headers(null), 20)).toBe(20)
    expect(effectiveRowsPerPage(headers(''), 20)).toBe(20)
    expect(effectiveRowsPerPage(headers('abc'), 20)).toBe(20)
    expect(effectiveRowsPerPage(headers('0'), 20)).toBe(20)
    expect(effectiveRowsPerPage(headers('2.5'), 20)).toBe(20)
    expect(effectiveRowsPerPage(undefined, 20)).toBe(20)
  })
})

describe('sizesUnderCap', () => {
  it('keeps the sizes up to the cap and adds the cap itself', () => {
    expect(sizesUnderCap([10, 20, 50, 100], 50)).toEqual([10, 20, 50])
    expect(sizesUnderCap([10, 20, 50, 100], 30)).toEqual([10, 20, 30])
    expect(sizesUnderCap([10, 20], 5)).toEqual([5])
    expect(sizesUnderCap([10, 20], null)).toEqual([10, 20])
  })
})
