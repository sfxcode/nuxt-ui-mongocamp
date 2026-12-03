import { describe, it, expect } from 'vitest'
import { allowedTypes, formatIssues, ignoringNotFound, isNotFound, issuesOf, missingDependency, notAllowedOperator, OPERATOR_NOT_ALLOWED_CODE, readServerError, retryAfterSeconds, unreadableField } from '../src/runtime/utils/serverError'

const responseError = (status: number, body: unknown) => Object.assign(new Error('Response returned an error code'), {
  name: 'ResponseError',
  response: new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }),
})

describe('readServerError', () => {
  it('reads status, code and message from the { code, msg } body', async () => {
    const result = await readServerError(responseError(403, { code: 4031, msg: 'the operator $function is not allowed in an aggregation', additionalInfo: '' }))

    expect(result).toEqual({ status: 403, code: 4031, message: 'the operator $function is not allowed in an aggregation', kind: 'other' })
    expect(result.code).toBe(OPERATOR_NOT_ALLOWED_CODE)
  })

  it('reduces a failed MongoDB command to its own message and drops the database address', async () => {
    const msg = 'Command failed with error 15959 (Location15959): \'bad match\' on server 10.0.0.5:27017. The full response is {"ok": 0.0}'

    expect(await readServerError(responseError(500, { code: -1, msg }))).toEqual({ status: 500, code: -1, message: 'bad match', kind: 'mongo' })
  })

  it('never lets an address through in any message', async () => {
    const result = await readServerError(responseError(500, { code: -1, msg: 'Timed out on server 10.0.0.5:27017. Giving up' }))

    expect(result.message).not.toMatch(/10\.0\.0\.5|27017/)
  })

  it('knows the status even when the body is not JSON or empty (a proxy answer)', async () => {
    expect(await readServerError(responseError(503, ''))).toEqual({ status: 503 })
    expect(await readServerError(responseError(405, 'HTTP method not allowed, supported methods: OPTIONS'))).toEqual({ status: 405 })
  })

  it('keeps the code when there is no message, and ignores a non-numeric code or non-string message', async () => {
    expect(await readServerError(responseError(400, { code: 4001 }))).toEqual({ status: 400, code: 4001 })
    expect(await readServerError(responseError(400, { code: '4001', msg: 5 }))).toEqual({ status: 400, code: undefined })
    expect(await readServerError(responseError(400, null))).toEqual({ status: 400, code: undefined })
  })

  it('does not consume the original response: the body can be read again', async () => {
    const error = responseError(400, { code: 4001, msg: 'bad body' })

    await readServerError(error)

    expect(await error.response.json()).toEqual({ code: 4001, msg: 'bad body' })
  })

  it('returns what is known — and never throws — for errors without a readable response', async () => {
    expect(await readServerError(undefined)).toEqual({ status: undefined })
    expect(await readServerError(null)).toEqual({ status: undefined })
    expect(await readServerError(new Error('boom'))).toEqual({ status: undefined })
    expect(await readServerError(Object.assign(new Error('x'), { name: 'FetchError' }))).toEqual({ status: undefined })
    expect(await readServerError({ response: { status: 401 } })).toEqual({ status: 401 }) // a response without clone()
  })
})

describe('validation issues (server 2.3)', () => {
  it('reads the issues of an invalid document', async () => {
    const result = await readServerError(responseError(400, { code: 4010, msg: 'the document is not valid', issues: [{ path: 'qty', message: 'must be at least 1' }] }))
    expect(result).toEqual({ status: 400, code: 4010, message: 'the document is not valid', kind: 'other', issues: [{ path: 'qty', message: 'must be at least 1' }] })
  })

  it('keeps only well-formed issues and leaves them out when none are', () => {
    expect(issuesOf([{ path: 'a', message: 'x' }, { path: 1, message: 'y' }, null, { path: 'b', message: '' }])).toEqual([{ path: 'a', message: 'x' }])
    expect(issuesOf([])).toBeUndefined()
    expect(issuesOf('nope')).toBeUndefined()
  })

  it('formats the first issues and counts the rest', () => {
    const issues = Array.from({ length: 7 }, (_, i) => ({ path: i === 0 ? '' : `f${i}`, message: 'bad' }))
    expect(formatIssues(issues)).toEqual({ text: 'bad; f1: bad; f2: bad; f3: bad; f4: bad', more: 2 })
    expect(formatIssues(issues.slice(1, 2))).toEqual({ text: 'f1: bad', more: 0 })
  })
})

