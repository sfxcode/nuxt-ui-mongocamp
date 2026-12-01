// The limits of the server (2.6: `GET /system/capabilities` `limits`, readable by every signed-in user). `0` means "off"
// on the wire; here a limit that is off is left out, so a caller only checks `limits.x !== undefined`. Pure: no Nuxt/Vue imports.

export interface ServerLimits {
  /** `BODY_MAX_BYTES`: largest request body */
  bodyMaxBytes?: number
  /** `PAGING_MAX_ROWS`: most rows one page read returns (documents and files) */
  pagingMaxRows?: number
  /** `EXPORT_MAX_DOCUMENTS`: most documents one export writes */
  exportMaxDocuments?: number
  /** `GRIDFS_UPLOAD_MAX_BYTES`: largest uploaded file */
  gridfsUploadMaxBytes?: number
  /** `IMPORT_MAX_BYTES`: largest NDJSON import body */
  importMaxBytes?: number
}

const KEYS = ['bodyMaxBytes', 'pagingMaxRows', 'exportMaxDocuments', 'gridfsUploadMaxBytes', 'importMaxBytes'] as const

/** The limits that are on, from the (weakly typed) `limits` of the capabilities; anything else is ignored. */
export function normalizeLimits(raw: unknown): ServerLimits {
  const limits: ServerLimits = {}
  if (typeof raw !== 'object' || raw === null) return limits
  for (const key of KEYS) {
    const value = (raw as Record<string, unknown>)[key]
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) limits[key] = Math.floor(value)
  }
  return limits
}
