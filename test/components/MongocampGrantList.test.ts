import { describe, expect, it } from 'vitest'
import type { Grant } from '@sfxcode/nuxt-mongocamp-server'
import { defineComponent, h } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { UApp } from '#components'
import MongocampGrantList from '../../src/runtime/components/MongocampGrantList.vue'

const g = (name: string, grantType: Grant['grantType'], read = true, write = false): Grant => ({ name, read, write, administrate: false, grantType })
const mount = (grants: Grant[]) => mountSuspended(defineComponent({ setup: () => () => h(UApp, () => h(MongocampGrantList, { grants })) }), { route: '/' })

describe('MongocampGrantList (plan 36)', () => {
  it('lists collection grants and bucket grants apart, with the bucket grant kind', async () => {
    const c = await mount([g('orders', 'COLLECTION'), g('photos', 'BUCKET'), g('images', 'BUCKET_META')])
    const collections = c.find('[data-test="grant-list-collections"]')
    const buckets = c.find('[data-test="grant-list-buckets"]')
    expect(collections.text()).toContain('orders')
    expect(collections.text()).not.toContain('photos')
    expect(buckets.text()).toContain('photos')
    expect(buckets.text()).toContain('bucket + files')
    expect(c.find('.mongocamp-grant-list').exists()).toBe(true)
  })

  it('without bucket grants it is one plain table, as before', async () => {
    const c = await mount([g('orders', 'COLLECTION')])
    expect(c.find('[data-test="grant-list-buckets"]').exists()).toBe(false)
    expect(c.text()).not.toContain('Buckets')
  })

  it('says when there are no grants at all', async () => {
    const c = await mount([])
    expect(c.text()).toContain('No grants yet')
  })
})
