import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import MongocampErrorAlert from '../../src/runtime/components/MongocampErrorAlert.vue'

const fetchError = Object.assign(new Error('The request failed'), { name: 'FetchError' })
const unauthorized = { name: 'ResponseError', response: { status: 401 } }

const order: string[] = []
const mockInvalidate = vi.fn()
const mockNavigate = vi.fn()

mockNuxtImport('useMongocampSession', () => () => ({ invalidateSession: mockInvalidate }))
mockNuxtImport('navigateTo', () => (to: string) => mockNavigate(to))

beforeEach(() => {
  vi.clearAllMocks()
  order.length = 0
  mockInvalidate.mockImplementation(async () => {
    order.push('invalidate')
  })
  mockNavigate.mockImplementation((to: string) => {
    order.push(`navigate:${to}`)
  })
})

async function mountAlert(props: { error: unknown, loginPath?: string, filterRejected?: boolean }) {
  const component = await mountSuspended(MongocampErrorAlert, { props, route: '/' })
  await flushPromises()
  return component
}

const button = (component: Awaited<ReturnType<typeof mountAlert>>, label: string) => component.findAll('button').find(b => b.text() === label)

describe('MongocampErrorAlert', () => {
  it('renders nothing when there is no error', async () => {
    const component = await mountAlert({ error: null })

    expect(component.find('[role="alert"]').exists()).toBe(false)
  })

  it('shows a readable message instead of the raw FetchError text, and emits retry', async () => {
    const component = await mountAlert({ error: fetchError })

    expect(component.text()).toContain('could not be reached')
    expect(component.text()).not.toContain('The request failed')

    await button(component, 'Retry')?.trigger('click')
    expect(component.emitted('retry')).toHaveLength(1)
  })

  it('server 2.5: shows the request id of a failed answer with a copy button', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const error = Object.assign(new Error('x'), {
      name: 'ResponseError',
      response: new Response(JSON.stringify({ code: -1, msg: 'internal server error, the log of the server has the details (x-request-id)' }), { status: 500, headers: { 'x-request-id': 'Kq1VZvteTC' } }),
    })
    const component = await mountAlert({ error })

    expect(component.text()).toContain('The server failed unexpectedly')
    expect(component.find('[data-test="request-id"]').text()).toContain('Kq1VZvteTC')
    await component.find('[data-test="copy-request-id"]').trigger('click')
    expect(writeText).toHaveBeenCalledWith('Kq1VZvteTC')
  })

  it('shows no request id for an error without one', async () => {
    const component = await mountAlert({ error: fetchError })
    expect(component.find('[data-test="request-id"]').exists()).toBe(false)
  })

  describe('"Log in again"', () => {
    it('clears the session first and only then navigates to loginPath', async () => {
      const component = await mountAlert({ error: unauthorized, loginPath: '/login' })

      await button(component, 'Log in again')!.trigger('click')
      await flushPromises()

      expect(order).toEqual(['invalidate', 'navigate:/login'])
    })

    it('does not navigate when clearing the session is still pending', async () => {
      let release!: () => void
      mockInvalidate.mockImplementation(() => new Promise<void>((r) => {
        release = r
      }))
      const component = await mountAlert({ error: unauthorized, loginPath: '/login' })

      await button(component, 'Log in again')!.trigger('click')
      await flushPromises()
      expect(mockNavigate).not.toHaveBeenCalled()

      release()
      await flushPromises()
      expect(mockNavigate).toHaveBeenCalledWith('/login')
    })

    it('falls back to the module\'s loginPath option when no loginPath prop is given', async () => {
      const component = await mountAlert({ error: unauthorized })

      await button(component, 'Log in again')!.trigger('click')
      await flushPromises()

      expect(mockNavigate).toHaveBeenCalledWith('/')
    })

    it('a readable 401 offers the button', async () => {
      const component = await mountAlert({ error: unauthorized, loginPath: '/login' })

      expect(button(component, 'Retry')).toBeUndefined()
      await button(component, 'Log in again')!.trigger('click')
      await flushPromises()

      expect(order).toEqual(['invalidate', 'navigate:/login'])
    })
  })

  it('keeps Retry for a 403 or a plain error: they are not about the session', async () => {
    const forbidden = await mountAlert({ error: { name: 'ResponseError', response: { status: 403 } } })
    const plain = await mountAlert({ error: new Error('boom') })

    expect(button(forbidden, 'Retry')).toBeDefined()
    expect(button(plain, 'Retry')).toBeDefined()
    expect(button(plain, 'Log in again')).toBeUndefined()
  })

  it('says the filter was rejected, instead of blaming the network, and offers to clear it', async () => {
    const component = await mountAlert({ error: fetchError, filterRejected: true })

    expect(component.text()).toContain('The filter could not be applied')
    expect(component.text()).not.toContain('could not be reached')
    expect(button(component, 'Retry')).toBeUndefined()

    await button(component, 'Clear filters')?.trigger('click')
    expect(component.emitted('clearFilters')).toHaveLength(1)
  })

  describe('what the server said ({ code, msg } body)', () => {
    const serverError = (status: number, body: unknown) => Object.assign(new Error('Response returned an error code'), {
      name: 'ResponseError',
      response: new Response(JSON.stringify(body), { status }),
    })

    it('shows the server\'s message for a failed request instead of the generic client text', async () => {
      const component = await mountAlert({ error: serverError(404, { code: -1, msg: 'could not find document' }) })

      expect(component.text()).toContain('could not find document')
      expect(component.text()).not.toContain('Response returned an error code')
      expect(button(component, 'Retry')).toBeDefined()
    })

    it('names a refused operator (403, code 4031) and does not call it a missing permission', async () => {
      const component = await mountAlert({ error: serverError(403, { code: 4031, msg: 'the operator $function is not allowed in an aggregation' }) })

      expect(component.text()).toContain('The server does not allow the operator $function.')
      expect(component.text()).not.toContain('do not have permission')
    })

    it('adds the server\'s reason to the "filter could not be applied" text', async () => {
      const component = await mountAlert({ error: serverError(400, { code: 4001, msg: 'the filter syntax is not supported' }), filterRejected: true })

      expect(component.text()).toContain('The filter could not be applied')
      expect(component.text()).toContain('Server message: the filter syntax is not supported')
    })

    it('never shows a database address', async () => {
      const component = await mountAlert({ error: serverError(500, { code: -1, msg: 'Timed out on server 10.0.0.5:27017. Giving up' }) })

      expect(component.text()).not.toMatch(/10\.0\.0\.5|27017/)
    })

    it('keeps the session message for a 401 even when the body says something else', async () => {
      const component = await mountAlert({ error: serverError(401, { code: 4011, msg: 'user not authorized' }) })

      expect(component.text()).toContain('Your session has expired')
      expect(button(component, 'Log in again')).toBeDefined()
    })

    it('server 2.11: a 429 with Retry-After disables Retry and counts down', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
      try {
        const limited = Object.assign(new Error('Response returned an error code'), {
          name: 'ResponseError',
          response: new Response(JSON.stringify({ code: 4291, msg: 'too many failed logins, try again later' }), { status: 429, headers: { 'retry-after': '2' } }),
        })
        const component = await mountAlert({ error: limited })
        const retry = () => component.find('[data-test="error-retry"]')
        expect(component.text()).toContain('Try again in 2 s')
        expect(retry().text()).toBe('Retry in 2 s')
        expect(retry().attributes('disabled')).toBeDefined()

        vi.advanceTimersByTime(1000)
        await flushPromises()
        expect(retry().text()).toBe('Retry in 1 s')
        vi.advanceTimersByTime(1000)
        await flushPromises()
        expect(retry().text()).toBe('Retry')
        expect(retry().attributes('disabled')).toBeUndefined()
        await retry().trigger('click')
        expect(component.emitted('retry')).toHaveLength(1)
      }
      finally {
        vi.useRealTimers()
      }
    })

    it('server 2.10: an access rule refusal offers Retry, never Log in again', async () => {
      const component = await mountAlert({ error: serverError(403, { code: 4033, msg: 'the access rules of the collection e2e_access do not allow to delete for this user' }) })

      expect(component.text()).toContain('The access rules of this collection do not allow this.')
      expect(button(component, 'Log in again')).toBeUndefined()
      expect(button(component, 'Retry')).toBeDefined()
    })

    it('server 3.0: an ended session says why and still offers Log in again', async () => {
      const component = await mountAlert({ error: serverError(401, { code: 4014, msg: 'refresh token reused' }) })
      expect(component.text()).toContain('Your session was ended for safety')
      expect(button(component, 'Log in again')).toBeDefined()
    })

    it('follows a changed error prop', async () => {
      const component = await mountAlert({ error: serverError(404, { code: -1, msg: 'first message' }) })
      expect(component.text()).toContain('first message')

      await component.setProps({ error: serverError(404, { code: -1, msg: 'second message' }) })
      await flushPromises()

      expect(component.text()).toContain('second message')
      expect(component.text()).not.toContain('first message')
    })
  })
})
