import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { UApp } from '#components'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import MongocampResetPassword from '../../src/runtime/components/MongocampResetPassword.vue'

enableAutoUnmount(afterEach)

const { auth } = vi.hoisted(() => ({ auth: { requestPasswordReset: vi.fn(), resetPassword: vi.fn() } }))
mockNuxtImport('useMongocampAuth', () => () => auth)

const TOKEN = 'reset-token-1234567890'
const wait = (ms = 50) => new Promise(resolve => setTimeout(resolve, ms))
const mount = (route = '/') => mountSuspended(defineComponent({ setup: () => () => h(UApp, () => h(MongocampResetPassword)) }), { route })
const failure = (status: number, body: unknown = {}) => Object.assign(new Error('Response returned an error code'), { response: new Response(JSON.stringify(body), { status }) })

type Mounted = Awaited<ReturnType<typeof mount>>
async function fill(component: Mounted, values: Record<string, string>) {
  for (const [label, value] of Object.entries(values)) {
    const id = component.findAll('label').find(l => l.text().replace(/\s*\*$/, '') === label)!.attributes('for')
    await component.find(`#${id}`).setValue(value)
  }
  await wait(200)
  // happy-dom: a click does not submit a non-modal form (see MongocampLogin.test.ts)
  await component.find('form').trigger('submit')
  await flushPromises()
  await wait()
}

beforeEach(() => {
  vi.clearAllMocks()
  auth.requestPasswordReset.mockResolvedValue(undefined)
  auth.resetPassword.mockResolvedValue(undefined)
})

describe('MongocampResetPassword', () => {
  it('without a token: asks for the link and always says a mail may be on its way', async () => {
    const component = await mount()
    expect(component.text()).toContain('Forgot your password?')
    await fill(component, { 'E-mail address': ' me@example.org ' })
    expect(auth.requestPasswordReset).toHaveBeenCalledWith('me@example.org')
    expect(component.find('[data-test="reset-requested"]').text()).toContain('If an account has this address')
  })

  it('with the token of the link: sets the new password and offers the login', async () => {
    const component = await mount(`/?token=${TOKEN}`)
    expect(component.text()).toContain('Choose a new password')
    await fill(component, { 'New password': 'new-password-1', 'Repeat the password': 'new-password-1' })
    expect(auth.resetPassword).toHaveBeenCalledWith(TOKEN, 'new-password-1')
    expect(component.find('[data-test="reset-done"]').text()).toContain('Every earlier session of the account has ended')
  })

  it('a too short or not repeated password is not sent', async () => {
    const component = await mount(`/?token=${TOKEN}`)
    await fill(component, { 'New password': 'short', 'Repeat the password': 'short' })
    await fill(component, { 'New password': 'new-password-1', 'Repeat the password': 'new-password-2' })
    expect(auth.resetPassword).not.toHaveBeenCalled()
  })

  it('a spent link (4403) switches to asking for a new one, and a switched-off reset (404) says so', async () => {
    auth.resetPassword.mockRejectedValueOnce(failure(400, { code: 4403, msg: 'invalid token' }))
    const component = await mount(`/?token=${TOKEN}`)
    await fill(component, { 'New password': 'new-password-1', 'Repeat the password': 'new-password-1' })
    expect(component.find('[role="alert"]').text()).toContain('This link is no longer valid')
    expect(component.text()).toContain('Send the link')

    auth.requestPasswordReset.mockRejectedValueOnce(failure(404))
    await fill(component, { 'E-mail address': 'me@example.org' })
    expect(component.find('[role="alert"]').text()).toBe('Password reset is not switched on on this server.')
  })
})
