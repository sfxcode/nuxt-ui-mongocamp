import { describe, expect, it } from 'vitest'
import { normalizeDeclaration } from '../src/runtime/utils/declaration'
import { declaredPartialBody, versionedReplaceBody, withoutServerOwnedChanges, withoutServerOwnedFields } from '../src/runtime/utils/declaredWrite'

const counter = normalizeDeclaration({
  name: 'c',
  systemFields: ['createdAt', 'updatedAt', '_v'],
  protectedFields: ['approved'],
  timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
  versioned: { mode: 'counter', field: '_v', required: true },
})
const stamped = normalizeDeclaration({ name: 's', systemFields: ['meta.created', 'meta.updated'], versioned: { mode: 'timestamp', field: 'meta.updated', required: true } })
const plain = normalizeDeclaration({ name: 'p', systemFields: [] })

describe('withoutServerOwnedChanges', () => {
  it('drops changes of system and protected fields and of anything inside them', () => {
    expect(withoutServerOwnedChanges({ set: { '_v': 9, 'name': 'x', 'approved': true, 'createdAt.x': 1 }, unset: ['_v', 'updatedAt', 'old'] }, counter))
      .toEqual({ set: { name: 'x' }, unset: ['old'] })
    expect(withoutServerOwnedChanges({ set: { 'meta.updated': 1, 'meta.tag': 'a' }, unset: [] }, stamped)).toEqual({ set: { 'meta.tag': 'a' }, unset: [] })
  })

  it('keeps the rest of a changed object that holds a server-owned field, and drops the unset of such an object', () => {
    expect(withoutServerOwnedChanges({ set: { meta: { updated: 1, tag: 'a' } }, unset: [] }, stamped)).toEqual({ set: { meta: { tag: 'a' } }, unset: [] })
    expect(withoutServerOwnedChanges({ set: {}, unset: ['meta'] }, stamped)).toEqual({ set: {}, unset: [] })
  })

  it('leaves a key with a literal dot and every undeclared collection alone', () => {
    expect(withoutServerOwnedChanges({ set: { 'meta\\.updated': 1 }, unset: [] }, stamped)).toEqual({ set: { 'meta\\.updated': 1 }, unset: [] })
    const changes = { set: { _v: 9 }, unset: [] }
    expect(withoutServerOwnedChanges(changes, plain)).toBe(changes)
    expect(withoutServerOwnedChanges(changes, null)).toBe(changes)
  })
})

describe('withoutServerOwnedFields', () => {
  it('copies a document without the server-owned fields, nested ones included, without touching the input', () => {
    const document = { name: 'x', _v: 3, approved: true, createdAt: 'then' }
    expect(withoutServerOwnedFields(document, counter)).toEqual({ name: 'x' })
    expect(document._v).toBe(3)
    expect(withoutServerOwnedFields({ name: 'x', meta: { created: 1, tag: 'a' } }, stamped)).toEqual({ name: 'x', meta: { tag: 'a' } })
    const untouched = { name: 'x' }
    expect(withoutServerOwnedFields(untouched, null)).toEqual(untouched)
    expect(withoutServerOwnedFields(untouched, null)).not.toBe(untouched)
  })
})

describe('declaredPartialBody', () => {
  it('adds the original version under its field name, wrappers kept', () => {
    expect(declaredPartialBody({ set: { name: 'x' }, unset: ['old'] }, counter, { _v: { $numberInt: '3' } }))
      .toEqual({ name: 'x', $unset: { old: '' }, _v: { $numberInt: '3' } })
    const updated = { $date: { $numberLong: '1796059603654' } }
    expect(declaredPartialBody({ set: { name: 'x' }, unset: [] }, stamped, { meta: { updated } }))
      .toEqual({ 'name': 'x', 'meta.updated': updated })
  })

  it('always sends the version as read, never an edited one, and no other server-owned field', () => {
    expect(declaredPartialBody({ set: { name: 'x', _v: 99, approved: true }, unset: [] }, counter, { _v: 3 })).toEqual({ name: 'x', _v: 3 })
  })

  it('sends no version without versioning or when the original has none', () => {
    expect(declaredPartialBody({ set: { name: 'x', _v: 1 }, unset: [] }, plain, { _v: 3 })).toEqual({ name: 'x', _v: 1 })
    expect(declaredPartialBody({ set: { name: 'x' }, unset: [] }, counter, { name: 'old' })).toEqual({ name: 'x' })
  })
})

describe('versionedReplaceBody', () => {
  it('puts the original version in the document, nested where the field is, without touching the input', () => {
    const edited = { name: 'x', _v: 99 }
    expect(versionedReplaceBody(edited, counter, { _v: 3 })).toEqual({ name: 'x', _v: 3 })
    expect(edited._v).toBe(99)
    expect(versionedReplaceBody({ name: 'x', meta: { tag: 'a' } }, stamped, { meta: { updated: 5 } })).toEqual({ name: 'x', meta: { tag: 'a', updated: 5 } })
  })

  it('returns a plain copy without versioning or version', () => {
    const edited = { name: 'x' }
    const copy = versionedReplaceBody(edited, plain, { _v: 3 })
    expect(copy).toEqual(edited)
    expect(copy).not.toBe(edited)
    expect(versionedReplaceBody(edited, counter, {})).toEqual(edited)
  })
})
