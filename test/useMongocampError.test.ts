import { describe, it, expect, vi } from 'vitest'

vi.mock('#imports', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}))

const { useMongocampError } = await import('../src/runtime/composables/useMongocampError')

describe('useMongocampError', () => {
  const { describeError } = useMongocampError()

  it('treats a FetchError as a network failure, not showing the library message', () => {
    const error = Object.assign(new Error('The request failed and the interceptors did not return an alternative response'), { name: 'FetchError' })
    expect(describeError(error)).toEqual({ kind: 'network', message: 'nuxtUiMongocamp.errors.network' })
  })

  it('maps HTTP 401 and 403 from a ResponseError to unauthorized / forbidden', () => {
    expect(describeError({ name: 'ResponseError', response: { status: 401 } }).kind).toBe('unauthorized')
    expect(describeError({ name: 'ResponseError', response: { status: 403 } }).kind).toBe('forbidden')
  })

  it('maps HTTP 404 to notFound (server 2.0: the thing does not exist any more)', () => {
    expect(describeError({ name: 'ResponseError', response: { status: 404 } }).kind).toBe('notFound')
  })

  it('passes other errors through with their own message', () => {
    expect(describeError(new Error('boom'))).toEqual({ kind: 'other', message: 'boom' })
  })

  it('falls back to the given key, then to the generic one, when the error has no message', () => {
    expect(describeError(undefined, 'nuxtUiMongocamp.databases.errorLoad').message).toBe('nuxtUiMongocamp.databases.errorLoad')
    expect(describeError('weird').message).toBe('nuxtUiMongocamp.errors.generic')
  })

  describe('describeServerError (reads the { code, msg } body)', () => {
    const { describeServerError } = useMongocampError()
    const responseError = (status: number, body: unknown) => Object.assign(new Error('Response returned an error code'), {
      name: 'ResponseError',
      response: new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }),
    })

    const withId = (status: number, body: unknown, id = 'Kq1VZvteTC') => Object.assign(new Error('Response returned an error code'), {
      name: 'ResponseError',
      response: new Response(JSON.stringify(body), { status, headers: { 'x-request-id': id } }),
    })

    it('server 2.5: a refused filter operator is named too (403, 4031)', async () => {
      expect(await describeServerError(responseError(403, { code: 4031, msg: 'the operator $where is not allowed in a filter' })))
        .toEqual({ kind: 'notAllowed', message: 'nuxtUiMongocamp.errors.notAllowedOperator' })
    })

    it('server 2.5: a body or file over a limit (413) is tooLarge, also without reading the body', async () => {
      const large = responseError(413, { code: -1, msg: 'the body of the request is greater than BODY_MAX_BYTES' })
      expect(describeError(large)).toEqual({ kind: 'tooLarge', message: 'nuxtUiMongocamp.errors.tooLarge' })
      expect(await describeServerError(large)).toEqual({ kind: 'tooLarge', message: 'nuxtUiMongocamp.errors.tooLargeDetail' })
      expect(await describeServerError(responseError(413, 'no body'))).toEqual({ kind: 'tooLarge', message: 'nuxtUiMongocamp.errors.tooLarge' })
    })

    it('server 2.6: each 413 code has its own message (body, upload, import)', async () => {
      const large = (code: number, msg: string) => describeServerError(responseError(413, { code, msg, additionalInfo: '' }))
      expect(await large(4131, 'the body of the request is greater than BODY_MAX_BYTES')).toEqual({ kind: 'tooLarge', message: 'nuxtUiMongocamp.errors.tooLargeBody' })
      expect(await large(4132, 'the file is greater than GRIDFS_UPLOAD_MAX_BYTES')).toEqual({ kind: 'tooLarge', message: 'nuxtUiMongocamp.errors.tooLargeUpload' })
      expect(await large(4133, 'the import is greater than IMPORT_MAX_BYTES')).toEqual({ kind: 'tooLarge', message: 'nuxtUiMongocamp.errors.tooLargeImport' })
    })

    it('server 2.5: the generic 500 becomes our own text with the request id; a database 500 keeps its message', async () => {
      expect(await describeServerError(withId(500, { code: -1, msg: 'internal server error, the log of the server has the details (x-request-id)', additionalInfo: '' })))
        .toEqual({ kind: 'other', message: 'nuxtUiMongocamp.errors.internal', requestId: 'Kq1VZvteTC' })
      expect(await describeServerError(withId(500, { code: 11000, msg: 'E11000 duplicate key error' })))
        .toEqual({ kind: 'other', message: 'E11000 duplicate key error', requestId: 'Kq1VZvteTC' })
      expect(await describeServerError(withId(500, 'not json'))).toEqual({ kind: 'other', message: 'nuxtUiMongocamp.errors.internal', requestId: 'Kq1VZvteTC' })
    })

    it('leaves the request id out of a 4xx description', async () => {
      expect(await describeServerError(withId(400, { code: 4001, msg: 'Invalid value for: body' }))).toEqual({ kind: 'invalid', message: 'Invalid value for: body' })
    })

    it('shows a refused operator by name (code 4031 is not a missing permission)', async () => {
      const result = await describeServerError(responseError(403, { code: 4031, msg: 'the operator $function is not allowed in an aggregation' }))

      expect(result).toEqual({ kind: 'notAllowed', message: 'nuxtUiMongocamp.errors.notAllowedOperator' })
    })

    it('uses the generic not-allowed text when the operator cannot be read', async () => {
      expect((await describeServerError(responseError(403, { code: 4031, msg: 'not allowed' }))).message).toBe('nuxtUiMongocamp.errors.notAllowed')
      expect((await describeServerError(responseError(403, { code: 4031 }))).kind).toBe('notAllowed')
    })

    it('shows what the server said: a rejected request (400) as invalid, a missing one (404) as notFound, others as other', async () => {
      expect(await describeServerError(responseError(400, { code: 4001, msg: 'the filter syntax is not supported' }))).toEqual({ kind: 'invalid', message: 'the filter syntax is not supported' })
      expect(await describeServerError(responseError(404, { code: -1, msg: 'could not find document' }))).toEqual({ kind: 'notFound', message: 'could not find document' })
      expect(await describeServerError(responseError(500, { code: -1, msg: 'something broke' }))).toEqual({ kind: 'other', message: 'something broke' })
    })

    it('keeps the fixed messages for 401, a plain 403 and network failures', async () => {
      expect((await describeServerError(responseError(401, { code: 4011, msg: 'user not authorized' }))).kind).toBe('unauthorized')
      expect((await describeServerError(responseError(403, { code: -1, msg: 'forbidden' }))).kind).toBe('forbidden')
      expect((await describeServerError(Object.assign(new Error('x'), { name: 'FetchError' }))).kind).toBe('network')
    })

    it('falls back to describeError when there is nothing to read', async () => {
      expect(await describeServerError(new Error('boom'))).toEqual({ kind: 'other', message: 'boom' })
      // a 5xx without a readable message is the server's unexpected failure (server 2.5), not the client's own error text
      expect(await describeServerError(responseError(500, 'not json'))).toEqual({ kind: 'other', message: 'nuxtUiMongocamp.errors.internal' })
      expect((await describeServerError(undefined, 'nuxtUiMongocamp.databases.errorLoad')).message).toBe('nuxtUiMongocamp.databases.errorLoad')
    })

    it('names the refused fields of an invalid document (server 2.3 issues)', async () => {
      const result = await describeServerError(responseError(400, { code: 4010, msg: 'the document is not valid', issues: [{ path: 'name', message: 'is required' }, { path: '', message: 'bad' }] }))
      expect(result.kind).toBe('invalid')
      expect(result.issues).toEqual([{ path: 'name', message: 'is required' }, { path: '', message: 'bad' }])
      expect(result.message).toBe('nuxtUiMongocamp.errors.invalidFields')
    })

    it('says a versioned document was changed by someone else (409, code 4092)', async () => {
      expect(await describeServerError(responseError(409, { code: 4092, msg: 'version conflict' }))).toEqual({ kind: 'other', message: 'nuxtUiMongocamp.errors.versionConflict' })
    })

    it('asks to reload when a versioned collection needed the version and did not get it (428, code 4281)', async () => {
      expect(await describeServerError(responseError(428, { code: 4281, msg: 'send the version (_v) of the document you changed' }))).toEqual({ kind: 'other', message: 'nuxtUiMongocamp.errors.versionRequired' })
    })

    it('never shows a database address', async () => {
      const result = await describeServerError(responseError(500, { code: -1, msg: 'Timed out on server 10.0.0.5:27017. Giving up' }))

      expect(result.message).not.toMatch(/10\.0\.0\.5|27017/)
    })
  })
})
