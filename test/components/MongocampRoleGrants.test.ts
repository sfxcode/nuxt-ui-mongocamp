import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h } from 'vue'
import { DOMWrapper, enableAutoUnmount, flushPromises } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { UApp, USelectMenu } from '#components'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import MongocampRoleGrants from '../../src/runtime/components/MongocampRoleGrants.vue'

// these components are for administrators: the gate (useMongocampAdminGate) lets an admin profile through
mockNuxtImport('useMongocampStorage', () => () => ({ value: { profile: { user: 'admin@example.com', isAdmin: true, roles: [] } } }))

// See test/components/MongocampRoles.test.ts for why each of these helpers is needed.
enableAutoUnmount(afterEach)

function wait(ms = 50) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function modal() {
  return new DOMWrapper(document.body)
}

function withUApp(component: unknown) {
  return defineComponent({
    inheritAttrs: false,
    setup(_props, { attrs }) {
      return () => h(UApp, () => h(component as never, attrs))
    },
  })
}

const mockListRoles = vi.fn()
const mockUpdateRole = vi.fn()
const mockListCollections = vi.fn()

// MongocampRoleGrants.vue imports useMongocampAdmin via a relative path, not a Nuxt
// auto-import — same mocking mechanism as test/components/MongocampRoles.test.ts.
vi.mock('../../src/runtime/composables/useMongocampAdmin', () => ({
  default: () => ({
    listRoles: mockListRoles,
    updateRole: mockUpdateRole,
    listCollections: mockListCollections,
  }),
}))

beforeEach(() => {
  vi.clearAllMocks()
  mockListCollections.mockResolvedValue([])
})

