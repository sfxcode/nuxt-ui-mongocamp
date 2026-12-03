import { describe, expect, it } from 'vitest'
import {
  activeSearch, addSort, describeQuery, emptyQueryState, formatSortEntry, fromSavedQuery, isEmptyQuery, MAX_SORT_ENTRIES,
  parseSortEntry, removeSort, setSortField, toggleExpand, toggleProjectionField, toggleSortDirection, toSavedQuery,
  usableExpand, usableProjection,
} from '../src/runtime/utils/queryState'
import type { QueryState } from '../src/runtime/utils/queryState'

const group = { match: 'all' as const, conditions: [{ id: 'c1', field: 'name', operator: 'equals' as const, value: 'Alice' }] }
const types = { name: 'string' } as const

describe('state ⇄ saved query', () => {
  it('an empty state is empty and saves as an empty query', () => {
    expect(isEmptyQuery(emptyQueryState())).toBe(true)
    expect(toSavedQuery(emptyQueryState())).toEqual({})
  })

  it('saves only what is set and restores the same state', () => {
    const state: QueryState = { filterGroup: group, lucene: 'name:"Alice"', sort: ['-age'], projection: ['name'], matchCase: false }
    const saved = toSavedQuery(state)
    expect(saved).toEqual({ filterGroup: group, lucene: 'name:"Alice"', sort: ['-age'], projection: ['name'] })
    expect(fromSavedQuery(saved, types)).toEqual(state)
  })

  it('builds a restored group again, so the string matches the current field types', () => {
    const restored = fromSavedQuery({ filterGroup: group, lucene: 'stale' }, types)
    expect(restored.lucene).toBe('name:"Alice"')
  })

  it('keeps the string of a query saved without a group, and copies instead of sharing', () => {
    const restored = fromSavedQuery({ lucene: 'a:1', sort: ['x'] }, types)
    expect(restored).toEqual({ filterGroup: { match: 'all', conditions: [] }, lucene: 'a:1', sort: ['x'], projection: [], matchCase: false })
    const source = { filterGroup: group, sort: ['x'] }
    const copy = fromSavedQuery(source, types)
    copy.sort.push('y')
    copy.filterGroup.conditions[0]!.value = 'changed'
    expect(source.sort).toEqual(['x'])
    expect(group.conditions[0]!.value).toBe('Alice')
  })
})

describe('match case', () => {
  it('is saved with a filter and restored', () => {
    const state: QueryState = { filterGroup: { match: 'all', conditions: [] }, lucene: 'name:Ali*', sort: [], projection: [], matchCase: true }
    const saved = toSavedQuery(state)
    expect(saved).toEqual({ lucene: 'name:Ali*', matchCase: true })
    expect(fromSavedQuery(saved, types).matchCase).toBe(true)
  })

  it('is not kept without a filter, and is no query on its own', () => {
    const state: QueryState = { ...emptyQueryState(), sort: ['a'], matchCase: true }
    expect(toSavedQuery(state)).toEqual({ sort: ['a'] })
    expect(isEmptyQuery({ ...emptyQueryState(), matchCase: true })).toBe(true)
  })
})

describe('sort helpers', () => {
  it('parses and formats entries', () => {
    expect(parseSortEntry('-a')).toEqual({ field: 'a', desc: true })
    expect(parseSortEntry('a')).toEqual({ field: 'a', desc: false })
    expect(formatSortEntry('a', true)).toBe('-a')
  })

  it('adds, toggles, renames and removes, keeping a field unique and the count bounded', () => {
    expect(addSort([], 'a')).toEqual(['a'])
    expect(addSort(['a'], 'a')).toEqual(['a'])
    expect(addSort(Array.from({ length: MAX_SORT_ENTRIES }, (_, i) => `f${i}`), 'z')).toHaveLength(MAX_SORT_ENTRIES)
    expect(toggleSortDirection(['a', 'b'], 1)).toEqual(['a', '-b'])
    expect(toggleSortDirection(['a', '-b'], 1)).toEqual(['a', 'b'])
    expect(setSortField(['-a', 'b'], 0, 'c')).toEqual(['-c', 'b'])
    expect(setSortField(['a', 'b'], 0, 'b')).toEqual(['a', 'b'])
    expect(removeSort(['a', 'b'], 0)).toEqual(['b'])
  })
})

