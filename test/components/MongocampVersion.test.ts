import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useNuxtApp } from '#app'
import MongocampVersion from '../../src/runtime/components/MongocampVersion.vue'

const { getServerInfo, getCapabilities, storage } = vi.hoisted(() => ({
  getServerInfo: vi.fn(),
  getCapabilities: vi.fn(),
  storage: { value: { token: 't', profile: { isAdmin: true } } as { token?: string, profile?: unknown } | undefined },
}))

mockNuxtImport('useMongocampSystem', () => () => ({ getServerInfo, getCapabilities }))
mockNuxtImport('useMongocampStorage', () => () => storage)

beforeEach(() => {
  vi.clearAllMocks()
  storage.value = { token: 't', profile: { isAdmin: true } }
})

describe('MongocampVersion', () => {
  it('mounts without crashing', async () => {
    getServerInfo.mockResolvedValue({ mongoDbVersion: '9.0.4', mongoDbVersionArray: [9, 0, 4, 0] })
    const component = await mountSuspended(MongocampVersion)
    expect(component.html()).toBeTruthy()
  })

  it('shows the MongoDB version when logged in', async () => {
    getServerInfo.mockResolvedValue({ mongoDbVersion: '9.0.4', mongoDbVersionArray: [9, 0, 4, 0] })
    const component = await mountSuspended(MongocampVersion)
    await vi.waitFor(() => expect(component.text()).toContain('MongoDB 9.0.4'))
  })

  it('asks nothing after a logout (the session keeps a blank profile and an empty token)', async () => {
    storage.value = { token: '', profile: { user: '', isAdmin: false } }
    const component = await mountSuspended(MongocampVersion)
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(getServerInfo).not.toHaveBeenCalled()
    expect(getCapabilities).not.toHaveBeenCalled()
    expect(component.text()).not.toContain('MongoDB')
  })

  it('asks nothing without a session', async () => {
    storage.value = undefined
    const component = await mountSuspended(MongocampVersion)
    expect(getServerInfo).not.toHaveBeenCalled()
    expect(component.text()).not.toContain('MongoDB')
  })

  it('shows a non-admin the major version from the capabilities, without asking the admin-only route', async () => {
    storage.value = { token: 't', profile: { isAdmin: false } }
    getCapabilities.mockResolvedValue({ serverVersion: '2.0.0', mongoDbMajor: 7, features: [] })
    const component = await mountSuspended(MongocampVersion)
    await vi.waitFor(() => expect(component.text()).toContain('MongoDB 7'))
    expect(getServerInfo).not.toHaveBeenCalled()
  })

  it('falls back to the major version when the full one cannot be read', async () => {
    getServerInfo.mockRejectedValue(new Error('401'))
    getCapabilities.mockResolvedValue({ mongoDbMajor: 7 })
    const component = await mountSuspended(MongocampVersion)
    await vi.waitFor(() => expect(component.text()).toContain('MongoDB 7'))
  })

  it('leaves the badge out when the server cannot tell', async () => {
    getServerInfo.mockRejectedValue(new Error('404'))
    getCapabilities.mockRejectedValue(new Error('404'))
    const component = await mountSuspended(MongocampVersion)
    await vi.waitFor(() => expect(getCapabilities).toHaveBeenCalled())
    expect(component.text()).not.toContain('MongoDB')
  })

  it('hideDatabase skips the request', async () => {
    const component = await mountSuspended(MongocampVersion, { props: { hideDatabase: true } })
    expect(getServerInfo).not.toHaveBeenCalled()
    expect(component.text()).not.toContain('MongoDB')
  })
})

// server 2.8: the version answer names the server core (plan 37 phase 6)
describe('MongocampVersion — server core', () => {
  const core = { name: '@sfxcode/mongocamp-server-core', version: '2.8.0' }
  let before: unknown
  beforeEach(() => {
    before = useNuxtApp().$mongocampVersion.value
  })
  afterEach(() => {
    useNuxtApp().$mongocampVersion.value = before as never
  })
  async function mountWith(version: Record<string, unknown>) {
    useNuxtApp().$mongocampVersion.value = version as never
    return (await mountSuspended(MongocampVersion, { props: { hideDatabase: true } })).find('[data-testid="mongocamp-version"]')
  }

  it('names the core in the tooltip, and in the badge only when its version differs from the application\'s', async () => {
    const same = await mountWith({ name: 'mongocamp-nitro-server', version: '2.8.0', core })
    expect(same.text()).toBe('mongocamp-nitro-server v2.8.0')
    expect(same.attributes('title')).toBe('Server core: @sfxcode/mongocamp-server-core v2.8.0')

    const other = await mountWith({ name: 'my-app', version: '1.3.0', core })
    expect(other.text()).toBe('my-app v1.3.0 · core v2.8.0')
  })

  it('has no tooltip without a core', async () => {
    const badge = await mountWith({ name: 'mongocamp-nitro-server', version: '2.8.0' })
    expect(badge.text()).toBe('mongocamp-nitro-server v2.8.0')
    expect(badge.attributes('title')).toBeUndefined()
  })
})
