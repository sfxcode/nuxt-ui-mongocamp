import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h } from 'vue'
import type { DOMWrapper } from '@vue/test-utils'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { UApp } from '#components'
import MongocampLogin from '../../src/runtime/components/MongocampLogin.vue'

// See test/components/MongocampRoles.test.ts for why each of these helpers is needed.
enableAutoUnmount(afterEach)

function wait(ms = 50) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function withUApp(component: unknown) {
  return defineComponent({
    inheritAttrs: false,
    setup(_props, { attrs }) {
      return () => h(UApp, () => h(component as never, attrs))
    },
  })
}

function findInputByLabel(scope: DOMWrapper<Element>, labelText: string) {
  const label = scope.findAll('label').find(l => l.text().replace(/\s*\*$/, '') === labelText)
  const id = label?.attributes('for')
  if (!id) throw new Error(`No label found with text "${labelText}"`)
  return scope.find(`#${id}`)
}

const mockLogin = vi.fn()
const mockRequestLoginLink = vi.fn()
const mockLoginWithLink = vi.fn()

// useMongocampAuth is a genuine Nuxt auto-import (from '#imports', re-exported by
// @sfxcode/nuxt-mongocamp-server) — mockNuxtImport is the right tool, same as
// test/components/MongocampCollectionData.test.ts's useMongocampApi mock. `navigateTo` itself
// is deliberately left real (not mocked) — Nuxt's own internals reference it during app boot,
// before this file's top-level consts finish initializing, so mocking it here trips a
// temporal-dead-zone error. A real `navigateTo('/secured')` against a route this fixture
// doesn't define just resolves with no match — it doesn't throw.
mockNuxtImport('useMongocampAuth', () => {
  return () => ({ login: mockLogin, requestLoginLink: mockRequestLoginLink, loginWithLink: mockLoginWithLink })
})

beforeEach(() => {
  vi.clearAllMocks()
  document.cookie = 'mongocamp_login=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;'
})

