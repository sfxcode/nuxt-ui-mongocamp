import { describe, expect, it } from 'vitest'
import { bucketDeclarationOf } from '../src/runtime/utils/bucketInfo'

describe('bucketDeclarationOf (server 2.11)', () => {
  it('reads declared and referencedBy as the server answers them', () => {
    expect(bucketDeclarationOf({ name: 'e2e_avatars', files: 3, size: 587, avgObjectSize: 195.6, declared: true, referencedBy: [{ collection: 'e2e_profiles', database: 'db', field: 'avatarId', many: false }] }))
      .toEqual({ declared: true, referencedBy: [{ collection: 'e2e_profiles', database: 'db', field: 'avatarId', many: false }] })
  })

  it('drops garbled references and treats an older answer as undeclared', () => {
    expect(bucketDeclarationOf({ declared: 'yes', referencedBy: [{ collection: 'a' }, { field: 'b' }, 'x', { collection: 'c', field: 'd', many: true }] }))
      .toEqual({ declared: false, referencedBy: [{ collection: 'c', field: 'd', many: true }] })
    expect(bucketDeclarationOf({ name: 'old', files: 1 })).toEqual({ declared: false, referencedBy: [] })
    expect(bucketDeclarationOf(null)).toEqual({ declared: false, referencedBy: [] })
  })
})