describe('projection helpers', () => {
  const all = ['a', 'b', 'c']

  it('an untick from "all" selects the rest, in field order', () => {
    expect(toggleProjectionField([], 'b', all)).toEqual(['a', 'c'])
  })

  it('ticking everything again goes back to empty (= all)', () => {
    expect(toggleProjectionField(['a', 'c'], 'b', all)).toEqual([])
  })

  it('never ends with no field', () => {
    expect(toggleProjectionField(['a'], 'a', all)).toEqual(['a'])
  })

  it('keeps only fields the collection has', () => {
    expect(usableProjection(['a', 'zzz'], all)).toEqual(['a'])
    expect(usableProjection(['a', 'b', 'c'], all)).toEqual([])
    expect(usableProjection(['zzz'], all)).toEqual([])
  })
})

describe('describeQuery', () => {
  const labels = { filter: 'Filter', sort: 'Sort', fields: 'Fields' }

  it('summarises filter, sort and fields', () => {
    expect(describeQuery({ lucene: 'a:1', sort: ['-x', 'y'], projection: ['a', 'b'] }, labels)).toBe('Filter: a:1 · Sort: x ↓, y ↑ · Fields: 2')
  })

  it('builds the filter of a saved group and shortens a long string', () => {
    expect(describeQuery({ filterGroup: group }, labels, types)).toBe('Filter: name:"Alice"')
    expect(describeQuery({ lucene: 'x'.repeat(100) }, labels)).toContain('…')
    expect(describeQuery({}, labels)).toBe('')
  })
})

describe('expand (server 2.4 references)', () => {
  const REFS = ['customerId', 'tagIds', 'a', 'b', 'c', 'd']

  it('keeps declared references only, in declaration order, at most 5, none the projection leaves out', () => {
    expect(usableExpand(['tagIds', 'customerId', 'name'], REFS)).toEqual(['customerId', 'tagIds'])
    expect(usableExpand(REFS, REFS)).toEqual(['customerId', 'tagIds', 'a', 'b', 'c'])
    expect(usableExpand(['customerId', 'tagIds'], REFS, ['name', 'tagIds'])).toEqual(['tagIds'])
    expect(usableExpand(undefined, REFS)).toEqual([])
    expect(usableExpand(['customerId'], [])).toEqual([])
  })

  it('toggles one reference, never beyond 5', () => {
    expect(toggleExpand(undefined, 'a')).toEqual(['a'])
    expect(toggleExpand(['a', 'b'], 'a')).toEqual(['b'])
    expect(toggleExpand(['a', 'b', 'c', 'd', 'e'], 'f')).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('is part of a saved query and comes back from one; on its own it is a query worth keeping', () => {
    const state = { ...emptyQueryState(), expand: ['customerId'] }
    expect(isEmptyQuery(state)).toBe(false)
    expect(toSavedQuery(state)).toEqual({ expand: ['customerId'] })
    expect(fromSavedQuery({ expand: ['customerId'] }, {}).expand).toEqual(['customerId'])
    expect(fromSavedQuery({ lucene: 'a:1' }, {})).not.toHaveProperty('expand')
    expect(toSavedQuery({ ...emptyQueryState(), expand: [] })).toEqual({})
  })
})

describe('full-text search q (server 2.10)', () => {
  it('activeSearch: trimmed words, nothing when empty or the collection has no search', () => {
    expect(activeSearch({ q: '  apple ' }, true)).toBe('apple')
    expect(activeSearch({ q: '   ' }, true)).toBeUndefined()
    expect(activeSearch({}, true)).toBeUndefined()
    expect(activeSearch({ q: 'apple' }, false)).toBeUndefined()
  })

  it('a search alone is a query worth keeping; it is saved, restored and described', () => {
    const state = { ...emptyQueryState(), q: ' apple ' }
    expect(isEmptyQuery(state)).toBe(false)
    expect(isEmptyQuery({ ...emptyQueryState(), q: '  ' })).toBe(true)
    expect(toSavedQuery(state)).toEqual({ q: 'apple' })
    expect(fromSavedQuery({ q: 'apple' }, {})).toMatchObject({ q: 'apple', lucene: '' })
    expect(fromSavedQuery({ lucene: 'a:1' }, {})).not.toHaveProperty('q')
    expect(describeQuery({ q: 'apple', sort: ['name'] }, { filter: 'Filter', sort: 'Sort', fields: 'Fields', search: 'Search' })).toBe('Search: apple · Sort: name ↑')
  })
})
