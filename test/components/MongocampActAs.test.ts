import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h } from 'vue'
import { enableAutoUnmount } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { useState } from '#imports'
import { UApp } from '#components'
import MongocampActAs from '../../src/runtime/components/MongocampActAs.vue'
import { NO_ACT_AS } from '../../src/runtime/utils/actAs'

enableAutoUnmount(afterEach)

const mockListUsers = vi.fn()
let profile: { user: string, isAdmin: boolean, roles: string[] } = { user: 'root', isAdmin: true, roles: [] }

mockNuxtImport('useMongocampStorage', () => () => ({ value: { profile } }))
mockNuxtImport('useMongocampApi', () => () => ({ adminApi: { listUsers: mockListUsers } }))

function wait(ms = 30) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function mountActAs() {
  const component = await mountSuspended(defineComponent({
    setup: () => () => h(UApp, () => h(MongocampActAs)),
  }), { route: '/' })
  await wait()
  return component
}

beforeEach(() => {
  vi.clearAllMocks()
  profile = { user: 'root', isAdmin: true, roles: [] }
  mockListUsers.mockResolvedValue([{ user: 'root' }, { user: 'ann' }])
  useState('mongocamp-act-as').value = { ...NO_ACT_AS }
})

describe('MongocampActAs', () => {
  it('shows the picker and the permissions hint to an administrator, and asks for no users before it is opened', async () => {
    const component = await mountActAs()
    expect(component.find('.mongocamp-act-as').exists()).toBe(true)
    expect(component.find('[data-test="act-as-hint"]').text()).toContain('permissions stay yours')
    expect(component.find('[data-test="act-as-active"]').exists()).toBe(false)
    expect(mockListUsers).not.toHaveBeenCalled()
  })

  it.each([
    ['a user who is not an administrator', { user: 'ann', isAdmin: false, roles: [] }],
    ['an unknown profile', { user: '', isAdmin: false, roles: [] }],
  ])('renders nothing for %s', async (_label, who) => {
    profile = who
    const component = await mountActAs()
    expect(component.find('.mongocamp-act-as').exists()).toBe(false)
  })

  it('names the user while writing as one, and Stop drops it', async () => {
    useState('mongocamp-act-as').value = { target: 'ann', by: 'root' }
    const component = await mountActAs()
    expect(component.find('[data-test="act-as-active"]').text()).toContain('Writing as ann')

    await component.find('[data-test="act-as-clear"]').trigger('click')
    await wait()
    expect(component.find('[data-test="act-as-active"]').exists()).toBe(false)
    expect(useState('mongocamp-act-as').value).toEqual(NO_ACT_AS)
  })

  it('ignores a choice another signed-in user made', async () => {
    useState('mongocamp-act-as').value = { target: 'ann', by: 'someone-else' }
    const component = await mountActAs()
    expect(component.find('[data-test="act-as-active"]').exists()).toBe(false)
  })
})
