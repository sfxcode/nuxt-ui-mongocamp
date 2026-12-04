import { describe, expect, it } from 'vitest'
import { lastLoginTime, userFieldChanges, userFieldsForm, userStates } from '../src/runtime/utils/userFields'

describe('userFieldsForm', () => {
  it('starts from the row; missing fields are empty / not verified', () => {
    expect(userFieldsForm({})).toEqual({ displayName: '', email: '', emailVerified: false })
    expect(userFieldsForm({ displayName: 'Al', email: 'a@x.org', emailVerified: true })).toEqual({ displayName: 'Al', email: 'a@x.org', emailVerified: true })
  })
})

describe('userFieldChanges', () => {
  const original = { displayName: 'Al', email: 'a@x.org', emailVerified: false }

  it('sends nothing for an unchanged form (whitespace ignored)', () => {
    expect(userFieldChanges(original, { ...original, displayName: ' Al ' })).toEqual({})
  })

  it('sends changed text trimmed and a cleared field as null', () => {
    expect(userFieldChanges(original, { ...original, displayName: ' Alice ', email: '' })).toEqual({ displayName: 'Alice', email: null })
  })

  it('sends emailVerified only when it changed and there is an address', () => {
    expect(userFieldChanges(original, { ...original, emailVerified: true })).toEqual({ emailVerified: true })
    expect(userFieldChanges({ ...original, email: '' }, { ...original, email: '', emailVerified: true })).toEqual({})
    expect(userFieldChanges(original, { ...original, email: '', emailVerified: true })).toEqual({ email: null })
  })
})

describe('userStates', () => {
  it('names disabled first and an unverified address; no address means nothing to verify', () => {
    expect(userStates({ disabled: true, email: 'a@x.org' })).toEqual(['disabled', 'unverified'])
    expect(userStates({ email: 'a@x.org', emailVerified: true })).toEqual([])
    expect(userStates({})).toEqual([])
  })
})

describe('lastLoginTime', () => {
  it('reads a Date or a string; never or garbage is 0', () => {
    expect(lastLoginTime(new Date('2026-12-04T10:00:00Z'))).toBe(Date.parse('2026-12-04T10:00:00Z'))
    expect(lastLoginTime('2026-12-04T10:00:00Z')).toBe(Date.parse('2026-12-04T10:00:00Z'))
    expect(lastLoginTime(undefined)).toBe(0)
    expect(lastLoginTime('nope')).toBe(0)
  })
})