describe('notAllowedOperator', () => {
  it('extracts the operator from the server message', () => {
    expect(notAllowedOperator('the operator $function is not allowed in an aggregation')).toBe('$function')
    expect(notAllowedOperator('the operator $out is not allowed in an aggregation')).toBe('$out')
  })

  it('returns undefined for anything else', () => {
    expect(notAllowedOperator('something else')).toBeUndefined()
    expect(notAllowedOperator(undefined)).toBeUndefined()
  })
})

describe('isNotFound / ignoringNotFound', () => {
  const notFound = Object.assign(new Error('Response returned an error code'), { name: 'ResponseError', response: { status: 404 } })

  it('recognises a 404 response and nothing else', () => {
    expect(isNotFound(notFound)).toBe(true)
    expect(isNotFound({ response: { status: 400 } })).toBe(false)
    expect(isNotFound(new Error('x'))).toBe(false)
    expect(isNotFound(null)).toBe(false)
  })

  it('resolves a 404 with undefined, passes results through and rethrows anything else', async () => {
    expect(await ignoringNotFound(() => Promise.reject(notFound))).toBeUndefined()
    expect(await ignoringNotFound(() => Promise.resolve(7))).toBe(7)
    await expect(ignoringNotFound(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom')
  })
})

// bodies and headers as server 2.11 sends them (brain/project/mongocamp-server-2-11-behavior.md)
describe('server 2.10/2.11 answers', () => {
  it('reads Retry-After of a 429 as seconds', async () => {
    const limited = Object.assign(new Error('Response returned an error code'), {
      name: 'ResponseError',
      response: new Response(JSON.stringify({ code: 4291, msg: 'too many failed logins, try again later', additionalInfo: '' }), { status: 429, headers: { 'retry-after': '7' } }),
    })
    expect(await readServerError(limited)).toMatchObject({ status: 429, code: 4291, retryAfter: 7 })
    expect(await readServerError(responseError(429, { code: 4291, msg: 'too many requests' }))).not.toHaveProperty('retryAfter')
  })

  it('retryAfterSeconds: delta seconds, an HTTP date, never below 1, nothing for garbage', () => {
    const now = Date.parse('2026-12-03T20:00:00Z')
    expect(retryAfterSeconds('7', now)).toBe(7)
    expect(retryAfterSeconds('0', now)).toBe(1)
    expect(retryAfterSeconds('Thu, 03 Dec 2026 20:00:30 GMT', now)).toBe(30)
    expect(retryAfterSeconds('Thu, 03 Dec 2026 19:00:00 GMT', now)).toBe(1)
    expect(retryAfterSeconds('soon', now)).toBeUndefined()
    expect(retryAfterSeconds(null, now)).toBeUndefined()
    expect(retryAfterSeconds('', now)).toBeUndefined()
  })

  it('reads the field of a field rule, the types of a declared bucket and a missing dependency', () => {
    expect(unreadableField('the field salary is not readable for this user: it cannot be used in filters, sorts or projections')).toBe('salary')
    expect(unreadableField('the access rules of the collection e2e_access do not allow to delete for this user')).toBeUndefined()
    expect(allowedTypes('the content of x.pdf is no image/png, text/plain (bucket e2e_avatars)')).toBe('image/png, text/plain')
    expect(allowedTypes(undefined)).toBeUndefined()
    expect(missingDependency('image variants need the optional dependency sharp (npm install sharp)')).toBe('sharp')
    expect(missingDependency('something else')).toBeUndefined()
  })
})
