import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h } from 'vue'
import { DOMWrapper, enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { UApp } from '#components'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { updateAppConfig, useAppConfig } from '#imports'
import { DEFAULT_UI } from '../../src/runtime/utils/uiTheme'
import MongocampUsers from '../../src/runtime/components/MongocampUsers.vue'

// UModal's close transition is timer-based, so a stale modal from a previous test can still
// leak into document.body (see MongocampCollectionData.test.ts for where this was caught) —
// force an immediate unmount between tests instead of waiting out the animation.
enableAutoUnmount(afterEach)

// See test/components/MongocampRoles.test.ts for why each of these helpers is needed
// (UApp provider context, FormKit validation debounce, UModal's teleport-to-body rendering).
function withUApp(component: unknown) {
  return defineComponent({
    inheritAttrs: false,
    setup(_props, { attrs }) {
      return () => h(UApp, () => h(component as never, attrs))
    },
  })
}

function wait(ms = 50) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function modal() {
  return new DOMWrapper(document.body)
}

// nuxtUIListbox's transfer mode renders four move buttons (single/all, each direction) as
// plain <button>s with no aria-label, distinguished only by their icon. `transferAll: true`
// (set on both schemas in MongocampUsers.vue) is what makes the "move all" buttons available —
// clicking it is the simplest deterministic way to drive this dual-pane widget in a test,
// versus simulating a drag-and-drop of an individual item.
function transferAllRightButton(scope: DOMWrapper<Element>) {
  return scope.findAll('button').find(b => b.html().includes('chevrons-right'))
}

// FormKit's input ids (input_0, input_1, ...) are assigned from a counter that isn't reset
// per mountSuspended call within a test file, so a hardcoded "#input_0" only reliably means
// "the form's first field" for the very first form mounted in the whole file. Finding by the
// field's own label text is robust regardless of how many forms mounted before it.
function findInputByLabel(scope: DOMWrapper<Element>, labelText: string) {
  const label = scope.findAll('label').find(l => l.text().replace(/\s*\*$/, '') === labelText)
  const id = label?.attributes('for')
  if (!id) throw new Error(`No label found with text "${labelText}"`)
  return scope.find(`#${id}`)
}

const mockListUsers = vi.fn()
const mockAddUser = vi.fn()
const mockUpdateUser = vi.fn()
const mockSetUserDisabled = vi.fn()
const mockInviteUser = vi.fn()
const mockDeleteUser = vi.fn()
const mockUpdateUserRoles = vi.fn()
const mockUpdateUserPassword = vi.fn()
const mockListRoles = vi.fn()
const mockRegenerateUserApiKey = vi.fn()

// Mocking mechanism proven in phase 2 (04-component-test-coverage) — see MongocampRoles.test.ts.
vi.mock('../../src/runtime/composables/useMongocampAdmin', () => ({
  default: () => ({
    listUsers: mockListUsers,
    addUser: mockAddUser,
    updateUser: mockUpdateUser,
    setUserDisabled: mockSetUserDisabled,
    inviteUser: mockInviteUser,
    deleteUser: mockDeleteUser,
    updateUserRoles: mockUpdateUserRoles,
    updateUserPassword: mockUpdateUserPassword,
    listRoles: mockListRoles,
    regenerateUserApiKey: mockRegenerateUserApiKey,
  }),
}))

// server 3.1 capabilities: the announced registration mode decides Invite when the prop is unset
const capabilities = vi.hoisted(() => ({ registration: 'off' as string, load: vi.fn(async () => {}) }))
vi.mock('../../src/runtime/composables/useMongocampLimits', async () => {
  const { computed } = await import('vue')
  return { useMongocampLimits: () => ({ authFeatures: computed(() => ({ registration: capabilities.registration })), load: capabilities.load }) }
})

// the signed-in user — bulk delete must not let them select their own row
mockNuxtImport('useMongocampStorage', () => () => ({ value: { profile: { user: 'alice@example.com' } } }))

// "who am I": the signed-in user by default; the proxy-mode tests switch it to the api key's user
const { self } = vi.hoisted(() => ({ self: { proxy: false, userId: 'alice@example.com', status: 'ready' } }))
mockNuxtImport('useMongocampSelf', () => () => ({
  userId: { get value() { return self.userId } },
  status: { get value() { return self.status } },
  load: async () => {},
}))
mockNuxtImport('useMongocampProxyMode', () => () => self.proxy)

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(self, { proxy: false, userId: 'alice@example.com', status: 'ready' })
  mockListUsers.mockResolvedValue([])
  mockListRoles.mockResolvedValue([])
})

