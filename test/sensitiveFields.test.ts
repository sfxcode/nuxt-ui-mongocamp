import { describe, expect, it } from 'vitest'
import { sensitiveFieldsOf, withoutSensitiveFields } from '../src/runtime/utils/sensitiveFields'

describe('sensitive fields', () => {
  it('hides the password hash and the API key of mc_users, nothing elsewhere', () => {
    expect(sensitiveFieldsOf('mc_users')).toEqual(['password', 'apiKey'])
    expect(sensitiveFieldsOf('orders')).toEqual([])
    expect(sensitiveFieldsOf('constructor')).toEqual([])
  })

  it('drops them from a copy and leaves other rows untouched', () => {
    const user = { _id: { $oid: 'a'.repeat(24) }, userId: 'tom', password: 'hash', apiKey: 'key', roles: ['adminRole'] }
    expect(withoutSensitiveFields(user, 'mc_users')).toEqual({ _id: { $oid: 'a'.repeat(24) }, userId: 'tom', roles: ['adminRole'] })
    expect(user.password).toBe('hash')
    const order = { _id: 1, password: 'not a secret here' }
    expect(withoutSensitiveFields(order, 'orders')).toBe(order)
  })
})
