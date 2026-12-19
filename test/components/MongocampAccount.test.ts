import { describe, it, expect, vi, beforeEach } from 'vitest'
import { defineComponent, h } from 'vue'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { UApp } from '#components'
import MongocampAccount from '../../src/runtime/components/MongocampAccount.vue'

const sessionsApi = vi.hoisted(() => ({ list: vi.fn(), revoke: vi.fn(), revokeOthers: vi.fn() }))
vi.mock('../../src/runtime/composables/useMongocampSessions', () => ({ useMongocampSessions: () => sessionsApi }))

const { state } = vi.hoisted(() => ({ state: { proxy: false } }))
const fetchProfile = vi.fn()
const changePassword = vi.fn()
const regenerateApiKey = vi.fn()
const updateDisplayName = vi.fn()

mockNuxtImport('useMongocampAccount', () => () => ({ fetchProfile, changePassword, regenerateApiKey, updateDisplayName }))
mockNuxtImport('useMongocampProxyMode', () => () => state.proxy)

const mount = () => mountSuspended(defineComponent({ setup: () => () => h(UApp, () => h(MongocampAccount)) }), { route: '/' })

beforeEach(() => {
  vi.clearAllMocks()
  state.proxy = false
  fetchProfile.mockResolvedValue({ user: 'key-user', isAdmin: true, roles: ['adminRole'] })
  sessionsApi.list.mockResolvedValue(null)
})

const rows = [
  { id: 'me', current: true, device: 'Chrome · macOS', ip: '127.0.0.1', createdAt: 1, lastUsedAt: 2, expiresAt: 3 },
  { id: 'phone', current: false, device: 'Safari · iOS', ip: '', createdAt: 1, lastUsedAt: 2, expiresAt: 3 },
]

describe('MongocampAccount sessions (server 3.0)', () => {
  it('shows no card when the server has no sessions', async () => {
    const component = await mount()
    await vi.waitFor(() => expect(sessionsApi.list).toHaveBeenCalled())
    expect(component.find('[data-test="account-sessions"]').exists()).toBe(false)
  })

  it('lists the sessions, the current one marked and without an End button', async () => {
    sessionsApi.list.mockResolvedValue(rows)
    const component = await mount()
    await vi.waitFor(() => expect(component.findAll('[data-test="session-row"]')).toHaveLength(2))
    const [current, other] = component.findAll('[data-test="session-row"]')
    expect(current!.text()).toContain('This device')
    expect(current!.text()).not.toContain('End')
    expect(other!.text()).toContain('Safari · iOS')
    expect(component.find('[data-test="end-other-sessions"]').text()).toContain('End other sessions (1)')
  })

  it('ends one session and the other sessions, reloading after each', async () => {
    sessionsApi.list.mockResolvedValue(rows)
    const component = await mount()
    await vi.waitFor(() => expect(component.findAll('[data-test="session-row"]')).toHaveLength(2))
    await component.findAll('[data-test="session-row"]')[1]!.findAll('button').find(b => b.text() === 'End')!.trigger('click')
    await vi.waitFor(() => expect(sessionsApi.revoke).toHaveBeenCalledWith('phone'))
    await vi.waitFor(() => expect(sessionsApi.list).toHaveBeenCalledTimes(2))

    await component.find('[data-test="end-other-sessions"]').trigger('click')
    await vi.waitFor(() => expect(sessionsApi.revokeOthers).toHaveBeenCalledWith(rows))
    await vi.waitFor(() => expect(sessionsApi.list).toHaveBeenCalledTimes(3))
  })

  it('a refused revoke is shown in the card', async () => {
    sessionsApi.list.mockResolvedValue(rows)
    sessionsApi.revokeOthers.mockRejectedValueOnce(new Error('nope'))
    const component = await mount()
    await vi.waitFor(() => expect(component.find('[data-test="end-other-sessions"]').exists()).toBe(true))
    await component.find('[data-test="end-other-sessions"]').trigger('click')
    await vi.waitFor(() => expect(component.find('[data-test="sessions-error"]').exists()).toBe(true))
  })

  it('proxy mode and hideSessions ask for no sessions', async () => {
    state.proxy = true
    await mount()
    state.proxy = false
    await mountSuspended(defineComponent({ setup: () => () => h(UApp, () => h(MongocampAccount, { hideSessions: true })) }), { route: '/' })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(sessionsApi.list).not.toHaveBeenCalled()
  })
})

