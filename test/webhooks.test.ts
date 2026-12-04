import { describe, expect, it } from 'vitest'
import { deliveryRow, emptyWebhookForm, normalizeEvents, webhookForm, webhookFormProblems, webhookRequest, webhookRow } from '../src/runtime/utils/webhooks'

const hook = { id: 'w1', url: 'https://h.example.org/x', events: ['document:create'], collections: ['orders'], active: false, includeDocuments: true, failures: 10, disabledAt: new Date('2026-12-04T10:00:00Z'), createdAt: new Date('2026-12-01'), declared: false }

describe('webhookRow', () => {
  it('maps the answer; missing collections = every collection', () => {
    expect(webhookRow(hook as never)).toMatchObject({ id: 'w1', active: false, failures: 10, disabledAt: Date.parse('2026-12-04T10:00:00Z'), declared: false, collections: ['orders'] })
    expect(webhookRow({ ...hook, collections: undefined, declared: undefined, disabledAt: undefined } as never)).toMatchObject({ collections: [], declared: false, disabledAt: 0 })
  })
})

describe('webhookFormProblems', () => {
  it('needs an http(s) URL without credentials and at least one event', () => {
    expect(webhookFormProblems({ ...emptyWebhookForm(), url: 'https://h.example.org/x' })).toEqual([])
    expect(webhookFormProblems({ ...emptyWebhookForm(), url: 'not a url' })).toEqual(['url'])
    expect(webhookFormProblems({ ...emptyWebhookForm(), url: 'ftp://h.example.org' })).toEqual(['urlScheme'])
    expect(webhookFormProblems({ ...emptyWebhookForm(), url: 'https://u:p@h.example.org', events: [] })).toEqual(['urlCredentials', 'events'])
  })
})

describe('normalizeEvents', () => {
  it('* wins; single events in a fixed order; unknown ones dropped', () => {
    expect(normalizeEvents(['document:update', '*'])).toEqual(['*'])
    expect(normalizeEvents(['document:delete', 'document:create', 'other'])).toEqual(['document:create', 'document:delete'])
  })
})

describe('webhookRequest', () => {
  it('create: trimmed URL, no active flag, collections only when chosen', () => {
    expect(webhookRequest({ ...emptyWebhookForm(), url: ' https://h.example.org/x ' })).toEqual({ url: 'https://h.example.org/x', events: ['*'], includeDocuments: false })
    expect(webhookRequest({ ...emptyWebhookForm(), url: 'https://h', collections: ['b', 'a', 'a'] })).toMatchObject({ collections: ['a', 'b'] })
  })

  it('edit: only the changed fields; clearing the collections sends [] (= every collection)', () => {
    const original = webhookForm(webhookRow(hook as never))
    expect(webhookRequest({ ...original }, original)).toEqual({})
    expect(webhookRequest({ ...original, active: true, collections: [] }, original)).toEqual({ active: true, collections: [] })
    expect(webhookRequest({ ...original, events: ['document:create', 'document:update'] }, original)).toEqual({ events: ['document:create', 'document:update'] })
  })
})

describe('deliveryRow', () => {
  it('maps a delivery', () => {
    expect(deliveryRow({ id: 'd1', webhookId: 'w1', event: 'document:create', collection: 'orders', jobId: 'j', attempt: 2, ok: false, status: 500, error: 'boom', durationMs: 12, at: new Date('2026-12-04T10:00:00Z') } as never))
      .toEqual({ id: 'd1', event: 'document:create', collection: 'orders', attempt: 2, ok: false, status: 500, error: 'boom', durationMs: 12, at: Date.parse('2026-12-04T10:00:00Z'), jobId: 'j' })
  })
})
