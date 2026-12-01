import { describe, it, expect, vi, beforeEach } from 'vitest'
import { defineComponent, h } from 'vue'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { UApp } from '#components'
import MongocampAccount from '../../src/runtime/components/MongocampAccount.vue'

const { state } = vi.hoisted(() => ({ state: { proxy: false } }))
const fetchProfile = vi.fn()
const changePassword = vi.fn()
const regenerateApiKey = vi.fn()

mockNuxtImport('useMongocampAccount', () => () => ({ fetchProfile, changePassword, regenerateApiKey }))
mockNuxtImport('useMongocampProxyMode', () => () => state.proxy)

const mount = () => mountSuspended(defineComponent({ setup: () => () => h(UApp, () => h(MongocampAccount)) }), { route: '/' })

beforeEach(() => {
  vi.clearAllMocks()
  state.proxy = false
  fetchProfile.mockResolvedValue({ user: 'key-user', isAdmin: true, roles: ['adminRole'] })
})

describe('MongocampAccount', () => {
  it('a signed-in user can change the password and regenerate the api key', async () => {
    const component = await mount()
    await vi.waitFor(() => expect(component.text()).toContain('key-user'))
    expect(component.text()).toContain('Change Password')
    expect(component.text()).toContain('Regenerate API Key')
  })

  it('server proxy mode: the profile of the api key user, but neither a password change nor a new api key (it would cut off the proxy)', async () => {
    state.proxy = true
    const component = await mount()
    await vi.waitFor(() => expect(component.text()).toContain('key-user'))
    expect(component.text()).not.toContain('Change Password')
    expect(component.text()).not.toContain('Regenerate API Key')
    expect(component.text()).toContain('server proxy mode')
  })
})
