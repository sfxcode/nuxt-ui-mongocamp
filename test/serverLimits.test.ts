import { describe, expect, it } from 'vitest'
import { normalizeLimits } from '../src/runtime/utils/serverLimits'

// recorded from server 2.6.0 `GET /system/capabilities` (2026-12-01)
const LIMITS = { importMaxBytes: 1073741824, bodyMaxBytes: 67108864, pagingMaxRows: 0, exportMaxDocuments: 0, gridfsUploadMaxBytes: 0, grantDeniedStatus: 403 }

describe('normalizeLimits', () => {
  it('keeps the limits that are on and leaves out 0 (off), the grant status and anything garbled', () => {
    expect(normalizeLimits(LIMITS)).toEqual({ importMaxBytes: 1073741824, bodyMaxBytes: 67108864 })
    expect(normalizeLimits({ pagingMaxRows: 50.7, exportMaxDocuments: '10', gridfsUploadMaxBytes: -1, bodyMaxBytes: Number.NaN })).toEqual({ pagingMaxRows: 50 })
    expect(normalizeLimits(undefined)).toEqual({})
    expect(normalizeLimits('x')).toEqual({})
    // server 2.11: the rate limits are text (count per duration), '' is off
    expect(normalizeLimits({ rateLimitLogin: ' 10/15m ', rateLimitRequests: '' })).toEqual({ rateLimitLogin: '10/15m' })
    expect(normalizeLimits({ rateLimitLogin: 10, rateLimitRequests: '600/1m' })).toEqual({ rateLimitRequests: '600/1m' })
  })
})