describe('MongocampLogin', () => {
  it('hideHeading removes the heading; the header and footer slots sit around the form', async () => {
    const shown = await mountSuspended(withUApp(MongocampLogin), { route: '/' })
    expect(shown.find('h3').exists()).toBe(true)

    const hidden = await mountSuspended(defineComponent({
      setup: () => () => h(UApp, () => h(MongocampLogin, { hideHeading: true }, {
        header: () => h('p', { 'data-test': 'above' }, 'Welcome back'),
        footer: () => h('p', { 'data-test': 'below' }, 'Need an account?'),
      })),
    }), { route: '/' })
    expect(hidden.find('h3').exists()).toBe(false)

    // order in the card: header slot, form, footer slot
    const html = hidden.html()
    expect(html.indexOf('data-test="above"')).toBeGreaterThan(-1)
    expect(html.indexOf('data-test="above"')).toBeLessThan(html.indexOf('<form'))
    expect(html.indexOf('data-test="below"')).toBeGreaterThan(html.indexOf('</form>'))
  })

  it('the inputs fill the card', async () => {
    const component = await mountSuspended(withUApp(MongocampLogin), { route: '/' })
    await wait()
    for (const label of ['Email', 'Password']) {
      const input = findInputByLabel(component.find('form'), label)
      // the class lands on the input's root element, FormKit's wrappers get theirs
      expect(input.element.closest('.w-full')).not.toBeNull()
      expect(input.element.closest('.formkit-outer')?.classList.contains('w-full')).toBe(true)
    }
  })

  it('does not render a debug-data panel (regression: used to dump the typed password into the DOM)', async () => {
    const component = await mountSuspended(withUApp(MongocampLogin), { route: '/' })
    expect(component.text()).not.toContain('Debug Data')
  })

  it('logs in with the entered credentials and shows no error on success', async () => {
    mockLogin.mockResolvedValueOnce(undefined)
    const component = await mountSuspended(withUApp(MongocampLogin), { route: '/' })
    const form = component.find('form')

    await findInputByLabel(form, 'Email').setValue('user@example.com')
    await wait()
    await findInputByLabel(form, 'Password').setValue('secret')
    await wait(200) // FormKit debounces validation across both fields before the form is submittable
    // A native click on the FormKit submit button doesn't trigger form submission under
    // happy-dom for this (non-modal) form — dispatching `submit` on the <form> directly is
    // the reliable, standard vue-test-utils way to exercise a submit handler.
    await form.trigger('submit')
    await flushPromises()

    expect(mockLogin).toHaveBeenCalledWith('user@example.com', 'secret')
    expect(component.text()).not.toContain('Wrong Login or Password')
  })

  it('userIdType text: a plain user id (no email) logs in, the field is labelled User', async () => {
    mockLogin.mockResolvedValueOnce(undefined)
    const component = await mountSuspended(defineComponent({
      setup: () => () => h(UApp, () => h(MongocampLogin, { userIdType: 'text' })),
    }), { route: '/' })
    const form = component.find('form')

    await findInputByLabel(form, 'User').setValue('admin')
    await wait()
    await findInputByLabel(form, 'Password').setValue('secret')
    await wait(200)
    await form.trigger('submit')
    await flushPromises()

    expect(mockLogin).toHaveBeenCalledWith('admin', 'secret')
  })

  it('by default a plain user id is refused as not an email', async () => {
    const component = await mountSuspended(withUApp(MongocampLogin), { route: '/' })
    const form = component.find('form')

    await findInputByLabel(form, 'Email').setValue('admin')
    await wait()
    await findInputByLabel(form, 'Password').setValue('secret')
    await wait(200)
    await form.trigger('submit')
    await flushPromises()

    expect(mockLogin).not.toHaveBeenCalled()
  })

  it('shows a generic error message on failure, without leaking the raw error into the DOM', async () => {
    mockLogin.mockRejectedValueOnce(new Error('invalid_grant: bad credentials'))
    const component = await mountSuspended(withUApp(MongocampLogin), { route: '/' })
    const form = component.find('form')

    await findInputByLabel(form, 'Email').setValue('user@example.com')
    await wait()
    await findInputByLabel(form, 'Password').setValue('wrong')
    await wait(200)
    await form.trigger('submit')
    await flushPromises()

    expect(component.text()).toContain('Wrong Login or Password !')
    expect(component.text()).not.toContain('invalid_grant')
  })

  it('server 2.11: after too many failed logins (429) says so, with the wait when the server sent Retry-After', async () => {
    const limited = (headers: Record<string, string>) => Object.assign(new Error('Response returned an error code'), {
      name: 'ResponseError',
      response: new Response(JSON.stringify({ code: 4291, msg: 'too many failed logins, try again later' }), { status: 429, headers }),
    })
    mockLogin.mockRejectedValueOnce(limited({ 'retry-after': '7' })).mockRejectedValueOnce(limited({}))
    const component = await mountSuspended(withUApp(MongocampLogin), { route: '/' })
    const form = component.find('form')

    await findInputByLabel(form, 'Email').setValue('user@example.com')
    await wait()
    await findInputByLabel(form, 'Password').setValue('secret')
    await wait(200)
    await form.trigger('submit')
    await flushPromises()
    expect(component.text()).toContain('Too many failed logins. Try again in 7 s.')
    expect(component.text()).not.toContain('Wrong Login or Password')

    await form.trigger('submit')
    await flushPromises()
    expect(component.text()).toContain('Too many failed logins. Wait a moment and try again.')
  })

  it('server 3.0: a disabled account (401 4013) and an unverified address (403 4035) say so', async () => {
    const refused = (status: number, code: number) => Object.assign(new Error('Response returned an error code'), {
      name: 'ResponseError',
      response: new Response(JSON.stringify({ code, msg: 'x' }), { status }),
    })
    mockLogin.mockRejectedValueOnce(refused(401, 4013)).mockRejectedValueOnce(refused(403, 4035)).mockRejectedValueOnce(refused(401, -1))
    const component = await mountSuspended(withUApp(MongocampLogin), { route: '/' })
    const form = component.find('form')
    await findInputByLabel(form, 'Email').setValue('user@example.com')
    await wait()
    await findInputByLabel(form, 'Password').setValue('secret')
    await wait(200)
    await form.trigger('submit')
    await flushPromises()
    expect(component.text()).toContain('This account is disabled.')
    await form.trigger('submit')
    await flushPromises()
    expect(component.text()).toContain('Confirm your e-mail address first')
    await form.trigger('submit')
    await flushPromises()
    expect(component.text()).toContain('Wrong Login or Password !')
  })

  it('persists the entered userId in the mongocamp_login cookie on success', async () => {
    mockLogin.mockResolvedValueOnce(undefined)
    const component = await mountSuspended(withUApp(MongocampLogin), { route: '/' })
    const form = component.find('form')

    await findInputByLabel(form, 'Email').setValue('user@example.com')
    await wait()
    await findInputByLabel(form, 'Password').setValue('secret')
    await wait(200)
    await form.trigger('submit')
    await flushPromises()

    expect(decodeURIComponent(document.cookie)).toContain('mongocamp_login=user@example.com')
  })

  it('shows "Forgot password?" only with forgotPassword, linking to paths.resetPassword', async () => {
    const plain = await mountSuspended(withUApp(MongocampLogin), { route: '/' })
    expect(plain.find('[data-test="forgot-password"]').exists()).toBe(false)
    const withLink = await mountSuspended(defineComponent({ setup: () => () => h(UApp, () => h(MongocampLogin, { forgotPassword: true })) }), { route: '/' })
    expect(withLink.find('[data-test="forgot-password"]').attributes('href')).toBe('/reset-password')
    expect(withLink.find('[data-test="forgot-password"]').text()).toBe('Forgot password?')
  })
})

