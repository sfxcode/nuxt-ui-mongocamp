import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MONGOCAMP_PARTS } from '../src/runtime/utils/uiTheme'

// The root classes and part names are public API (docs/guide/theming.md): an app's stylesheet targets them.
// Renaming one breaks that app's CSS silently, so this pins them.

const dir = join(__dirname, '../src/runtime/components')
const files = readdirSync(dir).filter(f => f.endsWith('.vue'))

export function rootClassOf(file: string): string {
  const name = file.replace(/\.vue$/, '').replace(/^Mongocamp/, '')
  return `mongocamp-${name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()}`
}

describe('component root classes', () => {
  it('maps component names to kebab-case classes', () => {
    expect(rootClassOf('MongocampCollectionData.vue')).toBe('mongocamp-collection-data')
    expect(rootClassOf('MongocampUsers.vue')).toBe('mongocamp-users')
  })

  it.each(files)('%s carries its root class', (file) => {
    const source = readFileSync(join(dir, file), 'utf8')
    expect(source).toMatch(new RegExp(`['" ]${rootClassOf(file)}['" ]`))
  })

  it('uses only the documented part names', () => {
    const used = new Set<string>()
    for (const file of files) {
      const source = readFileSync(join(dir, file), 'utf8')
      for (const match of source.matchAll(/data-mongocamp-part['"]?[=:]\s*['"]([^'"]+)['"]/g)) used.add(match[1]!)
    }
    expect([...used].sort()).toEqual([...MONGOCAMP_PARTS].sort())
  })
})
