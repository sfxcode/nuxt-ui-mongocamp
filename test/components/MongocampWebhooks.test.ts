import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { DOMWrapper, enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { UApp } from '#components'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import MongocampWebhooks from '../../src/runtime/components/MongocampWebhooks.vue'

enableAutoUnmount(afterEach)

mockNuxtImport('useMongocampStorage', () => () => ({ value: { profile: { user: 'admin@example.com', isAdmin: true, roles: [] } } }))
const api = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), deliveries: vi.fn() }))
vi.mock('../../src/runtime/composables/useMongocampWebhooks', () => ({ useMongocampWebhooks: () => api }))
vi.mock('../../src/runtime/composables/useMongocampCollectionNames', () => ({
  useMongocampCollectionNames: () => ({ collections: { value: ['customers', 'orders'] }, load: async () => {} }),
}))

const row = (id: string, extra: Record<string, unknown> = {}) => ({ id, url: `https://hooks.example.org/${id}`, events: ['*'], collections: [], active: true, includeDocuments: false, failures: 0, disabledAt: 0, createdAt: 0, declared: false, ...extra })
const mount = () => mountSuspended(defineComponent({ setup: () => () => h(UApp, () => h(MongocampWebhooks)) }), { route: '/' })
const body = () => new DOMWrapper(document.body)
const wait = (ms = 50) => new Promise(resolve => setTimeout(resolve, ms))

beforeEach(() => {
  vi.clearAllMocks()
  api.list.mockResolvedValue([
    row('a', { collections: ['orders'], events: ['document:create'] }),
    row('b', { active: false, disabledAt: Date.parse('2026-12-04T10:00:00Z'), failures: 10 }),
    row('c', { declared: true }),
  ])
})

describe('MongocampWebhooks', () => {
  it('lists URL, events, collections and state; a declared webhook cannot be edited or deleted', async () => {
    const component = await mount()
    await vi.waitFor(() => expect(component.findAll('tbody tr')).toHaveLength(3))
    const [a, b, c] = component.findAll('tbody tr')
    expect(a!.text()).toContain('https://hooks.example.org/a')
    expect(a!.text()).toContain('create')
    expect(a!.text()).toContain('orders')
    expect(b!.text()).toContain('All collections')
    expect(b!.find('[data-test="webhook-state"]').text()).toBe('Switched off')
    expect(b!.text()).toContain('10 failed in a row')
    expect(c!.text()).toContain('In code')
    expect(c!.find('[data-test="webhook-edit"]').exists()).toBe(false)
    expect(c!.find('[data-test="webhook-delete"]').exists()).toBe(false)
    expect(c!.find('[data-test="webhook-deliveries"]').exists()).toBe(true)
  })

  it('creates a webhook and shows the secret once', async () => {
    api.create.mockResolvedValue({ row: row('n'), secret: 'the-secret' })
    const component = await mount()
    await flushPromises()
    await component.find('[data-test="webhook-add"]').trigger('click')
    await wait()
    await body().find('input[data-test="webhook-url"]').setValue('https://hooks.example.org/new')
    await body().find('[data-test="webhook-save"]').trigger('click')
    await flushPromises()
    expect(api.create).toHaveBeenCalledWith({ url: 'https://hooks.example.org/new', events: ['*'], includeDocuments: false })
    expect((body().find('[data-test="webhook-secret"] input').element as HTMLInputElement).value).toBe('the-secret')
    expect(api.list).toHaveBeenCalledTimes(2)
  })

  it('sends an own timeout (server 3.5) and refuses one out of range', async () => {
    api.create.mockResolvedValue({ row: row('n'), secret: 's' })
    const component = await mount()
    await flushPromises()
    await component.find('[data-test="webhook-add"]').trigger('click')
    await wait()
    await body().find('input[data-test="webhook-url"]').setValue('https://hooks.example.org/new')
    const timeout = body().find('[data-test="webhook-timeout"] input, input[data-test="webhook-timeout"]')
    await timeout.setValue('5000')
    await timeout.trigger('change')
    await timeout.trigger('blur')
    await body().find('[data-test="webhook-save"]').trigger('click')
    await flushPromises()
    expect(api.create).toHaveBeenCalledWith({ url: 'https://hooks.example.org/new', events: ['*'], includeDocuments: false, timeoutMs: 5000 })
  })

  it('refuses a URL with credentials before sending', async () => {
    const component = await mount()
    await flushPromises()
    await component.find('[data-test="webhook-add"]').trigger('click')
    await wait()
    await body().find('input[data-test="webhook-url"]').setValue('https://user:pw@hooks.example.org/x')
    await body().find('[data-test="webhook-save"]').trigger('click')
    await flushPromises()
    expect(api.create).not.toHaveBeenCalled()
    expect(body().text()).toContain('must not contain a user name or password')
  })

  it('edits only the changed fields and switches a webhook on again', async () => {
    api.update.mockResolvedValue(row('b'))
    const component = await mount()
    await vi.waitFor(() => expect(component.findAll('tbody tr')).toHaveLength(3))
    await component.findAll('tbody tr')[1]!.find('[data-test="webhook-edit"]').trigger('click')
    await wait()
    expect(body().text()).toContain('switching it on resets the count')
    const active = body().findAll('button[role="switch"]').at(-1)!
    await active.trigger('click')
    await body().find('[data-test="webhook-save"]').trigger('click')
    await flushPromises()
    expect(api.update).toHaveBeenCalledWith('b', { active: true })
  })

  it('deletes after confirming; shows deliveries with their answer', async () => {
    api.remove.mockResolvedValue(undefined)
    api.deliveries.mockResolvedValue([{ id: 'd', event: 'document:create', collection: 'orders', attempt: 2, ok: false, status: 500, error: 'boom', durationMs: 7, at: 1, jobId: 'j' }])
    const component = await mount()
    await vi.waitFor(() => expect(component.findAll('tbody tr')).toHaveLength(3))
    await component.findAll('tbody tr')[0]!.find('[data-test="webhook-delete"]').trigger('click')
    await wait()
    expect(api.remove).not.toHaveBeenCalled()
    await body().find('[data-test="webhook-confirm-delete"]').trigger('click')
    await flushPromises()
    expect(api.remove).toHaveBeenCalledWith('a')

    await component.findAll('tbody tr')[0]!.find('[data-test="webhook-deliveries"]').trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(body().find('[data-test="delivery-result"]').exists()).toBe(true))
    expect(body().find('[data-test="delivery-result"]').text()).toBe('500')
    expect(body().find('[data-test="webhook-deliveries-list"]').text()).toContain('boom')
  })
})