describe('MongocampUsers', () => {
  it('hideRefresh removes the reload button; the toolbar slot and refresh() are there for the page', async () => {
    const exposed: { current: { refresh?: () => unknown } | null } = { current: null }
    const mountWith = (hideRefresh: boolean) => mountSuspended(defineComponent({
      setup: () => () => h(UApp, () => h(
        MongocampUsers,
        { hideRefresh, ref: (el: unknown) => { exposed.current = el as typeof exposed.current } },
        { toolbar: () => h('button', { 'data-test': 'page-button' }, 'Mine') },
      )),
    }), { route: '/' })

    const shown = await mountWith(false)
    await new Promise(resolve => setTimeout(resolve, 50))
    const reloadButtons = shown.findAll('button').filter(button => button.find('[class*="refresh-cw"]').exists()).length
    expect(reloadButtons).toBeGreaterThan(0)

    const hidden = await mountWith(true)
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(hidden.findAll('button').filter(button => button.find('[class*="refresh-cw"]').exists())).toHaveLength(reloadButtons - 1)
    expect(hidden.find('[data-test="page-button"]').exists()).toBe(true)
    expect(typeof exposed.current?.refresh).toBe('function')
  })

  it('hideHeading removes the heading and keeps the toolbar', async () => {
    const shown = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
    expect(shown.find('h2').exists()).toBe(true)

    const hidden = await mountSuspended(withUApp(MongocampUsers), { route: '/', props: { hideHeading: true } })
    expect(hidden.find('h2').exists()).toBe(false)
    expect(hidden.find('button[aria-label="Refresh"]').exists()).toBe(true)
  })

  it('carries its root class and part attributes for app stylesheets', async () => {
    mockListUsers.mockResolvedValueOnce([{ user: 'bob@example.com', isAdmin: false, roles: [] }])
    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
    const root = component.find('.mongocamp-users')
    expect(root.exists()).toBe(true)
    for (const part of ['heading', 'toolbar', 'table', 'row-actions']) {
      expect(root.find(`[data-mongocamp-part="${part}"]`).exists(), part).toBe(true)
    }
  })

  it('restyles its row actions and toolbar from the app config at runtime, without a remount', async () => {
    mockListUsers.mockResolvedValueOnce([{ user: 'bob@example.com', isAdmin: false, roles: [] }])
    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
    const editButton = () => component.find('[data-mongocamp-part="row-actions"] button[aria-label="Edit user"]')
    const refreshButton = () => component.find('button[aria-label="Refresh"]')
    const before = { edit: editButton().classes().join(' '), refresh: refreshButton().classes().join(' ') }

    try {
      updateAppConfig({ nuxtUiMongocamp: { ui: { iconButton: { variant: 'outline' }, toolbarButton: { variant: 'solid' } } } })
      await flushPromises()
      expect(editButton().classes().join(' ')).not.toBe(before.edit)
      expect(editButton().classes()).toContain('ring')
      expect(refreshButton().classes().join(' ')).not.toBe(before.refresh)
    }
    finally {
      (useAppConfig() as { nuxtUiMongocamp?: unknown }).nuxtUiMongocamp = { ui: structuredClone(DEFAULT_UI) }
    }
    await flushPromises()
    expect(editButton().classes().join(' ')).toBe(before.edit)
  })

  it('fetches users and roles on mount and renders users from the mocked composable', async () => {
    mockListUsers.mockResolvedValueOnce([
      { user: 'alice@example.com', isAdmin: true, roles: [] },
      { user: 'bob@example.com', isAdmin: false, roles: ['support'] },
    ])

    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })

    expect(mockListUsers).toHaveBeenCalledWith('')
    expect(mockListRoles).toHaveBeenCalledWith()
    expect(component.text()).toContain('alice@example.com')
    expect(component.text()).toContain('bob@example.com')
  })

  describe('paging', () => {
    // u01 … u30, listed in reverse so the table's sort has something to do
    const many = Array.from({ length: 30 }, (_, i) => ({ user: `u${String(30 - i).padStart(2, '0')}@example.com`, isAdmin: false, roles: [] }))
    const shownUsers = (component: { findAll: (s: string) => { text: () => string }[] }) =>
      component.findAll('tbody tr').map(tr => tr.text().match(/u\d\d@example\.com/)?.[0]).filter(Boolean)

    it('shows 25 users a page with a pager, and the rest on the next page', async () => {
      mockListUsers.mockResolvedValue(many)
      const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
      await flushPromises()

      expect(shownUsers(component)).toHaveLength(25)
      const pageTwo = component.findAll('button').find(b => b.text() === '2')
      expect(pageTwo).toBeDefined()
      await pageTwo!.trigger('click')
      await flushPromises()
      expect(shownUsers(component)).toHaveLength(5)
    })

    it('shows no pager for a list that fits on one page', async () => {
      mockListUsers.mockResolvedValue(many.slice(0, 3))
      const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
      await flushPromises()
      expect(component.findAll('button').some(b => b.text() === '2')).toBe(false)
    })
  })

  describe('server proxy mode: the api key\'s own user', () => {
    const users = [
      { user: 'alice@example.com', isAdmin: true, roles: [] },
      { user: 'key-user', isAdmin: true, roles: ['adminRole'] },
    ]
    const regenerate = (component: { findAll: (s: string) => { attributes: (n: string) => string | undefined }[] }) => component.findAll('[aria-label="Regenerate API key"]')

    it('protects the key user\'s row: no delete, no new api key, not selectable — and says why', async () => {
      Object.assign(self, { proxy: true, userId: 'key-user', status: 'ready' })
      mockListUsers.mockResolvedValue(users)
      const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
      await flushPromises()

      const deletes = component.findAll('[aria-label="Delete user"]')
      expect(deletes[0]!.attributes('disabled')).toBeUndefined()
      expect(deletes[1]!.attributes('disabled')).toBeDefined()
      expect(regenerate(component)).toHaveLength(1)
      expect(component.findAll('[title="This is the user of the server\'s api key"]').length).toBeGreaterThan(0)
      // its roles decide what the proxy may do: no edit either
      const edits = component.findAll('[aria-label="Edit user"]')
      expect(edits[0]!.attributes('disabled')).toBeUndefined()
      expect(edits[1]!.attributes('disabled')).toBeDefined()
      const checkboxes = component.findAll('tbody [role="checkbox"]')
      expect(checkboxes[1]!.attributes('disabled')).toBeDefined()
      expect(checkboxes[0]!.attributes('disabled')).toBeUndefined()
    })

    it('while the key user is not known yet, delete and new api key wait on every row', async () => {
      Object.assign(self, { proxy: true, userId: '', status: 'loading' })
      mockListUsers.mockResolvedValue(users)
      const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
      await flushPromises()

      for (const button of component.findAll('[aria-label="Delete user"]')) expect(button.attributes('disabled')).toBeDefined()
      for (const button of regenerate(component)) expect(button.attributes('disabled')).toBeDefined()
    })

    it('when the key user cannot be found out, nothing is protected (as before — the proxy guide warns)', async () => {
      Object.assign(self, { proxy: true, userId: '', status: 'failed' })
      mockListUsers.mockResolvedValue(users)
      const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
      await flushPromises()

      for (const button of component.findAll('[aria-label="Delete user"]')) expect(button.attributes('disabled')).toBeUndefined()
      expect(regenerate(component)).toHaveLength(2)
    })
  })

  describe('deleting your own account', () => {
    const users = [
      { user: 'alice@example.com', isAdmin: true, roles: [] }, // the signed-in user, see useMongocampStorage above
      { user: 'bob@example.com', isAdmin: false, roles: [] },
    ]

    it('disables the signed-in user\'s row delete button and says why, but leaves other rows alone', async () => {
      mockListUsers.mockResolvedValue(users)
      const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
      await flushPromises()

      const buttons = component.findAll('[aria-label="Delete user"]')
      expect(buttons).toHaveLength(2)
      expect(buttons[0]!.attributes('disabled')).toBeDefined()
      expect(buttons[1]!.attributes('disabled')).toBeUndefined()
      expect(component.findAll('[title="You cannot delete your own account"]').length).toBeGreaterThan(0)
    })

    it('does not open a delete dialog for the signed-in user, while another user\'s still opens one', async () => {
      mockListUsers.mockResolvedValue(users)
      const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
      await flushPromises()
      const buttons = component.findAll('[aria-label="Delete user"]')

      await buttons[0]!.trigger('click')
      await wait()
      expect(modal().text()).not.toContain('Delete User')

      await buttons[1]!.trigger('click')
      await wait()
      expect(modal().text()).toContain('bob@example.com')
      expect(mockDeleteUser).not.toHaveBeenCalled()
    })
  })

  describe('single-row delete', () => {
    const fetchError = Object.assign(new Error('The request failed'), { name: 'FetchError' })

    async function openDelete() {
      mockListUsers.mockResolvedValue([{ user: 'bob@example.com', isAdmin: false, roles: [] }])
      const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
      await flushPromises()
      await component.find('[aria-label="Delete user"]').trigger('click')
      await wait()
      return component
    }

    const confirm = () => modal().findAll('button').find(b => b.text() === 'Delete')

    it('deletes after confirming, reloads, then emits changed', async () => {
      const component = await openDelete()
      expect(mockDeleteUser).not.toHaveBeenCalled()

      await confirm()?.trigger('click')
      await flushPromises()

      expect(mockDeleteUser).toHaveBeenCalledWith('bob@example.com')
      expect(mockListUsers).toHaveBeenCalledTimes(2)
      expect(component.findComponent(MongocampUsers).emitted('changed')).toHaveLength(1)
    })

    it('keeps the dialog open and says why when the server refuses, instead of failing silently', async () => {
      const component = await openDelete()
      mockDeleteUser.mockRejectedValueOnce(fetchError)

      await confirm()?.trigger('click')
      await flushPromises()

      expect(component.findComponent(MongocampUsers).emitted('changed')).toBeUndefined()

      expect(modal().text()).toContain('Delete User')
      expect(modal().text()).toContain('could not be reached')
      expect(mockListUsers).toHaveBeenCalledTimes(1) // nothing was deleted, so nothing is reloaded
    })

    it('lets the user try again after a refusal', async () => {
      await openDelete()
      mockDeleteUser.mockRejectedValueOnce(fetchError)
      await confirm()?.trigger('click')
      await flushPromises()
      expect(modal().text()).toContain('could not be reached')

      await confirm()?.trigger('click')
      await flushPromises()

      expect(mockDeleteUser).toHaveBeenCalledTimes(2)
      expect(mockListUsers).toHaveBeenCalledTimes(2)
      expect(modal().text()).not.toContain('could not be reached')
    })

    it('shows a permission message for a 403 and clears a stale error when reopened', async () => {
      const component = await openDelete()
      mockDeleteUser.mockRejectedValueOnce({ name: 'ResponseError', response: { status: 403 } })
      await confirm()?.trigger('click')
      await flushPromises()
      expect(modal().text()).toContain('You do not have permission to do this.')

      await modal().findAll('button').find(b => b.text() === 'Cancel')?.trigger('click')
      await wait(400)
      await component.find('[aria-label="Delete user"]').trigger('click')
      await wait()

      expect(modal().text()).not.toContain('You do not have permission')
    })
  })

  describe('bulk delete', () => {
    const users = [
      { user: 'alice@example.com', isAdmin: true, roles: [] },
      { user: 'bob@example.com', isAdmin: false, roles: [] },
      { user: 'carol@example.com', isAdmin: false, roles: [] },
    ]

    async function selectBobAndCarol() {
      mockListUsers.mockResolvedValue(users)
      const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
      await flushPromises()
      const boxes = component.findAll('[aria-label="Select row"]')
      await boxes[1]!.trigger('click')
      await boxes[2]!.trigger('click')
      return component
    }

    it('does not let the signed-in user select their own row', async () => {
      mockListUsers.mockResolvedValue(users)
      const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
      await flushPromises()

      const boxes = component.findAll('[aria-label="Select row"]')
      expect(boxes[0]!.attributes('disabled')).toBeDefined()
      expect(boxes[1]!.attributes('disabled')).toBeUndefined()
    })

    it('explains why the signed-in user\'s checkbox is disabled', async () => {
      mockListUsers.mockResolvedValue(users)
      const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
      await flushPromises()

      // the checkbox and the row's delete button both carry the explanation
      expect(component.findAll('[title="You cannot delete your own account"]')).toHaveLength(2)
    })

    it('select-all skips the signed-in user too, so a bulk delete can never include them', async () => {
      mockListUsers.mockResolvedValue(users)
      const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
      await flushPromises()

      await component.find('[aria-label="Select all rows on this page"]').trigger('click')
      expect(component.text()).toContain('2 selected')

      await component.findAll('button').find(b => b.text() === 'Delete selected')?.trigger('click')
      await wait()
      await modal().findAll('button').find(b => b.text() === 'Delete 2')?.trigger('click')
      await flushPromises()

      expect(mockDeleteUser.mock.calls.map(c => c[0]).sort()).toEqual(['bob@example.com', 'carol@example.com'])
    })

    it('shows how many rows are selected and deletes exactly those after confirming, then reloads', async () => {
      const component = await selectBobAndCarol()
      expect(component.text()).toContain('2 selected')

      await component.findAll('button').find(b => b.text() === 'Delete selected')?.trigger('click')
      await wait()
      expect(mockDeleteUser).not.toHaveBeenCalled() // nothing is deleted before confirming
      expect(modal().text()).toContain('bob@example.com')

      await modal().findAll('button').find(b => b.text() === 'Delete 2')?.trigger('click')
      await flushPromises()

      expect(mockDeleteUser.mock.calls.map(c => c[0]).sort()).toEqual(['bob@example.com', 'carol@example.com'])
      expect(mockListUsers).toHaveBeenCalledTimes(2)
      expect(component.text()).not.toContain('selected')
    })

    it('on a partial failure keeps the failed user selected and says what went wrong', async () => {
      mockDeleteUser.mockImplementation(async (id: string) => {
        if (id === 'carol@example.com') throw new Error('forbidden')
      })
      const component = await selectBobAndCarol()

      await component.findAll('button').find(b => b.text() === 'Delete selected')?.trigger('click')
      await wait()
      await modal().findAll('button').find(b => b.text() === 'Delete 2')?.trigger('click')
      await flushPromises()

      expect(modal().text()).toContain('1 of 2 could not be deleted: forbidden')
      expect(component.text()).toContain('1 selected')
    })

    it('drops the selection when the list is reloaded, so hidden rows can never be deleted', async () => {
      const component = await selectBobAndCarol()
      expect(component.text()).toContain('2 selected')

      await component.find('[aria-label="Refresh"]').trigger('click')
      await flushPromises()

      expect(component.text()).not.toContain('selected')
    })
  })

  it('adds a user: fills the form, transfers a role across, and submits', async () => {
    mockListRoles.mockResolvedValueOnce([{ name: 'admin', isAdmin: true }, { name: 'support', isAdmin: false }])
    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })

    const openAddButton = component.findAll('button').find(b => b.text() === 'Add User')
    await openAddButton?.trigger('click')
    await wait()

    await findInputByLabel(modal(), 'Email').setValue('new@example.com')
    await findInputByLabel(modal(), 'Password').setValue('secret')
    await transferAllRightButton(modal())?.trigger('click')
    await wait()

    await modal().find('button[type="submit"]').trigger('click')
    await flushPromises()

    expect(mockAddUser).toHaveBeenCalledWith('new@example.com', 'secret', '', ['admin', 'support'], { displayName: '', email: '' })
    expect(mockListUsers).toHaveBeenCalledTimes(2)
  })

  it('userIdType text: a user id that is not an email address can be added, the field is labelled User', async () => {
    mockListRoles.mockResolvedValueOnce([{ name: 'support', isAdmin: false }])
    const component = await mountSuspended(defineComponent({ setup: () => () => h(UApp, () => h(MongocampUsers, { userIdType: 'text' })) }), { route: '/' })

    await component.findAll('button').find(b => b.text() === 'Add User')?.trigger('click')
    await wait()
    await findInputByLabel(modal(), 'User').setValue('reporting')
    await findInputByLabel(modal(), 'Password').setValue('secret')
    await wait(200) // FormKit debounces validation before the form is submittable
    await modal().find('button[type="submit"]').trigger('click')
    await flushPromises()

    expect(mockAddUser.mock.calls).toEqual([['reporting', 'secret', '', [], { displayName: '', email: '' }]])
  })

  it('edits a user: opening edit pre-fills roles, submitting updates roles (and password only if provided)', async () => {
    mockListUsers.mockResolvedValueOnce([{ user: 'bob@example.com', isAdmin: false, roles: ['support'] }])
    mockListRoles.mockResolvedValueOnce([{ name: 'admin', isAdmin: true }, { name: 'support', isAdmin: false }])
    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })

    await component.find('[aria-label="Edit user"]').trigger('click')
    await wait()
    expect(modal().text()).toContain('Edit User: bob@example.com')

    await modal().find('button[type="submit"]').trigger('click')
    await flushPromises()

    expect(mockUpdateUserRoles).toHaveBeenCalledWith('bob@example.com', ['support'])
    expect(mockUpdateUserPassword).not.toHaveBeenCalled()
    // nothing of the user fields changed ⇒ no PATCH
    expect(mockUpdateUser).not.toHaveBeenCalled()
  })

  it('edits a user: providing a new password also calls updateUserPassword', async () => {
    mockListUsers.mockResolvedValueOnce([{ user: 'bob@example.com', isAdmin: false, roles: [] }])
    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })

    await component.find('[aria-label="Edit user"]').trigger('click')
    await wait()

    await findInputByLabel(modal(), 'New Password').setValue('newpass')
    await wait()
    await modal().find('button[type="submit"]').trigger('click')
    await flushPromises()

    await vi.waitFor(() => expect(mockUpdateUserPassword).toHaveBeenCalledWith('bob@example.com', 'newpass'), { timeout: 3000 })
  })

  it('deletes a user: confirming the modal calls deleteUser with the user id', async () => {
    mockListUsers.mockResolvedValueOnce([{ user: 'bob@example.com', isAdmin: false, roles: [] }])
    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })

    await component.find('[aria-label="Delete user"]').trigger('click')
    await wait()
    expect(modal().text()).toContain('Are you sure you want to delete user')

    const confirmButton = modal().findAll('button').find(b => b.text() === 'Delete')
    await confirmButton?.trigger('click')
    await flushPromises()

    expect(mockDeleteUser).toHaveBeenCalledWith('bob@example.com')
  })
})

