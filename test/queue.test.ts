import { describe, expect, it } from 'vitest'
import { queueActions, queueRow, queueStateColor } from '../src/runtime/utils/queue'

describe('queueRow', () => {
  it('maps a queued job; times in ms, payload as JSON text, missing parts empty', () => {
    const row = queueRow({ id: 'j1', name: 'sendMail', state: 'failed', runAt: new Date('2026-12-04T10:00:00Z'), attempts: 4, maxAttempts: 4, lastError: 'smtp down', createdAt: new Date('2026-12-04T09:59:00Z'), payload: { to: 'a@x.org' } } as never)
    expect(row).toMatchObject({ id: 'j1', name: 'sendMail', state: 'failed', attempts: 4, maxAttempts: 4, lastError: 'smtp down', finishedAt: 0, key: '' })
    expect(row.runAt).toBe(Date.parse('2026-12-04T10:00:00Z'))
    expect(JSON.parse(row.payload)).toEqual({ to: 'a@x.org' })
    expect(queueRow({ id: 'j2', name: 'x', state: 'done', runAt: '2026-12-04T10:00:00Z', attempts: 1, maxAttempts: 1, createdAt: 'nope', payload: null } as never)).toMatchObject({ payload: '', createdAt: 0, runAt: Date.parse('2026-12-04T10:00:00Z') })
  })
})

describe('queue state rules', () => {
  it('colours a dead letter as an error', () => {
    expect(queueStateColor('failed')).toBe('error')
    expect(queueStateColor('done')).toBe('success')
    expect(queueStateColor('other')).toBe('neutral')
  })

  it('retries only failed jobs and never deletes a running one', () => {
    expect(queueActions({ state: 'failed' })).toEqual({ retry: true, remove: true })
    expect(queueActions({ state: 'pending' })).toEqual({ retry: false, remove: true })
    expect(queueActions({ state: 'running' })).toEqual({ retry: false, remove: false })
  })
})