describe('MongocampLogin passwordless (server 3.0)', () => {
  const failure = (status: number, body: unknown = {}) => Object.assign(new Error('Response returned an error code'), { response: new Response(JSON.stringify(body), { status }) })
  const mountWith = (passwordless: boolean | 'only') => mountSuspended(defineComponent({ setup: () => () => h(UApp, () => h(MongocampLogin, { passwordless })) }), { route: '/' })

  async function submit(component: Awaited<ReturnType<typeof mountWith>>, label: string, value: string) {
    await findInputByLabel(component as never, label).setValue(value)
    await wait(200)
    await component.find('form').trigger('submit')
    await flushPromises()
    await wait()
  }

  it('without the prop there is no passwordless choice', async () => {
    const component = await mountSuspended(withUApp(MongocampLogin), { route: '/' })
    expect(component.find('[data-test="use-passwordless"]').exists()).toBe(false)
  })

  it('true: switches to the address, mails a code, logs in with address and code', async () => {
    mockRequestLoginLink.mockResolvedValue(undefined)
    mockLoginWithLink.mockResolvedValue({ user: 'me@example.org' })
    const component = await mountWith(true)
    expect(component.text()).toContain('Password')
    await component.find('[data-test="use-passwordless"]').trigger('click')
    await wait()
    await submit(component, 'Email', 'me@example.org')
    expect(mockRequestLoginLink).toHaveBeenCalledWith('me@example.org')
    expect(component.find('[data-test="passwordless-sent"]').text()).toContain('If me@example.org has an account')

    await submit(component, 'Code', '123456')
    expect(mockLoginWithLink).toHaveBeenCalledWith({ email: 'me@example.org', code: '123456' })
    expect(mockLogin).not.toHaveBeenCalled()
  })

  it('only: no password form; a wrong or spent code (4403) and too many tries (429) say so', async () => {
    mockRequestLoginLink.mockResolvedValue(undefined)
    const component = await mountWith('only')
    expect(component.find('[data-test="use-password"]').exists()).toBe(false)
    expect(component.text()).not.toContain('Password')
    await submit(component, 'Email', 'me@example.org')

    mockLoginWithLink.mockRejectedValueOnce(failure(400, { code: 4403, msg: 'invalid code' }))
    await submit(component, 'Code', '000000')
    expect(component.find('[role="alert"]').text()).toContain('This code or link is no longer valid')

    mockLoginWithLink.mockRejectedValueOnce(Object.assign(new Error('x'), { response: new Response('{}', { status: 429, headers: { 'retry-after': '60' } }) }))
    await submit(component, 'Code', '000001')
    expect(component.find('[role="alert"]').text()).toContain('60')
  })

  it('a code that is not 6 digits is not sent; passwordless switched off (404) says so', async () => {
    mockRequestLoginLink.mockRejectedValueOnce(failure(404))
    const component = await mountWith('only')
    await submit(component, 'Email', 'me@example.org')
    expect(component.find('[role="alert"]').text()).toBe('Login by e-mail is not switched on on this server.')

    mockRequestLoginLink.mockResolvedValue(undefined)
    await submit(component, 'Email', 'me@example.org')
    await submit(component, 'Code', '12ab')
    expect(mockLoginWithLink).not.toHaveBeenCalled()
  })
})
