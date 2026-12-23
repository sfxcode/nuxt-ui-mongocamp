import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { UApp } from '#components'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import MongocampVerifyEmail from '../../src/runtime/components/MongocampVerifyEmail.vue'

enableAutoUnmount(afterEach)

const { auth } = vi.hoisted(() => ({ auth: { verifyEmail: vi.fn(), requestEmailVerification: vi.fn() } }))
mockNuxtImport('useMongocampAuth', () => () => auth)

const TOKEN = 'verify-token-1234567890'
const wait = (ms = 50) => new Promise(resolve => setTimeout(resolve, ms))
const mount = (route: string) => mountSuspended(defineComponent({ setup: () => () => h(UApp, () => h(MongocampVerifyEmail)) }), { route })
const failure = (status: number, body: unknown = {}) => Object.assign(new Error('Response returned an error code'), { response: new Response(JSON.stringify(body), { status }) })

beforeEach(() => {
  vi.clearAllMocks()
  auth.verifyEmail.mockResolvedValue(undefined)
  auth.requestEmailVerification.mockResolvedValue(undefined)
})

describe('MongocampVerifyEmail', () => {
  it('verifies the token of the link once and offers the login', async () => {
    const component = await mount(`/?token=${TOKEN}`)
    await vi.waitFor(() => expect(component.find('[data-test="verify-done"]').exists()).toBe(true))
    expect(auth.verifyEmail).toHaveBeenCalledTimes(1)
    expect(auth.verifyEmail).toHaveBeenCalledWith(TOKEN)
    expect(component.text()).toContain('Your e-mail address is confirmed.')
  })

  it('a used or expired link (4403) says so and offers a new one', async () => {
    auth.verifyEmail.mockRejectedValueOnce(failure(400, { code: 4403, msg: 'invalid token' }))
    const component = await mount(`/?token=${TOKEN}`)
    await vi.waitFor(() => expect(component.find('[role="alert"]').exists()).toBe(true))
    expect(component.find('[role="alert"]').text()).toContain('This link is no longer valid')

    const id = component.findAll('label').find(l => l.text().replace(/\s*\*$/, '') === 'E-mail address')!.attributes('for')
    await component.find(`#${id}`).setValue('me@example.org')
    await wait(200)
    // happy-dom: a click does not submit a non-modal form (see MongocampLogin.test.ts)
    await component.find('form').trigger('submit')
    await flushPromises()
    expect(auth.requestEmailVerification).toHaveBeenCalledWith('me@example.org')
    expect(component.find('[data-test="verify-requested"]').exists()).toBe(true)
  })

  it('without a token it asks nothing and shows the request form', async () => {
    const component = await mount('/')
    await flushPromises()
    expect(auth.verifyEmail).not.toHaveBeenCalled()
    expect(component.text()).toContain('Send a new link')
  })
})
