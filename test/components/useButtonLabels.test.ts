import { describe, expect, it, vi, afterEach } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { useButtonLabels } from '../../src/runtime/utils/responsiveLabels'

const probe = defineComponent({
  setup() {
    const labels = useButtonLabels()
    return () => h('span', { 'data-labels': String(labels.value) })
  },
})
afterEach(() => vi.unstubAllGlobals())

describe('useButtonLabels', () => {
  it('is false without matchMedia (server rendering, a bare test environment)', async () => {
    vi.stubGlobal('matchMedia', undefined)
    const wrapper = mount(probe)
    await nextTick()
    expect(wrapper.find('span').attributes('data-labels')).toBe('false')
  })
  it('follows the media query, also when it changes', async () => {
    let listener: ((event: { matches: boolean }) => void) | undefined
    const list = {
      matches: true,
      addEventListener: (_: string, fn: typeof listener) => {
        listener = fn
      },
      removeEventListener: vi.fn(),
    }
    vi.stubGlobal('matchMedia', vi.fn(() => list))
    const wrapper = mount(probe)
    await nextTick()
    expect(wrapper.find('span').attributes('data-labels')).toBe('true')
    listener!({ matches: false })
    await nextTick()
    expect(wrapper.find('span').attributes('data-labels')).toBe('false')
    wrapper.unmount()
    expect(list.removeEventListener).toHaveBeenCalled()
  })
})
