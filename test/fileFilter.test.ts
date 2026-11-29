import { describe, expect, it } from 'vitest'
import { escapeRegex, filenameFilter } from '../src/runtime/utils/fileFilter'

describe('filenameFilter', () => {
  it('is a MongoDB query (JSON text), never Lucene, matching the name case-insensitively', () => {
    expect(JSON.parse(filenameFilter('png')!)).toEqual({ filename: { $regex: 'png', $options: 'i' } })
  })

  it('matches the typed text literally: regex characters are escaped', () => {
    expect(JSON.parse(filenameFilter('a.png')!).filename.$regex).toBe('a\\.png')
    expect(JSON.parse(filenameFilter('(1)*')!).filename.$regex).toBe('\\(1\\)\\*')
    expect(new RegExp(escapeRegex('a+b?[c]^$|\\')).test('a+b?[c]^$|\\')).toBe(true)
  })

  it('can match case exactly, and is no filter for a blank term', () => {
    expect(JSON.parse(filenameFilter('PNG', true)!)).toEqual({ filename: { $regex: 'PNG' } })
    expect(filenameFilter('  ')).toBeUndefined()
  })
})
