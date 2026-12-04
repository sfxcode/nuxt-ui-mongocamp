import { describe, expect, it } from 'vitest'
import { authFeaturesOf, authFlowFailure, DEFAULT_MIN_PASSWORD_LENGTH, minPasswordLength, statusOf, tokenFromQuery } from '../src/runtime/utils/authFlows'

describe('tokenFromQuery', () => {
  it('takes a url-safe token, the first of a repeated one', () => {
    expect(tokenFromQuery('hEkymkJH8YZTK_E0DX3oEvx9VgIH2nB1WigiEtcH9nY')).toBe('hEkymkJH8YZTK_E0DX3oEvx9VgIH2nB1WigiEtcH9nY')
    expect(tokenFromQuery([' abcdefgh12 ', 'other-token'])).toBe('abcdefgh12')
  })

  it('refuses anything else', () => {
    for (const value of [undefined, null, '', 'short', 'has space inside', '<script>alert(1)</script>', 5, ['x'], 'a'.repeat(513)])
      expect(tokenFromQuery(value)).toBe('')
  })
})

describe('minPasswordLength', () => {
  it('keeps a whole number from 1, else the server default', () => {
    expect(minPasswordLength(12)).toBe(12)
    expect(minPasswordLength(undefined)).toBe(DEFAULT_MIN_PASSWORD_LENGTH)
    expect(minPasswordLength(0)).toBe(8)
    expect(minPasswordLength(2.5)).toBe(8)
  })
})

describe('statusOf', () => {
  it('reads the status of a response error, nothing for others', () => {
    expect(statusOf({ response: new Response('', { status: 404 }) })).toBe(404)
    expect(statusOf(new TypeError('fetch failed'))).toBeUndefined()
    expect(statusOf(null)).toBeUndefined()
  })
})

describe('authFlowFailure', () => {
  const t = (key: string, values?: Record<string, unknown>) => (values ? `${key}:${JSON.stringify(values)}` : key)
  const failure = (status: number) => ({ response: new Response('{}', { status }) })

  it('rate limit with the wait, 404 as not switched on, 4403 as an invalid link', async () => {
    const describe = async () => ({ kind: 'authLinkInvalid', message: 'link gone' })
    expect(await authFlowFailure(failure(429), describe, t, 'off', async () => 30)).toEqual({ invalidLink: false, message: 'nuxtUiMongocamp.login.rateLimitedFor:{"seconds":30}' })
    expect(await authFlowFailure(failure(429), describe, t, 'off')).toEqual({ invalidLink: false, message: 'nuxtUiMongocamp.login.rateLimited' })
    expect(await authFlowFailure(failure(404), describe, t, 'off')).toEqual({ invalidLink: false, message: 'off' })
    expect(await authFlowFailure(failure(400), describe, t, 'off')).toEqual({ invalidLink: true, message: 'link gone' })
    expect(await authFlowFailure(new TypeError('x'), async () => ({ kind: 'network', message: 'offline' }), t, 'off')).toEqual({ invalidLink: false, message: 'offline' })
  })
})

describe('authFeaturesOf (server 3.1 capabilities)', () => {
  it('reads every announced flow; nothing announced = all off', () => {
    expect(authFeaturesOf(['authSessions', 'authRegistration:open', 'authPasswordReset', 'authPasswordless', 'authRequireVerifiedEmail']))
      .toEqual({ sessions: true, registration: 'open', passwordReset: true, passwordless: true, requireVerifiedEmail: true })
    expect(authFeaturesOf(['permissions'])).toEqual({ sessions: false, registration: 'off', passwordReset: false, passwordless: false, requireVerifiedEmail: false })
    expect(authFeaturesOf(undefined).registration).toBe('off')
    expect(authFeaturesOf(['authRegistration:invite', 5]).registration).toBe('invite')
  })
})