describe('regenerating another user\'s API key', () => {
  const users = [
    { user: 'alice@example.com', isAdmin: true, roles: [] }, // the signed-in user
    { user: 'bob@example.com', isAdmin: false, roles: [] },
  ]
  const regenerateButtons = (component: Awaited<ReturnType<typeof mountSuspended>>) => component.findAll('[aria-label="Regenerate API key"]')
  const dialogButton = (label: string) => modal().findAll('button').find(b => b.text() === label)

  async function openFor(component: Awaited<ReturnType<typeof mountSuspended>>) {
    await regenerateButtons(component)[0]!.trigger('click')
    await wait()
  }

  it('offers the action for other users but not for the signed-in one (they use the account page)', async () => {
    mockListUsers.mockResolvedValue(users)
    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
    await flushPromises()

    expect(regenerateButtons(component)).toHaveLength(1)
  })

  it('explains that the old key stops working and calls nothing until confirmed', async () => {
    mockListUsers.mockResolvedValue(users)
    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
    await flushPromises()

    await openFor(component)

    expect(modal().text()).toContain('bob@example.com')
    expect(modal().text()).toContain('stops working immediately')
    expect(mockRegenerateUserApiKey).not.toHaveBeenCalled()
  })

  it('shows the new key once after confirming, reloads the list, and drops the key when closed', async () => {
    mockListUsers.mockResolvedValue(users)
    mockRegenerateUserApiKey.mockResolvedValueOnce('SECRET-NEW-KEY')
    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
    await flushPromises()
    await openFor(component)
    mockListUsers.mockClear()

    await dialogButton('Regenerate')!.trigger('click')
    await flushPromises()
    await wait()

    expect(mockRegenerateUserApiKey).toHaveBeenCalledWith('bob@example.com')
    expect((modal().find('input[aria-label="New API key"]').element as HTMLInputElement).value).toBe('SECRET-NEW-KEY')
    expect(modal().text()).toContain('shown only once')
    expect(mockListUsers).toHaveBeenCalledTimes(1)

    await dialogButton('Dismiss')!.trigger('click')
    await wait(300)

    expect(document.body.innerHTML).not.toContain('SECRET-NEW-KEY')
  })

  it('does not show the key again when the modal is reopened for the same user', async () => {
    mockListUsers.mockResolvedValue(users)
    mockRegenerateUserApiKey.mockResolvedValueOnce('SECRET-NEW-KEY')
    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
    await flushPromises()
    await openFor(component)
    await dialogButton('Regenerate')!.trigger('click')
    await flushPromises()
    await wait()
    await dialogButton('Dismiss')!.trigger('click')
    await wait(300)

    await openFor(component)

    expect(document.body.innerHTML).not.toContain('SECRET-NEW-KEY')
    expect(modal().text()).toContain('stops working immediately')
  })

  it('stays open with the reason and shows no key when the server refuses', async () => {
    mockListUsers.mockResolvedValue(users)
    mockRegenerateUserApiKey.mockRejectedValueOnce(Object.assign(new Error('nope'), { response: { status: 403 } }))
    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
    await flushPromises()
    await openFor(component)

    await dialogButton('Regenerate')!.trigger('click')
    await flushPromises()
    await wait()

    expect(modal().text()).toContain('You do not have permission to do this.')
    expect(modal().find('input[aria-label="New API key"]').exists()).toBe(false)
    expect(dialogButton('Regenerate')).toBeDefined()
  })
})

