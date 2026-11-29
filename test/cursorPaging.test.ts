import { describe, expect, it } from 'vitest'
import { cursorFor, emptyCursorMemory, rememberNext, stableSort } from '../src/runtime/utils/cursorPaging'

describe('stableSort', () => {
  it('ends every sort with _id, so cursor and page-number pages list the same order', () => {
    expect(stableSort(undefined)).toEqual(['_id'])
    expect(stableSort([])).toEqual(['_id'])
    expect(stableSort(['name', '-age'])).toEqual(['name', '-age', '_id'])
  })

  it('leaves a sort that already has _id alone', () => {
    expect(stableSort(['-_id'])).toEqual(['-_id'])
    expect(stableSort(['name', '_id'])).toEqual(['name', '_id'])
  })
})

describe('cursor memory', () => {
  it('loads page 1 by cursor always, and a later page only once its cursor was handed out', () => {
    let memory = emptyCursorMemory()
    expect(cursorFor(memory, 'k', 1)).toBe('')
    expect(cursorFor(memory, 'k', 2)).toBeUndefined()

    memory = rememberNext(memory, 'k', 1, 'c2')
    memory = rememberNext(memory, 'k', 2, 'c3')
    expect(cursorFor(memory, 'k', 2)).toBe('c2')
    expect(cursorFor(memory, 'k', 3)).toBe('c3')
    expect(cursorFor(memory, 'k', 4)).toBeUndefined()
  })

  it('forgets everything for another list, and what lay beyond a page that has no next any more', () => {
    let memory = rememberNext(rememberNext(emptyCursorMemory(), 'k', 1, 'c2'), 'k', 2, 'c3')
    expect(cursorFor(memory, 'other', 2)).toBeUndefined()

    memory = rememberNext(memory, 'k', 2, undefined)
    expect(cursorFor(memory, 'k', 3)).toBeUndefined()
    expect(cursorFor(memory, 'k', 2)).toBe('c2')

    memory = rememberNext(memory, 'other', 1, 'x2')
    expect(cursorFor(memory, 'k', 2)).toBeUndefined()
    expect(cursorFor(memory, 'other', 2)).toBe('x2')
  })

  it('never changes the memory it was given', () => {
    const memory = rememberNext(emptyCursorMemory(), 'k', 1, 'c2')
    rememberNext(memory, 'k', 2, 'c3')
    expect(memory.cursors).toEqual({ 2: 'c2' })
  })
})