describe('MongocampAccount', () => {
  it('a signed-in user can change the password and regenerate the api key', async () => {
    const component = await mount()
    await vi.waitFor(() => expect(component.text()).toContain('key-user'))
    expect(component.text()).toContain('Change Password')
    expect(component.text()).toContain('Regenerate API Key')
  })

  it('a new api key needs the current password (server 3.6): typed in the dialog, a refusal stays in it', async () => {
    const component = await mount()
    await vi.waitFor(() => expect(component.text()).toContain('key-user'))
    await component.findAll('button').find(button => button.text() === 'Regenerate API Key')!.trigger('click')
    await vi.waitFor(() => expect(document.body.querySelector('[data-test="regenerate-password"]')).not.toBeNull())
    const confirm = () => document.body.querySelector('[data-test="regenerate-confirm"]') as HTMLButtonElement
    expect(confirm().disabled).toBe(true)
    const input = document.body.querySelector('[data-test="regenerate-password"]') as HTMLInputElement
    input.value = 'wrong'
    input.dispatchEvent(new Event('input'))
    regenerateApiKey.mockRejectedValueOnce(new Error('refused'))
    await vi.waitFor(() => expect(confirm().disabled).toBe(false))
    confirm().click()
    await vi.waitFor(() => expect(document.body.querySelector('[data-test="regenerate-error"]')).not.toBeNull())
    expect(regenerateApiKey).toHaveBeenCalledWith('wrong')
    // the dialog stays open for another try
    expect(document.body.querySelector('[data-test="regenerate-password"]')).not.toBeNull()
  })
  it('server proxy mode: the profile of the api key user, but neither a password change nor a new api key (it would cut off the proxy)', async () => {
    state.proxy = true
    const component = await mount()
    await vi.waitFor(() => expect(component.text()).toContain('key-user'))
    expect(component.text()).not.toContain('Change Password')
    expect(component.text()).not.toContain('Regenerate API Key')
    expect(component.text()).toContain('server proxy mode')
  })

  it('shows the server 3.0 user fields read-only: display name, e-mail with its state, last login', async () => {
    fetchProfile.mockResolvedValue({ user: 'bob', isAdmin: false, roles: [], displayName: 'Bob Builder', email: 'bob@example.com', emailVerified: true, lastLoginAt: new Date('2026-12-04T10:00:00Z') })
    const component = await mount()
    await vi.waitFor(() => expect(component.find('[data-test="account-email"]').exists()).toBe(true))
    expect(component.find('[data-test="account-display-name"]').text()).toBe('Bob Builder')
    expect(component.find('[data-test="account-email"]').text()).toContain('Verified')
    expect(component.find('[data-test="account-last-login"]').text()).toContain(new Date('2026-12-04T10:00:00Z').toLocaleString())
    expect(component.find('input[name="email"]').exists()).toBe(false)
  })

  it('leaves the fields out for a user without them', async () => {
    const component = await mount()
    await vi.waitFor(() => expect(component.text()).toContain('key-user'))
    expect(component.find('[data-test="account-email"]').exists()).toBe(false)
    expect(component.find('[data-test="account-last-login"]').exists()).toBe(false)
  })
})

describe('MongocampAccount display name (server 3.1)', () => {
  it('edits the own display name and shows the saved one', async () => {
    fetchProfile.mockResolvedValue({ user: 'bob', isAdmin: false, roles: [], displayName: 'Bob' })
    updateDisplayName.mockResolvedValue({ user: 'bob', isAdmin: false, roles: [], displayName: 'Robert' })
    const component = await mount()
    await vi.waitFor(() => expect(component.find('[data-test="account-display-name"]').exists()).toBe(true))
    await component.find('[data-test="account-display-name-button"]').trigger('click')
    const input = component.find('[data-test="account-display-name-edit"] input')
    expect((input.element as HTMLInputElement).value).toBe('Bob')
    await input.setValue('Robert')
    await component.find('[data-test="account-display-name-save"]').trigger('click')
    await vi.waitFor(() => expect(component.find('[data-test="account-display-name"]').text()).toBe('Robert'))
    expect(updateDisplayName).toHaveBeenCalledWith('Robert')
  })

  it('a refusal stays in the editor; proxy mode offers no editing', async () => {
    fetchProfile.mockResolvedValue({ user: 'bob', isAdmin: false, roles: [] })
    updateDisplayName.mockRejectedValueOnce(new Error('nope'))
    const component = await mount()
    await vi.waitFor(() => expect(component.find('[data-test="account-display-name-button"]').exists()).toBe(true))
    expect(component.find('[data-test="account-display-name-button"]').text()).toContain('Add a display name')
    await component.find('[data-test="account-display-name-button"]').trigger('click')
    await component.find('[data-test="account-display-name-save"]').trigger('click')
    await vi.waitFor(() => expect(component.find('[data-test="account-display-name-edit"] [role="alert"]').exists()).toBe(true))

    state.proxy = true
    const proxied = await mount()
    await vi.waitFor(() => expect(proxied.text()).toContain('bob'))
    expect(proxied.find('[data-test="account-display-name-button"]').exists()).toBe(false)
  })
})
