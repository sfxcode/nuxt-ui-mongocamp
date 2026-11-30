import { describe, expect, it } from 'vitest'
import { normalizeDeclaration } from '../src/runtime/utils/declaration'
import { applyChanges, rebaseChanges } from '../src/runtime/utils/versionConflict'
import { readServerError } from '../src/runtime/utils/serverError'

const declaration = normalizeDeclaration({
  name: 'orders',
  systemFields: ['createdAt', 'updatedAt', '_v'],
  protectedFields: [],
  timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
  versioned: { mode: 'counter', field: '_v', required: true },
})

// the edit reads canonically, the 409's `current` is relaxed (brain/project/mongocamp-server-2-3-behaviours.md)
const original = {
  _id: { $oid: 'a'.repeat(24) },
  name: 'Ann',
  qty: { $numberInt: '1' },
  big: { $numberLong: '9007199254740993' },
  at: { $date: { $numberLong: '1796059465354' } },
  tags: ['a'],
  address: { city: 'Paris', zip: '75001' },
  updatedAt: { $date: { $numberLong: '1796059465354' } },
  _v: { $numberInt: '0' },
}
const relaxedSame = {
  _id: { $oid: 'a'.repeat(24) },
  name: 'Ann',
  qty: 1,
  big: { $numberLong: '9007199254740993' },
  at: { $date: '2026-11-30T17:24:25.354Z' },
  tags: ['a'],
  address: { city: 'Paris', zip: '75001' },
  updatedAt: { $date: '2026-11-30T17:30:00.000Z' },
  _v: 1,
}

describe('rebaseChanges', () => {
  it('sees no change of the other side where only the Extended JSON form and server-owned fields differ', () => {
    const result = rebaseChanges(original, { ...original, name: 'Anna' }, relaxedSame, declaration)
    expect(result).toEqual({ changes: { set: { name: 'Anna' }, unset: [] }, conflicts: [], theirs: [] })
  })

  it('applies disjoint edits without conflict', () => {
    const current = { ...relaxedSame, qty: 5, address: { city: 'Lyon', zip: '75001' } }
    const result = rebaseChanges(original, { ...original, name: 'Anna', address: { city: 'Paris', zip: '69001' } }, current, declaration)
    expect(result?.changes.set).toEqual({ 'name': 'Anna', 'address.zip': '69001' })
    expect(result?.conflicts).toEqual([])
    expect(result?.theirs.sort()).toEqual(['address.city', 'qty'])
  })

  it('flags a field both sides changed, and a field I removed that they changed', () => {
    const current = { ...relaxedSame, name: 'Annie', tags: ['a', 'b'] }
    const { tags: _tags, ...withoutTags } = original
    const result = rebaseChanges(original, { ...withoutTags, name: 'Anna' }, current, declaration)
    expect(result?.changes).toEqual({ set: { name: 'Anna' }, unset: ['tags'] })
    expect(result?.conflicts).toEqual(['name', 'tags'])
  })

  it('treats arrays as whole values and a path inside a changed object as overlapping', () => {
    const current = { ...relaxedSame, address: 'moved away' }
    const result = rebaseChanges(original, { ...original, tags: ['a', 'c'], address: { city: 'Nice', zip: '75001' } }, current, declaration)
    expect(result?.changes.set).toEqual({ 'tags': ['a', 'c'], 'address.city': 'Nice' })
    expect(result?.conflicts).toEqual(['address.city'])
  })

  it('never reports server-owned fields, and keeps a long exact', () => {
    const current = { ...relaxedSame, big: { $numberLong: '9007199254740995' } }
    const result = rebaseChanges(original, { ...original, big: { $numberLong: '9007199254740997' }, _v: 7 }, current, declaration)
    expect(result?.changes.set).toEqual({ big: { $numberLong: '9007199254740997' } })
    expect(result?.conflicts).toEqual(['big'])
  })

  it('is null when a difference cannot be a partial update', () => {
    expect(rebaseChanges(original, { ...original, 'a.b': 1 }, relaxedSame, declaration)).toBeNull()
  })
})

describe('applyChanges', () => {
  it('writes set paths (creating parents) and removes unset ones, without touching the input', () => {
    const stored = { name: 'Ann', address: { city: 'Paris', zip: '1' }, tags: ['a'] }
    const result = applyChanges(stored, { set: { 'name': 'Anna', 'address.zip': '2', 'meta.x': 1 }, unset: ['tags', 'address.city', 'missing.path'] })
    expect(result).toEqual({ name: 'Anna', address: { zip: '2' }, meta: { x: 1 } })
    expect(stored).toEqual({ name: 'Ann', address: { city: 'Paris', zip: '1' }, tags: ['a'] })
  })

  it('returns a copy for no changes', () => {
    const stored = { name: 'Ann' }
    const result = applyChanges(stored, { set: {}, unset: [] })
    expect(result).toEqual(stored)
    expect(result).not.toBe(stored)
  })
})

describe('readServerError — current of a version conflict', () => {
  const conflict = (body: string) => Object.assign(new Error('x'), { response: new Response(body, { status: 409 }) })

  it('returns the stored document with its longs exact', async () => {
    const error = await readServerError(conflict('{"code":4092,"msg":"the document was changed in the meantime","additionalInfo":"","current":{"_id":{"$oid":"6b0db1662878bede2768ced3"},"big":9007199254740993,"_v":2}}'))
    expect(error.code).toBe(4092)
    expect(error.current).toEqual({ _id: { $oid: '6b0db1662878bede2768ced3' }, big: { $numberLong: '9007199254740993' }, _v: 2 })
  })

  it('has no current for any other error or a garbled one', async () => {
    expect((await readServerError(conflict('{"code":4092,"msg":"x","current":[1]}'))).current).toBeUndefined()
    expect((await readServerError(conflict('{"code":-1,"msg":"x"}'))).current).toBeUndefined()
  })
})
