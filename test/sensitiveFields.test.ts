import { describe, expect, it } from 'vitest'
import { sensitiveFieldReferences, sensitiveFieldsOf, sensitiveFieldsOfPipeline, withoutFieldsDeep, withoutSensitiveFields } from '../src/runtime/utils/sensitiveFields'

describe('sensitive fields', () => {
  it('hides the password hash and the API key of mc_users, nothing elsewhere', () => {
    expect(sensitiveFieldsOf('mc_users')).toEqual(['password', 'apiKey', 'apiKeyHash'])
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

describe('sensitive fields in aggregations', () => {
  it('knows which hidden fields a pipeline can reach: its own collection and every join', () => {
    expect(sensitiveFieldsOfPipeline('mc_users', [{ stage: '$match', value: {} }])).toEqual(['password', 'apiKey', 'apiKeyHash'])
    expect(sensitiveFieldsOfPipeline('orders', [{ stage: '$lookup', value: { from: 'mc_users', localField: 'u', foreignField: 'userId', as: 'user' } }])).toEqual(['password', 'apiKey', 'apiKeyHash'])
    expect(sensitiveFieldsOfPipeline('orders', [{ stage: '$unionWith', value: 'mc_users' }])).toEqual(['password', 'apiKey', 'apiKeyHash'])
    expect(sensitiveFieldsOfPipeline('orders', [{ stage: '$unionWith', value: { coll: 'mc_users', pipeline: [] } }])).toEqual(['password', 'apiKey', 'apiKeyHash'])
    expect(sensitiveFieldsOfPipeline('orders', [{ stage: '$facet', value: { a: [{ $graphLookup: { from: 'mc_users', startWith: '$x', connectFromField: 'a', connectToField: 'b', as: 'g' } }] } }])).toEqual(['password', 'apiKey', 'apiKeyHash'])
    expect(sensitiveFieldsOfPipeline('orders', [{ stage: '$lookup', value: { from: 'people', localField: 'a', foreignField: 'b', as: 'c' } }])).toEqual([])
  })

  it('finds every path reference to a hidden field, but not variables or other fields', () => {
    const uses = sensitiveFieldReferences([
      { stage: '$project', value: { x: '$password', name: '$userId' } },
      { stage: '$group', value: { _id: '$user.apiKey', n: { $sum: 1 } } },
      { stage: '$addFields', value: { v: '$$ROOT', p: '$passwordHint' } },
    ], ['password', 'apiKey', 'apiKeyHash'])
    expect(uses).toEqual([{ stageIndex: 0, reference: '$password' }, { stageIndex: 1, reference: '$user.apiKey' }])
    expect(sensitiveFieldReferences([{ stage: '$project', value: { x: '$password' } }], [])).toEqual([])
  })

  it('strips the hidden fields at any depth, without changing the input', () => {
    const row = { _id: 1, user: [{ userId: 'tom', password: 'h', apiKey: 'k', nested: { password: 'h2' } }] }
    expect(withoutFieldsDeep(row, ['password', 'apiKey', 'apiKeyHash'])).toEqual({ _id: 1, user: [{ userId: 'tom', nested: {} }] })
    expect(row.user[0]!.password).toBe('h')
  })
})
