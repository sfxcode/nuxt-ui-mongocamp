import { describe, expect, it } from 'vitest'
import { normalizeDeclaration } from '../src/runtime/utils/declaration'
import { collapseRefs, collectionDataLink, fileInfoOf, idsFilter, isExpandedFile, pickerOption, pickerQuery, referencesTo, refFilter, refLabel, refState, readableRefs } from '../src/runtime/utils/references'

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

describe('pickerQuery', () => {
  it('searches every label field for the text, escaped, and the id start when the text is hex', () => {
    expect(pickerQuery('lin')).toBe('(name:*lin* OR title:*lin* OR label:*lin* OR email:*lin*)')
    // `ada` is hex too: it also finds ids that start with it
    expect(pickerQuery('ada')).toBe('(name:*ada* OR title:*ada* OR label:*ada* OR email:*ada* OR _id:ada*)')
    expect(pickerQuery('  Grace H ')).toBe('(name:*Grace\\ H* OR title:*Grace\\ H* OR label:*Grace\\ H* OR email:*Grace\\ H*)')
    expect(pickerQuery('a:b')).toContain('name:*a\\:b*')
    expect(pickerQuery('6B0D')).toBe('(name:*6B0D* OR title:*6B0D* OR label:*6B0D* OR email:*6B0D* OR _id:6b0d*)')
    expect(pickerQuery('   ')).toBe('')
  })
})

describe('refFilter / idsFilter', () => {
  const a = '6b0dfe9486b3e443811024ef'
  const b = '6b0dfe9486b3e443811024f0'
  it('writes one id plain and several as an OR group, deduplicated and lower case', () => {
    expect(refFilter('customerId', [a])).toBe(`customerId:${a}`)
    expect(refFilter('customerId', [a, b, a.toUpperCase()])).toBe(`customerId:(${a} OR ${b})`)
    expect(idsFilter([a, b])).toBe(`_id:(${a} OR ${b})`)
  })

  it('refuses no id and an id that is not 24 hex — an empty filter would match everything', () => {
    expect(() => refFilter('customerId', [])).toThrow(TypeError)
    expect(() => refFilter('customerId', ['abc'])).toThrow(TypeError)
  })
})

describe('pickerOption / referencesTo', () => {
  it('names an option by its label with the id as hint, or by the id alone', () => {
    expect(pickerOption(ADA)).toEqual({ value: '6b0dbde0aa1e98e7be9d12ef', label: 'Ada', description: '6b0dbde0aa1e98e7be9d12ef' })
    expect(pickerOption({ _id: { $oid: 'b'.repeat(24) } })).toEqual({ value: 'b'.repeat(24), label: 'b'.repeat(24) })
    expect(pickerOption({ name: 'no id' })).toBeNull()
  })

  it('lists the referencing fields of a declaration, none without one', () => {
    const customers = normalizeDeclaration({ name: 'customers', referencedBy: [{ collection: 'orders', field: 'customerId', many: false }] })
    expect(referencesTo(customers)).toEqual([{ collection: 'orders', field: 'customerId', many: false }])
    expect(referencesTo(null)).toEqual([])
  })
})

describe('collectionDataLink', () => {
  it('links the data page of a collection, with the filter encoded; none when the URL would be too long', () => {
    expect(collectionDataLink('/secured/admin/collections', 'orders')).toBe('/secured/admin/collections/orders/data')
    expect(collectionDataLink('/x', 'a b', 'customerId:6b0dfe9486b3e443811024ef')).toBe('/x/a%20b/data?filter=customerId%3A6b0dfe9486b3e443811024ef')
    expect(collectionDataLink('/x', 'orders', `name:${'a'.repeat(7000)}`)).toBeUndefined()
  })
})

describe('readableRefs', () => {
  const refs = [
    { field: 'customerId', collection: 'customers', many: false },
    { field: 'tagIds', collection: 'tags', many: true },
    { field: 'ownerId', collection: 'users', many: false, database: 'other' },
    { field: 'regionId', collection: 'regions', many: false, database: 'shop' },
  ]
  const canRead = (collection: string) => collection !== 'tags'

  it('keeps the references whose target the user may read, in this database', () => {
    expect(readableRefs(refs, canRead, 'shop').map(ref => ref.field)).toEqual(['customerId', 'regionId'])
  })

  it('takes nothing from a missing declaration', () => {
    expect(readableRefs(undefined, canRead, 'shop')).toEqual([])
  })
})

describe('file references (server 2.11)', () => {
  const FILE = { _id: 'b'.repeat(24), filename: 'dot.png', length: 70, chunkSize: 261120, uploadDate: { $string: '2026-12-03T20:48:53.559Z' }, metadata: { alt: 'x' }, link: '/files/signed/t' }

  it('recognises an expanded file and maps it to the file API shape', () => {
    expect(isExpandedFile(FILE)).toBe(true)
    expect(isExpandedFile({ _id: { $oid: 'b'.repeat(24) }, name: 'Ada' })).toBe(false)
    expect(fileInfoOf(FILE)).toEqual({ id: 'b'.repeat(24), filename: 'dot.png', length: 70, chunkSize: 261120, uploadDate: new Date('2026-12-03T20:48:53.559Z'), metadata: { alt: 'x' } })
    expect(fileInfoOf({ $oid: 'b'.repeat(24) })).toBeUndefined()
  })

  it('collapses an expanded file back to its ObjectId', () => {
    expect(collapseRefs({ avatarId: FILE, photos: [FILE, null] }, ['avatarId', 'photos'])).toEqual({ avatarId: { $oid: 'b'.repeat(24) }, photos: [{ $oid: 'b'.repeat(24) }, null] })
  })
})
