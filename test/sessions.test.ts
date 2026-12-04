import { describe, expect, it } from 'vitest'
import { deviceLabel, sessionRows } from '../src/runtime/utils/sessions'

const CHROME_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const SAFARI_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const EDGE_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'

describe('deviceLabel', () => {
  it('names browser and system', () => {
    expect(deviceLabel(CHROME_MAC)).toBe('Chrome · macOS')
    expect(deviceLabel(SAFARI_IPHONE)).toBe('Safari · iOS')
    expect(deviceLabel(EDGE_WIN)).toBe('Edge · Windows')
    expect(deviceLabel('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe('Firefox · Linux')
  })

  it('keeps an unknown agent (shortened) and nothing for none', () => {
    expect(deviceLabel('node')).toBe('node')
    expect(deviceLabel('x'.repeat(80))).toHaveLength(60)
    expect(deviceLabel(undefined)).toBe('')
    expect(deviceLabel('  ')).toBe('')
  })
})

describe('sessionRows', () => {
  it('puts the current session first, then the most recently used; dates as times', () => {
    const rows = sessionRows([
      { id: 'a', current: false, createdAt: new Date('2026-12-01'), lastUsedAt: new Date('2026-12-02'), expiresAt: new Date('2027-01-01'), userAgent: CHROME_MAC },
      { id: 'b', current: false, createdAt: new Date('2026-12-01'), lastUsedAt: new Date('2026-12-03'), expiresAt: new Date('2027-01-01'), ip: '10.0.0.2' },
      { id: 'c', current: true, createdAt: new Date('2026-12-01'), lastUsedAt: new Date('2026-12-01'), expiresAt: new Date('2027-01-01') },
    ])
    expect(rows.map(row => row.id)).toEqual(['c', 'b', 'a'])
    expect(rows[1]).toMatchObject({ ip: '10.0.0.2', device: '', lastUsedAt: Date.parse('2026-12-03') })
    expect(rows[2]!.device).toBe('Chrome · macOS')
  })
})
