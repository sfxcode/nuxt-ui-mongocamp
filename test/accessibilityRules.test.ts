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
