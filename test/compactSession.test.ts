import { describe, it, expect } from 'vitest'
import { compactProfile } from '../src/runtime/utils/compactSession'

describe('compactProfile', () => {
  it('drops grants, the API key and every other field', () => {
    const grants = Array.from({ length: 40 }, (_, i) => ({ name: `collection_${i}`, read: true, write: true, administrate: false, grantType: 'COLLECTION' }))
    expect(compactProfile({ user: 'gm@x.de', isAdmin: false, apiKey: 'secret', roles: ['manager'], grants })).toEqual({ user: 'gm@x.de', isAdmin: false, roles: ['manager'] })
  })

  it('leaves a compact profile alone, so the cookie is not written again', () => {
    expect(compactProfile({ user: 'a', isAdmin: true, roles: ['admin'] })).toBeUndefined()
    expect(compactProfile({ user: '', isAdmin: false })).toBeUndefined()
    expect(compactProfile(undefined)).toBeUndefined()
  })

  it('keeps a profile without roles without inventing them', () => {
    expect(compactProfile({ user: 'p', isAdmin: false, grants: [] })).toEqual({ user: 'p', isAdmin: false })
  })
})
