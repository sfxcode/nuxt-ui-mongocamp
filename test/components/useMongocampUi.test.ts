import { describe, expect, it, afterEach } from 'vitest'
import { updateAppConfig, useAppConfig } from '#imports'
import { useMongocampUi } from '../../src/runtime/composables/useMongocampUi'
import { DEFAULT_UI } from '../../src/runtime/utils/uiTheme'

function resetTheme() {
  const appConfig = useAppConfig() as { nuxtUiMongocamp?: { ui?: unknown } }
  appConfig.nuxtUiMongocamp = { ui: structuredClone(DEFAULT_UI) }
}

describe('useMongocampUi', () => {
  afterEach(resetTheme)

  it('has the defaults without any app config', () => {
    expect(useMongocampUi().value).toEqual(DEFAULT_UI)
  })

  it('follows a runtime updateAppConfig', () => {
    const ui = useMongocampUi()
    updateAppConfig({ nuxtUiMongocamp: { ui: { iconButton: { variant: 'soft' }, controlSize: 'md' } } })
    expect(ui.value.iconButton).toEqual({ color: 'neutral', variant: 'soft', size: 'sm' })
    expect(ui.value.controlSize).toBe('md')
  })
})
