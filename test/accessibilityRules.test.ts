import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { actionsColumn, actionsHeader, STICKY_ACTIONS } from '../src/runtime/utils/actionsColumn'

const components = join(__dirname, '../src/runtime/components')
const sources = readdirSync(components).filter(name => name.endsWith('.vue')).map(name => [name, readFileSync(join(components, name), 'utf8')] as const)

describe('accessibility rules of the components', () => {
  it('never uses text-dimmed: it measures 2.6:1 on white (AA needs 4.5:1), so use text-muted for anything a user reads', () => {
    expect(sources.filter(([, source]) => source.includes('text-dimmed')).map(([name]) => name)).toEqual([])
  })
  it('has no table column with an empty header — the actions column carries an sr-only label', () => {
    expect(sources.filter(([, source]) => /header: ''/.test(source)).map(([name]) => name)).toEqual([])
  })
  it('makes a scrolling table wrapper `relative`: an sr-only (absolute) cell text would otherwise escape its overflow and widen the whole page', () => {
    const offenders = sources.flatMap(([name, source]) =>
      [...source.matchAll(/<div\s+class="([^"]*)"/g)]
        .map(match => match[1]!.split(/\s+/))
        .filter(classes => classes.includes('overflow-auto') && classes.includes('border') && !classes.includes('relative'))
        .map(() => name))
    expect(offenders).toEqual([])
  })
  it('lets every toolbar wrap, so a narrow screen does not scroll the page sideways', () => {
    const offenders = sources.flatMap(([name, source]) => {
      const marker = 'data-mongocamp-part="toolbar"'
      let index = source.indexOf(marker)
      const found: string[] = []
      while (index !== -1) {
        const classes = /class="([^"]*)"/.exec(source.slice(index, index + 200))?.[1] ?? ''
        // a toolbar that is a `flex` row must wrap (a `grid` or block one is fine)
        if (/\bflex\b/.test(classes) && !/\bflex-wrap\b/.test(classes)) found.push(`${name}: ${classes}`)
        index = source.indexOf(marker, index + marker.length)
      }
      return found
    })
    // the page-header rows with the heading beside the toolbar (`justify-between`) wrap through their own children
    expect(offenders.filter(entry => !entry.includes('justify-between'))).toEqual([])
  })
})

describe('layout rules of the UI review (P2)', () => {
  const read = (relative: string) => readFileSync(join(__dirname, '../src/runtime', relative), 'utf8')
  it('lets a form field fill its form (UInput\'s wrapper is inline-flex and would shrink to its content)', () => {
    expect(read('assets/formkit.css')).toMatch(/formkit-inner > div:has\(> input[\s\S]*?width: 100%/)
  })
  it('keeps Run of the aggregation builder under the header while the stages scroll', () => {
    expect(read('components/MongocampAggregationBuilder.vue')).toMatch(/sticky top-\[var\(--ui-header-height,0px\)\][^"]*"/)
  })
  it('repeats the pager under a long table of documents', () => {
    expect(read('components/MongocampCollectionData.vue')).toContain('data-test="footer-pager"')
  })
  it('gives the icon buttons of the data table toolbar and the query bar a text label on a wide screen', () => {
    for (const file of ['components/MongocampCollectionData.vue', 'components/MongocampQueryBar.vue']) {
      expect(read(file)).toContain('useButtonLabels()')
      expect(read(file)).toContain('buttonLabels ?')
    }
  })
})

describe('badge size (P3)', () => {
  it('never uses UBadge size sm/xs (10 px / 8 px text)', () => {
    const dir = join(__dirname, '../src/runtime/components')
    const offenders = readdirSync(dir).filter(f => f.endsWith('.vue')).filter((f) => {
      const text = readFileSync(join(dir, f), 'utf8')
      return /<UBadge\b[^>]*?\bsize="(?:sm|xs)"/.test(text) || /h\(UBadge,\s*\{[^}]*size: '(?:sm|xs)'/.test(text)
    })
    expect(offenders).toEqual([])
  })
})

describe('actionsColumn', () => {
  it('is the pinned actions column with an sr-only header; actionsHeader is the header alone', () => {
    const column = actionsColumn('Actions')
    expect(column.id).toBe('actions')
    expect(column.meta.class).toEqual({ th: STICKY_ACTIONS, td: STICKY_ACTIONS })
    const header = actionsHeader('Actions')() as unknown as { props: { class: string }, children: string }
    expect(header.props.class).toBe('sr-only')
    expect(header.children).toBe('Actions')
  })
})