describe('user details drawer', () => {
  const bob = {
    user: 'bob@example.com',
    isAdmin: false,
    apiKey: 'BOB-SECRET-KEY',
    roles: ['support', 'manager'],
    grants: [{ name: 'orders', read: true, write: false, administrate: false, grantType: 'COLLECTION' }],
  }

  async function open(rows: unknown[]) {
    mockListUsers.mockResolvedValue(rows)
    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
    await flushPromises()
    await component.find('[aria-label="Details"]').trigger('click')
    await wait()
    return component
  }

  it('shows roles and effective grants from the list row, with no extra API call', async () => {
    await open([bob])

    expect(modal().text()).toContain('User: bob@example.com')
    expect(modal().text()).toContain('support')
    expect(modal().text()).toContain('manager')
    expect(modal().text()).toContain('orders')
    expect(mockListUsers).toHaveBeenCalledTimes(1)
  })

  it('never shows the API key the row carries', async () => {
    await open([bob])

    expect(document.body.innerHTML).not.toContain('BOB-SECRET-KEY')
  })

  it('says so when the user has no roles and no grants', async () => {
    await open([{ user: 'carol@example.com', isAdmin: false, roles: [], grants: [] }])

    expect(modal().text()).toContain('No roles assigned')
    expect(modal().text()).toContain('No grants yet')
  })

  it('does not alter the list row it was opened from', async () => {
    const row = structuredClone(bob)
    await open([row])

    expect(row).toEqual(bob)
  })

  it('a failed load shows the error alone, without "No users found"', async () => {
    mockListUsers.mockRejectedValueOnce(Object.assign(new Error('The request failed'), { name: 'FetchError' }))
    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
    await flushPromises()
    expect(component.find('[data-mongocamp-part="error"]').exists()).toBe(true)
    expect(component.text()).not.toContain('No users found')
  })
})

