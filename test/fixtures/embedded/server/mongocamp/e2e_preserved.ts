import { looseSchema } from '../support/looseSchema'

// Server 2.7/2.8: an administrator's insert keeps the creation fields and the owner it sends (`preserveOnInsert`), an update
// with `X-MONGOCAMP-KEEP-TIMESTAMPS: true` keeps the `updatedAt`/`updatedBy` it sends (`preserveOnUpdate`).
export default defineMongocampCollection({
  name: 'e2e_preserved',
  schema: looseSchema<{ name: string, qty?: number }>('e2e'),
  validation: 'warn',
  timestamps: { createdBy: true, updatedBy: true, preserveOnInsert: true, preserveOnUpdate: true },
  owner: { field: 'owner', read: 'all', preserveOnInsert: true },
})
