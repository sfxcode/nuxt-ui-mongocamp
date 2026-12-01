import { describe, expect, it } from 'vitest'
import { DEFAULT_UI, resolveUi, uiClassNames } from '../src/runtime/utils/uiTheme'

describe('resolveUi', () => {
  it('returns the defaults for no input', () => {
    expect(resolveUi(undefined)).toEqual(DEFAULT_UI)
    expect(resolveUi(null)).toEqual(DEFAULT_UI)
    expect(resolveUi('nonsense')).toEqual(DEFAULT_UI)
  })

  it('keeps the other fields of a partly overridden role', () => {
    const ui = resolveUi({ iconButton: { variant: 'soft' } })
    expect(ui.iconButton).toEqual({ color: 'neutral', variant: 'soft', size: 'sm' })
    expect(ui.toolbarButton).toEqual(DEFAULT_UI.toolbarButton)
  })

  it('lets a field the default leaves open be set', () => {
    expect(resolveUi({ toolbarButton: { size: 'xs' } }).toolbarButton).toEqual({ color: 'neutral', variant: 'ghost', size: 'xs' })
  })

  it('ignores unknown keys and fields', () => {
    const ui = resolveUi({ nope: 1, iconButton: { class: 'x', variant: 'link' }, alert: { color: 'error' } }) as unknown as Record<string, unknown>
    expect(ui.nope).toBeUndefined()
    expect(ui.iconButton).toEqual({ color: 'neutral', variant: 'link', size: 'sm' })
    expect(ui.alert).toEqual({ variant: 'subtle' })
  })

  it('falls back to the default for empty or non-text values', () => {
    const ui = resolveUi({ controlSize: '', badge: { variant: 3 }, modal: { lg: '  ', md: 'sm:max-w-2xl' } })
    expect(ui.controlSize).toBe('sm')
    expect(ui.badge.variant).toBe('subtle')
    expect(ui.modal).toEqual({ ...DEFAULT_UI.modal, md: 'sm:max-w-2xl' })
  })

  it('never hands out the default objects themselves', () => {
    const ui = resolveUi({})
    ui.iconButton.variant = 'solid'
    ui.modal.md = 'x'
    expect(DEFAULT_UI.iconButton.variant).toBe('ghost')
    expect(DEFAULT_UI.modal.md).toBe('sm:max-w-xl')
  })
})

describe('uiClassNames', () => {
  it('lists the classes of the dialog roles once each, for the UnoCSS safelist', () => {
    expect(uiClassNames(DEFAULT_UI)).toEqual(['sm:max-w-xl', 'sm:max-w-3xl', 'sm:max-w-5xl', 'justify-end', 'gap-8'])
    expect(uiClassNames({ ...DEFAULT_UI, modal: { md: 'a  b', lg: 'b', xl: 'c', footer: '' }, layout: { sectionGap: 'c d' } })).toEqual(['a', 'b', 'c', 'd'])
  })
})

describe('layout role', () => {
  it('defaults to the gap the dashboard always had, and takes an app value', () => {
    expect(DEFAULT_UI.layout).toEqual({ sectionGap: 'gap-8' })
    expect(resolveUi({ layout: { sectionGap: ' gap-4 ' } }).layout).toEqual({ sectionGap: 'gap-4' })
    expect(resolveUi({ layout: { sectionGap: '' } }).layout).toEqual({ sectionGap: 'gap-8' })
  })
})