describe('user fields (server 3.0)', () => {
  const bob = { user: 'bob', isAdmin: false, roles: [], displayName: 'Bob Builder', email: 'bob@example.com', emailVerified: false, lastLoginAt: new Date('2026-12-04T10:00:00Z') }
  const carol = { user: 'carol', isAdmin: false, roles: [], disabled: true }

  it('shows display name and e-mail under the id, state badges and the last login', async () => {
    mockListUsers.mockResolvedValue([bob, carol])
    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
    await flushPromises()
    const rows = component.findAll('tbody tr')
    expect(rows[0]!.text()).toContain('Bob Builder · bob@example.com')
    expect(rows[0]!.text()).toContain('Not verified')
    expect(rows[0]!.text()).toContain(new Date('2026-12-04T10:00:00Z').toLocaleString())
    expect(rows[1]!.text()).toContain('Disabled')
    expect(rows[1]!.text()).toContain('Never')
  })

  it('an edit sends only the changed fields first, then roles', async () => {
    mockListUsers.mockResolvedValue([bob])
    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
    await flushPromises()
    await component.find('[aria-label="Edit user"]').trigger('click')
    await wait()
    expect((findInputByLabel(modal(), 'E-mail address').element as HTMLInputElement).value).toBe('bob@example.com')
    await findInputByLabel(modal(), 'Display name').setValue('Robert')
    await wait()
    await modal().find('button[type="submit"]').trigger('click')
    await flushPromises()

    expect(mockUpdateUser).toHaveBeenCalledWith('bob', { displayName: 'Robert' })
    expect(mockUpdateUser.mock.invocationCallOrder[0]).toBeLessThan(mockUpdateUserRoles.mock.invocationCallOrder[0]!)
  })

  it('a refused field change (address taken) keeps the dialog open and changes no roles', async () => {
    mockListUsers.mockResolvedValue([bob])
    mockUpdateUser.mockRejectedValueOnce(new Error('the address is taken'))
    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
    await flushPromises()
    await component.find('[aria-label="Edit user"]').trigger('click')
    await wait()
    await findInputByLabel(modal(), 'E-mail address').setValue('alice@example.com')
    await wait(200)
    await modal().find('button[type="submit"]').trigger('click')
    await flushPromises()
    await wait()

    expect(mockUpdateUser).toHaveBeenCalledWith('bob', { email: 'alice@example.com' })
    expect(mockUpdateUserRoles).not.toHaveBeenCalled()
    expect(modal().text()).toContain('Edit User: bob')
  })

  it('disables a user only after confirming, then reloads and emits changed', async () => {
    mockListUsers.mockResolvedValue([bob])
    mockSetUserDisabled.mockResolvedValue({ ...bob, disabled: true })
    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
    await flushPromises()
    await component.find('[aria-label="Disable user"]').trigger('click')
    await wait()
    expect(mockSetUserDisabled).not.toHaveBeenCalled()
    expect(modal().text()).toContain('every token and session')

    await modal().find('[data-test="confirm-disable"]').trigger('click')
    await flushPromises()
    expect(mockSetUserDisabled).toHaveBeenCalledWith('bob', true)
    expect(mockListUsers).toHaveBeenCalledTimes(2)
  })

  it('enables a disabled user at once; the signed-in user has neither action', async () => {
    mockListUsers.mockResolvedValue([carol, { user: 'alice@example.com', isAdmin: true, roles: [] }])
    mockSetUserDisabled.mockResolvedValue({ ...carol, disabled: false })
    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
    await flushPromises()
    const rows = component.findAll('tbody tr')
    expect(rows[1]!.find('[aria-label="Disable user"]').exists()).toBe(false)
    expect(rows[1]!.find('[aria-label="Enable user"]').exists()).toBe(false)

    await rows[0]!.find('[aria-label="Enable user"]').trigger('click')
    await flushPromises()
    expect(mockSetUserDisabled).toHaveBeenCalledWith('carol', false)
  })

  it('the details drawer shows the fields', async () => {
    mockListUsers.mockResolvedValue([bob])
    const component = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
    await flushPromises()
    await component.find('[aria-label="Details"]').trigger('click')
    await wait()
    const fields = modal().find('[data-test="user-fields"]').text()
    expect(fields).toContain('Bob Builder')
    expect(fields).toContain('bob@example.com')
    expect(fields).toContain('Not verified')
  })
})

