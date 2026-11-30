import { describe, expect, it } from 'vitest'
import { emptyGroupsToNull, fieldsInNullGroups, nullGroupsToObjects } from '../src/runtime/utils/editFormNulls'

// test_cart in the playground: some carts have a shipping address, others `null` — the form makes the field a group
const SAMPLES = [
  { status: 'active', shippingAddress: null, items: [] },
  { status: 'paid', shippingAddress: { street: 'Main St 1', city: 'Berlin', geo: { lat: 1, lng: 2 } }, items: [] },
]

describe('nullGroupsToObjects', () => {
  it('starts a null as an empty object where another row has an object, nested too, and names the paths', () => {
    const doc = { status: 'active', shippingAddress: null, note: null, items: [] }
    const { form, paths } = nullGroupsToObjects(doc, SAMPLES)
    expect(form).toEqual({ status: 'active', shippingAddress: {}, note: null, items: [] })
    expect(paths).toEqual([['shippingAddress']])
    expect(doc.shippingAddress).toBeNull()

    const nested = nullGroupsToObjects({ shippingAddress: { street: 'x', geo: null } }, SAMPLES)
    expect(nested.form).toEqual({ shippingAddress: { street: 'x', geo: {} } })
    expect(nested.paths).toEqual([['shippingAddress', 'geo']])
  })

  it('changes nothing without an object in the samples (arrays and dates are no groups)', () => {
    const doc = { a: null, b: null, c: null }
    expect(nullGroupsToObjects(doc, [{ a: [1], b: new Date(0), c: 'x' }])).toEqual({ form: doc, paths: [] })
  })
})

describe('emptyGroupsToNull', () => {
  it('writes a group left empty back as null and keeps a filled one', () => {
    const paths = [['shippingAddress'], ['other', 'geo']]
    expect(emptyGroupsToNull({ shippingAddress: { street: undefined, city: '', geo: { lat: undefined } }, other: { geo: {} } }, paths))
      .toEqual({ shippingAddress: null, other: { geo: null } })
    const filled = { shippingAddress: { street: 'Main St 2' } }
    expect(emptyGroupsToNull(filled, paths)).toEqual(filled)
  })

  it('leaves the form alone without paths, and a path the form no longer has', () => {
    const value = { a: 1 }
    expect(emptyGroupsToNull(value, [])).toBe(value)
    expect(emptyGroupsToNull(value, [['shippingAddress']])).toEqual({ a: 1 })
  })
})

describe('fieldsInNullGroups', () => {
  it('names every field under the null groups as the form paths them, nested groups included', () => {
    expect(fieldsInNullGroups([['shippingAddress']], SAMPLES)).toEqual(['shippingAddress.street', 'shippingAddress.city', 'shippingAddress.geo.lat', 'shippingAddress.geo.lng'])
    expect(fieldsInNullGroups([['shippingAddress', 'geo']], SAMPLES)).toEqual(['shippingAddress.geo.lat', 'shippingAddress.geo.lng'])
    expect(fieldsInNullGroups([], SAMPLES)).toEqual([])
  })
})
