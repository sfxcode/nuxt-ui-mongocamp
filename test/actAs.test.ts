import { describe, expect, it, vi } from 'vitest'
import { ACT_AS_HEADER, actAsHeaderFor, activeTarget, createActAsMiddleware, installActAsMiddleware, unknownActAsUser } from '../src/runtime/utils/actAs'
import type { ActAsState } from '../src/runtime/utils/actAs'

const state: ActAsState = { target: 'ann', by: 'root' }
const url = 'http://localhost/api/mongocamp-server/mongodb/collections/orders/documents'

describe('activeTarget', () => {
  it('applies only to the user who chose it, never to oneself, never empty', () => {
    expect(activeTarget(state, 'root')).toBe('ann')
    expect(activeTarget(state, 'other-admin')).toBe('')
    expect(activeTarget(state, '')).toBe('')
    expect(activeTarget({ target: 'root', by: 'root' }, 'root')).toBe('')
    expect(activeTarget({ target: '', by: 'root' }, 'root')).toBe('')
    expect(activeTarget(undefined, 'root')).toBe('')
  })
})

describe('actAsHeaderFor', () => {
  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'put'])('adds the target to a %s', (method) => {
    expect(actAsHeaderFor(state, 'root', method, url)).toBe('ann')
  })

  it.each(['GET', 'HEAD', undefined])('leaves a %s alone (reads ignore the header)', (method) => {
    expect(actAsHeaderFor(state, 'root', method, url)).toBeUndefined()
  })

  it('never touches the auth endpoints', () => {
    expect(actAsHeaderFor(state, 'root', 'POST', 'http://localhost/api/mongocamp-server/auth/login')).toBeUndefined()
    expect(actAsHeaderFor(state, 'root', 'DELETE', '/api/mongocamp-server/auth/sessions/abc')).toBeUndefined()
  })

  it('needs an active target of the signed-in user', () => {
    expect(actAsHeaderFor(state, 'someone-else', 'PUT', url)).toBeUndefined()
    expect(actAsHeaderFor(undefined, 'root', 'PUT', url)).toBeUndefined()
  })
})

describe('unknownActAsUser', () => {
  it('names the user of the 401 an unknown target gets', () => {
    expect(unknownActAsUser(401, { code: 4011, msg: 'the user no-such-user does not exist' })).toBe('no-such-user')
  })

  it('is not the dead-token 401, a permission 401, a 403 or an unreadable body', () => {
    expect(unknownActAsUser(401, { code: 4011, msg: 'user not authorized' })).toBeUndefined()
    expect(unknownActAsUser(401, { code: 4011, msg: 'user not authorized for collection' })).toBeUndefined()
    expect(unknownActAsUser(403, { code: 4011, msg: 'the user x does not exist' })).toBeUndefined()
    expect(unknownActAsUser(401, 'text')).toBeUndefined()
    expect(unknownActAsUser(401, null)).toBeUndefined()
  })
})

describe('createActAsMiddleware', () => {
  function make(current: ActAsState | undefined = state) {
    const clear = vi.fn()
    return { clear, middleware: createActAsMiddleware(() => current, () => 'root', clear) }
  }
  const context = (init: RequestInit) => ({ url, init, fetch: globalThis.fetch })

  it('sets the header on a write and keeps the rest of the request', async () => {
    const { middleware } = make()
    const result = await middleware.pre!(context({ method: 'PUT', headers: { authorization: 'Bearer t' }, body: '{}' }))
    const headers = new Headers(result!.init!.headers)
    expect(headers.get(ACT_AS_HEADER)).toBe('ann')
    expect(headers.get('authorization')).toBe('Bearer t')
    expect(result!.init!.body).toBe('{}')
  })

  it('does not touch a read or a request without a target', async () => {
    expect(await make().middleware.pre!(context({ method: 'GET' }))).toBeUndefined()
    expect(await make({ target: '', by: '' }).middleware.pre!(context({ method: 'PUT' }))).toBeUndefined()
  })

  it('turns the 401 of an unknown target into a 422 with the server message and drops the target', async () => {
    const { middleware, clear } = make()
    const body = JSON.stringify({ code: 4011, msg: 'the user ann does not exist', additionalInfo: '' })
    const replaced = await middleware.post!({ ...context({ method: 'PUT', headers: { [ACT_AS_HEADER]: 'ann' } }), response: new Response(body, { status: 401 }) })
    expect(replaced!.status).toBe(422)
    expect(await replaced!.text()).toBe(body)
    expect(clear).toHaveBeenCalledOnce()
  })

  it('server 3.6: the 401 of a disabled target is a 422 too, and the target is dropped', async () => {
    const { middleware, clear } = make()
    const body = JSON.stringify({ code: 4013, msg: 'the user is disabled', additionalInfo: '' })
    const replaced = await middleware.post!({ ...context({ method: 'PUT', headers: { [ACT_AS_HEADER]: 'ann' } }), response: new Response(body, { status: 401 }) })
    expect(replaced!.status).toBe(422)
    expect(clear).toHaveBeenCalledOnce()
    // without the header it is the user's own disabled session: stays a 401
    expect(await middleware.post!({ ...context({ method: 'PUT' }), response: new Response(body, { status: 401 }) })).toBeUndefined()
  })

  it('leaves a dead-token 401 alone, and any 401 of a request without the header', async () => {
    const { middleware, clear } = make()
    const dead = JSON.stringify({ code: 4011, msg: 'user not authorized' })
    expect(await middleware.post!({ ...context({ method: 'PUT', headers: { [ACT_AS_HEADER]: 'ann' } }), response: new Response(dead, { status: 401 }) })).toBeUndefined()
    const unknown = JSON.stringify({ code: 4011, msg: 'the user ann does not exist' })
    expect(await middleware.post!({ ...context({ method: 'PUT' }), response: new Response(unknown, { status: 401 }) })).toBeUndefined()
    expect(clear).not.toHaveBeenCalled()
  })
})

describe('installActAsMiddleware', () => {
  it('puts it first in every list once and skips entries without a list', () => {
    const shared: unknown[] = [{ pre: 1 }]
    const apis = { a: { middleware: shared }, b: { middleware: shared }, c: { middleware: [] as unknown[] }, d: {}, e: null }
    const middleware = createActAsMiddleware(() => undefined, () => '', () => {})
    installActAsMiddleware(apis, middleware)
    installActAsMiddleware(apis, middleware)
    expect(shared).toHaveLength(2)
    expect(shared[0]).toBe(middleware)
    expect(apis.c.middleware).toEqual([middleware])
  })
})
