import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The components take sizes, variants and dialog widths from `useMongocampUi()` (app config `nuxtUiMongocamp.ui`,
// docs/guide/theming.md). This catches a literal that would ignore an app's theme again. Deliberate one-offs stay
// allowed: meaning colours (`color="error"` on a delete beside a role), soft/link/outline buttons, badge sizes.

const dir = join(__dirname, '../src/runtime/components')
const files = readdirSync(dir).filter(f => f.endsWith('.vue'))

const CONTROLS = ['UInput', 'USelect', 'USelectMenu', 'UInputNumber', 'UInputTags', 'UTextarea', 'UFieldGroup']
// The file preview drawer is wider than any dialog; its width is part of the preview, not of the theme.
const ALLOWED_WIDTH = new Set(['MongocampFilePreview.vue'])

interface Tag { name: string, attrs: string }

function tags(source: string): Tag[] {
  const template = source.slice(source.indexOf('<template>'))
  return [...template.matchAll(/<(U[A-Za-z]+)\b((?:[^>"]|"[^"]*")*?)\/?>/g)].map(m => ({ name: m[1]!, attrs: m[2]! }))
}

function literal(attrs: string, name: string): string | undefined {
  return attrs.match(new RegExp(`(?<![:\\w-])${name}="(\\w+)"`))?.[1]
}

function hObjects(source: string, component: string): string[] {
  return [...source.matchAll(new RegExp(`h\\(${component}, \\{((?:[^{}]|\\{[^{}]*\\})*)\\}`, 'g'))].map(m => m[1]!)
}

function offences(file: string): string[] {
  const source = readFileSync(join(dir, file), 'utf8')
  const found: string[] = []
  for (const { name, attrs } of tags(source)) {
    const color = literal(attrs, 'color')
    const variant = literal(attrs, 'variant')
    const size = literal(attrs, 'size')
    if (name === 'UAlert' && variant) found.push(`UAlert variant="${variant}" (ui.alert)`)
    if (name === 'UBadge' && variant === 'subtle') found.push('UBadge variant="subtle" (ui.badge)')
    if (CONTROLS.includes(name) && size) found.push(`${name} size="${size}" (ui.controlSize)`)
    if (name === 'UButton') {
      if (color === 'neutral' && variant === 'ghost') found.push(`UButton neutral/ghost/${size ?? '-'} (a button role)`)
      if (color === 'neutral' && variant === 'subtle' && !size) found.push('UButton neutral/subtle (ui.secondaryAction)')
      if (color === 'error' && !variant && !size) found.push('UButton color="error" (ui.dangerAction)')
    }
    if ((name === 'UModal' || name === 'USlideover') && !ALLOWED_WIDTH.has(file)) {
      if (/footer: '[^']*justify-end/.test(attrs)) found.push(`${name} footer literal (ui.modal.footer)`)
      if (/content: '[^']*max-w-/.test(attrs)) found.push(`${name} width literal (ui.modal.md|lg|xl)`)
    }
  }
  for (const obj of hObjects(source, 'UButton')) {
    if (/'?color'?: 'neutral'/.test(obj) && /'?variant'?: 'ghost'/.test(obj)) found.push('h(UButton) neutral/ghost (a button role)')
  }
  for (const obj of hObjects(source, 'UBadge')) {
    if (/'?variant'?: 'subtle'/.test(obj)) found.push('h(UBadge) variant subtle (ui.badge)')
  }
  return found
}

describe('theme literals', () => {
  it.each(files)('%s takes its look from useMongocampUi', (file) => {
    expect(offences(file)).toEqual([])
  })

  it('notices a literal', () => {
    const sample = '<template><UAlert variant="subtle" /><UInput size="sm" /><UButton color="neutral" variant="ghost" /></template>'
    const found: string[] = []
    for (const { name, attrs } of tags(sample)) found.push(`${name}:${literal(attrs, 'variant') ?? literal(attrs, 'size')}`)
    expect(found).toEqual(['UAlert:subtle', 'UInput:sm', 'UButton:ghost'])
  })
})
