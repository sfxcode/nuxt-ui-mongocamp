import { describe, it, expect } from 'vitest'
import { rowsToCsv } from '../src/runtime/utils/exportRows'

describe('rowsToCsv', () => {
  it('escapes text that a spreadsheet would run as a formula, only when asked, never numbers (like EXPORT_CSV_ESCAPE_FORMULAS)', () => {
    const rows = [{ a: '=1+1', b: -5, c: '@sum', d: '+x', e: '-y', f: '\tz', g: 'plain' }]
    const keys = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    expect(rowsToCsv(rows, keys, { escapeFormulas: true })).toBe('a,b,c,d,e,f,g\r\n\'=1+1,-5,\'@sum,\'+x,\'-y,\'\tz,plain')
    expect(rowsToCsv(rows, keys)).toBe('a,b,c,d,e,f,g\r\n=1+1,-5,@sum,+x,-y,\tz,plain')
    expect(rowsToCsv([{ '=h': 1 }], ['=h'], { escapeFormulas: true })).toBe('\'=h\r\n1')
  })

  it('writes a header row and one line per row, in the requested key order', () => {
    expect(rowsToCsv([{ b: 2, a: 'x' }], ['a', 'b'])).toBe('a,b\r\nx,2')
  })

  it('quotes cells containing commas, quotes or line breaks, doubling inner quotes', () => {
    const csv = rowsToCsv([{ a: 'one, two', b: 'say "hi"', c: 'line\nbreak' }], ['a', 'b', 'c'])
    expect(csv).toBe('a,b,c\r\n"one, two","say ""hi""","line\nbreak"')
  })

  it('renders null/undefined as empty and nested values as JSON', () => {
    expect(rowsToCsv([{ a: null, b: { x: 1 }, c: [1, 2] }], ['a', 'b', 'c', 'missing']))
      .toBe('a,b,c,missing\r\n,"{""x"":1}","[1,2]",')
  })
})
