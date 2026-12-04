import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { enableAutoUnmount } from '@vue/test-utils'
import { UApp } from '#components'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import MongocampLoginLink from '../../src/runtime/components/MongocampLoginLink.vue'

enableAutoUnmount(afterEach)

const { auth } = vi.hoisted(() => ({ auth: { loginWithLink: vi.fn() } }))
mockNuxtImport('useMongocampAuth', () => () => auth)

const TOKEN = 'magic-token-1234567890'
const mount = (route: string) => mountSuspended(defineComponent({ setup: () => () => h(UApp, () => h(MongocampLoginLink)) }), { route })
const failure = (status: number, body: unknown = {}) => Object.assign(new Error('Response returned an error code'), { response: new Response(JSON.stringify(body), { status }) })

beforeEach(() => {
  vi.clearAllMocks()
})

describe('MongocampLoginLink', () => {
  it('logs in once with the token of the link', async () => {
    auth.loginWithLink.mockResolvedValue({ user: 'me@example.org' })
    await mount(`/?token=${TOKEN}`)
    await vi.waitFor(() => expect(auth.loginWithLink).toHaveBeenCalledTimes(1))
    expect(auth.loginWithLink).toHaveBeenCalledWith({ token: TOKEN })
  })

  it('a used or expired link (4403) says so and links to the login', async () => {
    auth.loginWithLink.mockRejectedValueOnce(failure(400, { code: 4403, msg: 'invalid token' }))
    const component = await mount(`/?token=${TOKEN}`)
    await vi.waitFor(() => expect(component.find('[role="alert"]').exists()).toBe(true))
    expect(component.find('[role="alert"]').text()).toContain('This login link is no longer valid')
    expect(component.text()).toContain('To the login')
  })

  it('a disabled account (4013) says so', async () => {
    auth.loginWithLink.mockRejectedValueOnce(failure(401, { code: 4013, msg: 'user is disabled' }))
    const component = await mount(`/?token=${TOKEN}`)
    await vi.waitFor(() => expect(component.find('[role="alert"]').exists()).toBe(true))
    expect(component.find('[role="alert"]').text()).toContain('disabled')
  })

  it('without a token it asks nothing', async () => {
    const component = await mount('/')
    expect(auth.loginWithLink).not.toHaveBeenCalled()
    expect(component.find('[role="alert"]').text()).toBe('This page needs the link from the mail.')
  })
})