describe('invitation (server 3.0)', () => {
  it('without the prop Invite follows the server (3.1: authRegistration:invite); the prop forces it', async () => {
    capabilities.registration = 'off'
    const plain = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
    expect(capabilities.load).toHaveBeenCalled()
    expect(plain.find('[data-test="invite-user"]').exists()).toBe(false)
    capabilities.registration = 'invite'
    const announced = await mountSuspended(withUApp(MongocampUsers), { route: '/' })
    expect(announced.find('[data-test="invite-user"]').exists()).toBe(true)
    const forcedOff = await mountSuspended(defineComponent({ setup: () => () => h(UApp, () => h(MongocampUsers, { invite: false })) }), { route: '/' })
    expect(forcedOff.find('[data-test="invite-user"]').exists()).toBe(false)
    capabilities.registration = 'off'
  })

  it('invites an address with roles, toasts and reloads nothing', async () => {
    mockListRoles.mockResolvedValueOnce([{ name: 'reader', isAdmin: false }])
    mockInviteUser.mockResolvedValue(undefined)
    const component = await mountSuspended(defineComponent({ setup: () => () => h(UApp, () => h(MongocampUsers, { invite: true })) }), { route: '/' })
    await flushPromises()
    await component.find('[data-test="invite-user"]').trigger('click')
    await wait()
    await findInputByLabel(modal(), 'E-mail address').setValue('new@example.org')
    await transferAllRightButton(modal())?.trigger('click')
    await wait(200)
    await modal().find('button[type="submit"]').trigger('click')
    await flushPromises()

    expect(mockInviteUser).toHaveBeenCalledWith('new@example.org', ['reader'])
    expect(mockListUsers).toHaveBeenCalledTimes(1)
    expect(document.body.textContent).toContain('Invitation for new@example.org is sent')
  })

  it('a refusal (for example registration is open, not invite) stays in the dialog', async () => {
    mockInviteUser.mockRejectedValueOnce(new Error('AUTH_REGISTRATION is not invite'))
    const component = await mountSuspended(defineComponent({ setup: () => () => h(UApp, () => h(MongocampUsers, { invite: true })) }), { route: '/' })
    await flushPromises()
    await component.find('[data-test="invite-user"]').trigger('click')
    await wait()
    await findInputByLabel(modal(), 'E-mail address').setValue('new@example.org')
    await wait(200)
    await modal().find('button[type="submit"]').trigger('click')
    await flushPromises()
    await wait()
    expect(mockInviteUser).toHaveBeenCalled()
    expect(modal().text()).toContain('Send invitation')
  })
})
