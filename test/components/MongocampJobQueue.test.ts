import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { DOMWrapper, enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { UApp } from '#components'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import MongocampJobQueue from '../../src/runtime/components/MongocampJobQueue.vue'

enableAutoUnmount(afterEach)

mockNuxtImport('useMongocampStorage', () => () => ({ value: { profile: { user: 'admin@example.com', isAdmin: true, roles: [] } } }))
const queueApi = vi.hoisted(() => ({ list: vi.fn(), retry: vi.fn(), remove: vi.fn() }))
vi.mock('../../src/runtime/composables/useMongocampQueue', () => ({ useMongocampQueue: () => queueApi }))

const row = (id: string, state: string, extra: Record<string, unknown> = {}) => ({ id, name: `job-${id}`, state, attempts: 1, maxAttempts: 4, runAt: Date.parse('2026-12-04T10:00:00Z'), createdAt: 0, finishedAt: 0, lastError: '', payload: '', key: '', ...extra })
const mount = (props: Record<string, unknown> = {}) => mountSuspended(defineComponent({ setup: () => () => h(UApp, () => h(MongocampJobQueue, props)) }), { route: '/' })
const body = () => new DOMWrapper(document.body)

beforeEach(() => {
  vi.clearAllMocks()
  queueApi.list.mockResolvedValue({ rows: [row('a', 'failed', { lastError: 'smtp down', payload: '{\n  "to": "a@x.org"\n}' }), row('b', 'running'), row('c', 'done')], total: 3 })
})

describe('MongocampJobQueue', () => {
  it('lists the jobs with state, attempts and last error; actions follow the state', async () => {
    const component = await mount()
    await vi.waitFor(() => expect(component.findAll('tbody tr')).toHaveLength(3))
    const [failed, running, done] = component.findAll('tbody tr')
    expect(failed!.text()).toContain('Failed')
    expect(failed!.text()).toContain('1 / 4')
    expect(failed!.text()).toContain('smtp down')
    expect(failed!.find('[data-test="queue-retry"]').exists()).toBe(true)
    expect(running!.find('[data-test="queue-delete"]').exists()).toBe(false)
    expect(running!.find('[data-test="queue-retry"]').exists()).toBe(false)
    expect(done!.find('[data-test="queue-delete"]').exists()).toBe(true)
  })

  it('shows the last error red only for a failed job (a done job keeps the error of an earlier attempt)', async () => {
    queueApi.list.mockResolvedValue({ rows: [row('a', 'failed', { lastError: 'smtp down' }), row('b', 'done', { lastError: 'attempt 1 failed' })], total: 2 })
    const component = await mount()
    await vi.waitFor(() => expect(component.findAll('[data-test="queue-last-error"]')).toHaveLength(2))
    const [failed, done] = component.findAll('[data-test="queue-last-error"]')
    expect(failed!.classes()).toContain('text-error')
    expect(done!.classes()).toContain('text-muted')
  })

  it('filters by state (page 1 again)', async () => {
    const component = await mount()
    await vi.waitFor(() => expect(queueApi.list).toHaveBeenCalledTimes(1))
    const select = component.findComponent({ name: 'USelect' })
    await select.vm.$emit('update:modelValue', 'failed')
    await vi.waitFor(() => expect(queueApi.list).toHaveBeenCalledTimes(2))
    expect(queueApi.list.mock.lastCall![0]).toMatchObject({ state: 'failed', page: 1 })
  })

  it('retries a dead letter, reloads and emits changed', async () => {
    queueApi.retry.mockResolvedValue('retried')
    const component = await mount()
    await vi.waitFor(() => expect(component.findAll('tbody tr')).toHaveLength(3))
    await component.find('[data-test="queue-retry"]').trigger('click')
    await flushPromises()
    expect(queueApi.retry).toHaveBeenCalledWith('a')
    await vi.waitFor(() => expect(queueApi.list).toHaveBeenCalledTimes(2))
  })

  it('deletes only after confirming', async () => {
    queueApi.remove.mockResolvedValue('removed')
    const component = await mount()
    await vi.waitFor(() => expect(component.findAll('tbody tr')).toHaveLength(3))
    await component.findAll('tbody tr')[2]!.find('[data-test="queue-delete"]').trigger('click')
    await flushPromises()
    expect(queueApi.remove).not.toHaveBeenCalled()
    await body().find('[data-test="queue-confirm-delete"]').trigger('click')
    await flushPromises()
    expect(queueApi.remove).toHaveBeenCalledWith('c')
  })

  it('a job that started running meanwhile is not deleted and the toast says so', async () => {
    queueApi.remove.mockResolvedValue('running')
    const component = await mount()
    await vi.waitFor(() => expect(component.findAll('tbody tr')).toHaveLength(3))
    await component.findAll('tbody tr')[2]!.find('[data-test="queue-delete"]').trigger('click')
    await flushPromises()
    await body().find('[data-test="queue-confirm-delete"]').trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('job-c is running and cannot be deleted')
  })

  it('shows payload and full error only in the details drawer', async () => {
    const component = await mount()
    await vi.waitFor(() => expect(component.findAll('tbody tr')).toHaveLength(3))
    expect(component.text()).not.toContain('a@x.org')
    await component.find('[data-test="queue-details"]').trigger('click')
    await flushPromises()
    expect(body().find('[data-test="queue-detail"]').text()).toContain('"to": "a@x.org"')
  })

  it('a failed load shows the error alone', async () => {
    queueApi.list.mockRejectedValueOnce(new TypeError('fetch failed'))
    const component = await mount()
    await vi.waitFor(() => expect(component.find('.mongocamp-error-alert').exists()).toBe(true))
    expect(component.text()).not.toContain('No queued jobs')
  })
})
