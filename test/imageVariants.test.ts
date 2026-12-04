import { describe, expect, it } from 'vitest'
import { stopsAllVariants, variantFailure } from '../src/runtime/utils/imageVariants'

describe('variantFailure (server 2.11 image variants)', () => {
  it('classifies the answers phase 1 recorded', () => {
    expect(variantFailure({ status: 501, code: 5013 })).toBe('noSupport')
    expect(variantFailure({ status: 400, code: -1 })).toBe('refused')
    expect(variantFailure({ status: 415, code: 4152 })).toBe('notImage')
    expect(variantFailure({ status: 404, code: -1 })).toBe('other')
    expect(variantFailure({})).toBe('other')
  })

  it('stops every further request only for a bucket-wide failure', () => {
    expect(stopsAllVariants('noSupport')).toBe(true)
    expect(stopsAllVariants('refused')).toBe(true)
    expect(stopsAllVariants('notImage')).toBe(false)
    expect(stopsAllVariants('other')).toBe(false)
  })
})