describe('MongocampRoleGrants', () => {
  it('hideRefresh removes the reload button; the toolbar slot and refresh() are there for the page', async () => {
    const exposed: { current: { refresh?: () => unknown } | null } = { current: null }
    const mountWith = (hideRefresh: boolean) => mountSuspended(defineComponent({
      setup: () => () => h(UApp, () => h(
        MongocampRoleGrants,
        { roleName: 'support', hideRefresh, ref: (el: unknown) => { exposed.current = el as typeof exposed.current } },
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
    const shown = await mountSuspended(withUApp(MongocampRoleGrants), { route: '/', props: { roleName: 'support' } })
    expect(shown.find('h2').exists()).toBe(true)

    const hidden = await mountSuspended(withUApp(MongocampRoleGrants), { route: '/', props: { hideHeading: true, roleName: 'support' } })
    expect(hidden.find('h2').exists()).toBe(false)
    expect(hidden.find('button[aria-label="Refresh"]').exists()).toBe(true)
  })

  it('fetches the named role on mount and renders its grants', async () => {
    mockListRoles.mockResolvedValueOnce([
      { name: 'other', isAdmin: false, collectionGrants: [] },
      { name: 'support', isAdmin: false, collectionGrants: [{ name: 'users', read: true, write: false, administrate: false, grantType: 'COLLECTION' }] },
    ])

    const component = await mountSuspended(withUApp(MongocampRoleGrants), {
      route: '/',
      props: { roleName: 'support' },
    })
    await flushPromises()

    expect(component.text()).toContain('Grants: support')
    expect(component.text()).toContain('users')
  })

  it('shows an error alert when loading the role fails, and the empty state once the retry returns no grants', async () => {
    mockListRoles.mockRejectedValueOnce(Object.assign(new Error('The request failed'), { name: 'FetchError' }))
    mockListRoles.mockResolvedValueOnce([{ name: 'support', isAdmin: false, collectionGrants: [] }])

    const component = await mountSuspended(withUApp(MongocampRoleGrants), {
      route: '/',
      props: { roleName: 'support' },
    })
    await flushPromises()
    expect(component.text()).toContain('Failed to load data')
    expect(component.text()).not.toContain('No grants yet')

    await component.findAll('button').find(b => b.text() === 'Retry')?.trigger('click')
    await flushPromises()
    expect(component.text()).not.toContain('Failed to load data')
    expect(component.text()).toContain('No grants yet')
  })

  it('says a role does not exist instead of offering an empty, editable grant list', async () => {
    mockListRoles.mockResolvedValueOnce([{ name: 'other', isAdmin: false, collectionGrants: [] }])

    const component = await mountSuspended(withUApp(MongocampRoleGrants), { route: '/', props: { roleName: 'gone' } })
    await flushPromises()

    expect(component.find('[data-test="role-not-found"]').text()).toContain('There is no role gone')
    expect(component.find('table').exists()).toBe(false)
    expect(component.findAll('button').some(b => b.text() === 'Add Grant')).toBe(false)
    expect(component.text()).not.toContain('No grants yet')
  })

  describe('confirms saves that have no dialog of their own', () => {
    const usersGrant = { name: 'users', read: true, write: false, administrate: false, grantType: 'COLLECTION' }

    it('a removed grant', async () => {
      mockListRoles.mockResolvedValue([{ name: 'support', isAdmin: false, collectionGrants: [{ ...usersGrant }] }])
      mockUpdateRole.mockResolvedValueOnce(undefined)
      const component = await mountSuspended(withUApp(MongocampRoleGrants), { route: '/', props: { roleName: 'support' } })
      await flushPromises()

      await component.findAll('[aria-label="Remove grant"]')[0]!.trigger('click')
      await flushPromises()
      await vi.waitFor(() => expect(modal().text()).toContain('support no longer has a grant for users.'))
    })

    it('read grants added for every collection without one', async () => {
      mockListRoles.mockResolvedValue([{ name: 'support', isAdmin: false, collectionGrants: [{ ...usersGrant }] }])
      mockListCollections.mockResolvedValue(['users', 'orders', 'carts', 'mc_users'])
      mockUpdateRole.mockResolvedValueOnce(undefined)
      const component = await mountSuspended(withUApp(MongocampRoleGrants), { route: '/', props: { roleName: 'support' } })
      await flushPromises()

      await component.findAll('button').find(b => b.text() === 'Add all read-only')!.trigger('click')
      await flushPromises()
      expect(mockUpdateRole.mock.calls[0]![2].map((g: { name: string }) => g.name)).toEqual(['users', 'orders', 'carts'])
      await vi.waitFor(() => expect(modal().text()).toContain('support can now read 2 more collections.'))
    })
  })

  describe('when saving fails', () => {
    const fetchError = Object.assign(new Error('The request failed'), { name: 'FetchError' })
    const usersGrant = { name: 'users', read: true, write: false, administrate: false, grantType: 'COLLECTION' }
    const ordersGrant = { name: 'orders', read: true, write: true, administrate: false, grantType: 'COLLECTION' }

    async function mountRole(grants: unknown[] = [usersGrant, ordersGrant]) {
      mockListRoles.mockResolvedValue([{ name: 'support', isAdmin: false, collectionGrants: grants.map(g => ({ ...(g as object) })) }])
      const component = await mountSuspended(withUApp(MongocampRoleGrants), {
        route: '/',
        props: { roleName: 'support' },
      })
      await flushPromises()
      return component
    }

    it('keeps the grant in the table and shows why when a remove is refused', async () => {
      const component = await mountRole()
      mockUpdateRole.mockRejectedValueOnce(fetchError)

      await component.findAll('[aria-label="Remove grant"]')[0]!.trigger('click')
      await flushPromises()

      // the server still has both grants, so the table must too
      expect(component.text()).toContain('users')
      expect(component.text()).toContain('orders')
      expect(component.text()).toContain('could not be reached')
    })

    it('does not show an edit the server refused: the dialog stays open with the reason and the table is unchanged', async () => {
      const component = await mountRole([usersGrant])
      mockUpdateRole.mockRejectedValueOnce(fetchError)
      expect(component.find('tbody').text().match(/Yes/g)).toHaveLength(1) // only "read" is granted

      await component.find('[aria-label="Edit grant"]').trigger('click')
      await wait()
      await modal().findAll('button[role="switch"]')[1]!.trigger('click') // also grant "write"
      await wait() // FormKit debounces validation — a submit before it settles is ignored
      await modal().find('form').trigger('submit')
      await flushPromises()

      expect(modal().text()).toContain('Edit Grant: users')
      expect(modal().text()).toContain('could not be reached')
      expect(component.find('tbody').text().match(/Yes/g)).toHaveLength(1) // still only "read"
    })

    it('does not add a grant the server refused: the dialog stays open with the reason and the table is unchanged', async () => {
      mockListCollections.mockResolvedValue(['users', 'orders'])
      const component = await mountRole([usersGrant])
      mockUpdateRole.mockRejectedValueOnce(fetchError)

      await component.findAll('button').find(b => b.text() === 'Add Grant')?.trigger('click')
      await wait()
      // USelectMenu is generic, so the overload resolves to a DOM wrapper type although it finds the component
      const select = component.findComponent(USelectMenu) as unknown as VueWrapper
      select.vm.$emit('update:modelValue', 'orders')
      await wait()
      await modal().find('form').trigger('submit')
      await flushPromises()

      expect(mockUpdateRole).toHaveBeenCalled() // the form did submit
      expect(modal().text()).toContain('could not be reached')
      expect(component.find('tbody').text()).not.toContain('orders')
    })

    it('saves again from the last state the server confirmed after a refusal', async () => {
      const component = await mountRole()
      mockUpdateRole.mockRejectedValueOnce(fetchError)
      await component.findAll('[aria-label="Remove grant"]')[0]!.trigger('click')
      await flushPromises()

      await component.findAll('[aria-label="Remove grant"]')[1]!.trigger('click') // remove "orders" instead
      await flushPromises()

      // the failed removal of "users" must not leak into this save
      expect(mockUpdateRole).toHaveBeenLastCalledWith('support', false, [expect.objectContaining({ name: 'users' })])
      // one refused save, one accepted: changed fires for the accepted one only
      expect(component.findComponent(MongocampRoleGrants).emitted('changed')).toHaveLength(1)
    })
  })

  describe('add all read-only', () => {
    const usersGrant = { name: 'users', read: true, write: true, administrate: false, grantType: 'COLLECTION' }

    async function mountRole() {
      mockListRoles.mockResolvedValue([{ name: 'support', isAdmin: false, collectionGrants: [{ ...usersGrant }] }])
      const component = await mountSuspended(withUApp(MongocampRoleGrants), { route: '/', props: { roleName: 'support' } })
      await flushPromises()
      return component
    }

    const addAllButton = (component: Awaited<ReturnType<typeof mountRole>>) =>
      component.findAll('button').find(b => b.text() === 'Add all read-only')!

    it('grants read-only access to collections without a grant, skipping mc_ collections and keeping existing grants', async () => {
      mockListCollections.mockResolvedValue(['users', 'orders', 'mc_users', 'mc_jobs', 'items'])
      const component = await mountRole()

      await addAllButton(component).trigger('click')
      await flushPromises()

      expect(mockUpdateRole).toHaveBeenCalledWith('support', false, [
        usersGrant,
        { name: 'orders', read: true, write: false, administrate: false, grantType: 'COLLECTION' },
        { name: 'items', read: true, write: false, administrate: false, grantType: 'COLLECTION' },
      ])
    })

    it('is disabled when only granted and mc_ collections are left', async () => {
      mockListCollections.mockResolvedValue(['users', 'mc_users'])
      const component = await mountRole()

      expect(addAllButton(component).attributes('disabled')).toBeDefined()
    })
  })

  it('removes a grant: clicking remove calls updateRole with the remaining grants and does not mutate the fetched API response', async () => {
    const originalGrants = [
      { name: 'users', read: true, write: false, administrate: false, grantType: 'COLLECTION' },
      { name: 'orders', read: true, write: true, administrate: false, grantType: 'COLLECTION' },
    ]
    mockListRoles.mockResolvedValueOnce([{ name: 'support', isAdmin: false, collectionGrants: originalGrants }])

    const component = await mountSuspended(withUApp(MongocampRoleGrants), {
      route: '/',
      props: { roleName: 'support' },
    })
    await flushPromises()

    const removeButtons = component.findAll('[aria-label="Remove grant"]')
    await removeButtons[0]!.trigger('click')
    await flushPromises()

    expect(mockUpdateRole).toHaveBeenCalledWith('support', false, [
      { name: 'orders', read: true, write: true, administrate: false, grantType: 'COLLECTION' },
    ])
    // The component must clone grants on fetch (not hold a live reference into the mocked API
    // response) — otherwise splicing the component's own array would also mutate this array.
    expect(originalGrants).toHaveLength(2)
  })

  it('edits a grant: submitting the edit form round-trips the existing grant values via a full-array updateRole call', async () => {
    mockListRoles.mockResolvedValueOnce([
      { name: 'support', isAdmin: false, collectionGrants: [{ name: 'users', read: true, write: false, administrate: false, grantType: 'COLLECTION' }] },
    ])

    const component = await mountSuspended(withUApp(MongocampRoleGrants), {
      route: '/',
      props: { roleName: 'support' },
    })
    await flushPromises()

    await component.find('[aria-label="Edit grant"]').trigger('click')
    await wait()
    expect(modal().text()).toContain('Edit Grant: users')

    await modal().find('form').trigger('submit')
    await flushPromises()

    expect(mockUpdateRole).toHaveBeenCalledWith('support', false, [
      { name: 'users', read: true, write: false, administrate: false, grantType: 'COLLECTION' },
    ])
  })

  // plan 36: server 2.6 opens a bucket's files only with BUCKET / BUCKET_META grants
  describe('collections and buckets', () => {
    const g = (name: string, grantType: string, read = true, write = false, administrate = false) => ({ name, read, write, administrate, grantType })
    const NAMES = ['orders', 'items', 'photos.files', 'photos.chunks', 'images.files', 'images.chunks', 'mc_users']

    async function mountWith(grants: ReturnType<typeof g>[]) {
      mockListRoles.mockResolvedValue([{ name: 'support', isAdmin: false, collectionGrants: grants }])
      mockListCollections.mockResolvedValue(NAMES)
      mockUpdateRole.mockResolvedValue(undefined)
      const component = await mountSuspended(withUApp(MongocampRoleGrants), { route: '/', props: { roleName: 'support' } })
      await flushPromises()
      await wait()
      return component
    }
    const section = (c: VueWrapper, name: string) => c.find(`[data-test="grants-${name}"]`)
    const button = (c: VueWrapper, label: string) => c.findAll('button').find(b => b.text() === label)!

    it('lists collection grants and bucket grants in their own sections, and flags a collection grant on a bucket part', async () => {
      const c = await mountWith([g('orders', 'COLLECTION'), g('photos', 'BUCKET'), g('images', 'BUCKET_META'), g('photos.files', 'COLLECTION')])
      expect(section(c, 'collections').text()).toContain('orders')
      expect(section(c, 'collections').text()).toContain('photos.files')
      expect(section(c, 'collections').text()).toContain('does not open the bucket\'s files')
      expect(section(c, 'buckets').findAll('tbody tr').map(tr => tr.text())).toEqual([
        expect.stringContaining('photos'),
        expect.stringContaining('images'),
      ])
      expect(section(c, 'buckets').text()).toContain('bucket + files')
    })

    it('offers only ordinary collections in Add Grant', async () => {
      const c = await mountWith([g('orders', 'COLLECTION')])
      await button(c, 'Add Grant').trigger('click')
      await wait()
      const select = c.findComponent(USelectMenu) as unknown as VueWrapper
      expect((select.props() as Record<string, unknown>).items).toEqual(['items', 'mc_users'])
    })

    it('Add all read-only for collections skips the bucket parts', async () => {
      const c = await mountWith([])
      await button(c, 'Add all read-only').trigger('click')
      await flushPromises()
      expect(mockUpdateRole.mock.calls[0]![2].map((grant: { name: string }) => grant.name)).toEqual(['orders', 'items'])
    })

    it('adds a bucket grant — and with "also the files collection" a bucket + files grant', async () => {
      const c = await mountWith([g('photos', 'BUCKET')])
      await button(c, 'Add bucket grant').trigger('click')
      await wait()
      const select = c.findComponent(USelectMenu) as unknown as VueWrapper
      expect((select.props() as Record<string, unknown>).items).toEqual(['images'])
      select.vm.$emit('update:modelValue', 'images')
      await wait()
      const switches = modal().findAll('[role="dialog"] [role="switch"]')
      await switches[0]!.trigger('click') // read
      await switches[3]!.trigger('click') // also the files collection
      await wait(200)
      await modal().find('[role="dialog"] form').trigger('submit')
      await flushPromises()
      expect(mockUpdateRole).toHaveBeenCalledWith('support', false, [
        g('photos', 'BUCKET'),
        { name: 'images', read: true, write: false, administrate: false, grantType: 'BUCKET_META' },
      ])
    })

    it('Add all read-only for buckets grants every bucket without a bucket grant', async () => {
      const c = await mountWith([g('photos', 'BUCKET_META')])
      await section(c, 'buckets').findAll('button').find(b => b.text() === 'Add all read-only')!.trigger('click')
      await flushPromises()
      expect(mockUpdateRole).toHaveBeenCalledWith('support', false, [
        g('photos', 'BUCKET_META'),
        { name: 'images', read: true, write: false, administrate: false, grantType: 'BUCKET' },
      ])
    })

    it('edits a bucket grant and can turn it into a bucket + files grant', async () => {
      const c = await mountWith([g('orders', 'COLLECTION'), g('photos', 'BUCKET')])
      await section(c, 'buckets').find('[aria-label="Edit grant"]').trigger('click')
      await wait()
      const switches = modal().findAll('[role="dialog"] [role="switch"]')
      await switches[3]!.trigger('click') // also the files collection
      await wait(200)
      await modal().find('[role="dialog"] form').trigger('submit')
      await flushPromises()
      expect(mockUpdateRole).toHaveBeenCalledWith('support', false, [g('orders', 'COLLECTION'), g('photos', 'BUCKET_META')])
    })

    it('shows no bucket section when there is no bucket and no bucket grant', async () => {
      mockListRoles.mockResolvedValue([{ name: 'support', isAdmin: false, collectionGrants: [g('orders', 'COLLECTION')] }])
      mockListCollections.mockResolvedValue(['orders'])
      const c = await mountSuspended(withUApp(MongocampRoleGrants), { route: '/', props: { roleName: 'support' } })
      await flushPromises()
      expect(section(c as unknown as VueWrapper, 'buckets').exists()).toBe(false)
    })
  })
})
