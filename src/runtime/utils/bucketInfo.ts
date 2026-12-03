// The declaration part of a bucket's information (server 2.11, `GET …/buckets/{name}`): whether it is declared
// (`defineMongocampBucket`) and the file references of declared collections that point here. Pure: no Nuxt/Vue imports.

export interface BucketReference {
  collection: string
  database?: string
  field: string
  many: boolean
}

export interface BucketDeclarationInfo {
  declared: boolean
  referencedBy: BucketReference[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Read defensively: an older or garbled answer is "not declared, no references". */
export function bucketDeclarationOf(info: unknown): BucketDeclarationInfo {
  if (!isRecord(info)) return { declared: false, referencedBy: [] }
  const referencedBy = Array.isArray(info.referencedBy)
    ? info.referencedBy.flatMap((entry): BucketReference[] => {
        if (!isRecord(entry) || typeof entry.collection !== 'string' || !entry.collection || typeof entry.field !== 'string' || !entry.field) return []
        const database = typeof entry.database === 'string' && entry.database ? entry.database : undefined
        return [{ collection: entry.collection, ...(database ? { database } : {}), field: entry.field, many: entry.many === true }]
      })
    : []
  return { declared: info.declared === true, referencedBy }
}
