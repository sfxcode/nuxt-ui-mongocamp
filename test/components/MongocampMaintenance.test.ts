import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h } from 'vue'
import { DOMWrapper, enableAutoUnmount } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { UApp } from '#components'
import MongocampMaintenance from '../../src/runtime/components/MongocampMaintenance.vue'

enableAutoUnmount(afterEach)

const { adminApi, session } = vi.hoisted(() => ({
  adminApi: { listBackups: vi.fn(), runBackup: vi.fn(), listMigrations: vi.fn(), runMigrations: vi.fn() },
  session: { isAdmin: true },
}))

mockNuxtImport('useMongocampApi', () => () => ({ adminApi }))
mockNuxtImport('useMongocampStorage', () => () => ({ value: { token: 't', profile: { user: 'admin', isAdmin: session.isAdmin, roles: [] } } }))

const wait = (ms = 80) => new Promise(resolve => setTimeout(resolve, ms))
const body = () => new DOMWrapper(document.body)

const BACKUP = { id: '2026-12-03T20-48-53-892Z-60df59', createdAt: new Date('2026-12-03T20:48:53.892Z'), database: 'db', coreVersion: '2.11.0', collections: [{ name: 'orders', count: 41, indexes: [] }, { name: 'mc_users', count: 3, indexes: [] }] }
const APPLIED = { id: '2026-12-03-noop', description: 'nothing', state: 'applied', defined: true, reversible: false, record: { checksum: 'x', startedAt: new Date('2026-12-03T20:49:35Z'), durationMs: 37 } }
const PENDING = { id: '2026-12-04-status', description: 'orders without a status are open', state: 'pending', defined: true, reversible: false }

async function mountMaintenance() {
  const component = await mountSuspended(defineComponent({ setup: () => () => h(UApp, () => h(MongocampMaintenance)) }), { route: '/' })
  await wait()
  return component
}

beforeEach(() => {
  vi.clearAllMocks()
  session.isAdmin = true
  adminApi.listBackups.mockResolvedValue([BACKUP])
  adminApi.listMigrations.mockResolvedValue([APPLIED, PENDING])
})

describe('MongocampMaintenance', () => {
  it('lists the backups and the migrations with their state', async () => {
    const component = await mountMaintenance()
    expect(component.find('.mongocamp-maintenance').exists()).toBe(true)
    const backups = component.find('[data-test="backups"]').text()
    expect(backups).toContain('44')
    expect(backups).toContain(BACKUP.id)
    expect(component.findAll('[data-test="migration-state"]').map(badge => badge.text())).toEqual(['applied', 'pending'])
    expect(component.find('[data-test="run-migrations"]').text()).toBe('Run 1 pending migration')
    // server 3.4: the recorded checksum (— while pending)
    expect(component.findAll('[data-test="migration-checksum"]').map(cell => cell.text())).toEqual(['x', '—'])
  })

  it('backs up now, reloads and emits changed; a running backup (409) is an info', async () => {
    adminApi.runBackup.mockResolvedValueOnce(BACKUP)
    const component = await mountMaintenance()
    await component.find('[data-test="back-up-now"]').trigger('click')
    await wait()
    expect(adminApi.runBackup).toHaveBeenCalledTimes(1)
    expect(adminApi.listBackups).toHaveBeenCalledTimes(2)
    expect(component.findComponent(MongocampMaintenance).emitted('changed')).toHaveLength(1)

    adminApi.runBackup.mockRejectedValueOnce(Object.assign(new Error('Response returned an error code'), { name: 'ResponseError', response: new Response(JSON.stringify({ code: -1, msg: 'a backup is running' }), { status: 409 }) }))
    await component.find('[data-test="back-up-now"]').trigger('click')
    await wait()
    expect(document.body.textContent).toContain('Another backup is being written')
    expect(component.findComponent(MongocampMaintenance).emitted('changed')).toHaveLength(1)
  })

  it('runs the pending migrations after a confirmation', async () => {
    adminApi.runMigrations.mockResolvedValueOnce({ applied: ['2026-12-04-status'] })
    const component = await mountMaintenance()
    await component.find('[data-test="run-migrations"]').trigger('click')
    await wait()
    expect(body().find('[data-test="run-migrations-confirm"]').text()).toContain('1 migration runs now')
    await body().find('[data-test="run-migrations-confirm-button"]').trigger('click')
    await wait()
    expect(adminApi.runMigrations).toHaveBeenCalledWith({ migrationRunRequest: {} }, expect.anything())
    expect(document.body.textContent).toContain('1 migration ran')
  })

  it('nothing pending: Run is disabled; a known non-administrator gets a note and no request', async () => {
    adminApi.listMigrations.mockResolvedValue([APPLIED])
    const component = await mountMaintenance()
    expect(component.find('[data-test="run-migrations"]').attributes('disabled')).toBeDefined()

    session.isAdmin = false
    vi.clearAllMocks()
    const other = await mountMaintenance()
    expect(other.find('[data-test="admin-only"]').exists()).toBe(true)
    expect(adminApi.listBackups).not.toHaveBeenCalled()
  })
})
