import { looseSchema } from '../support/looseSchema'

// Every server 2.3 behaviour on one collection, for the manual checks of plan 30 (declaration card, versioned edits,
// conflicts, soft delete + restore, history). Everybody with the read grant sees every order (owner read: 'all').
export default defineMongocampCollection({
  name: 'orders',
  schema: looseSchema<{ name: string, status?: string, total?: number }>('playground'),
  validation: 'warn',
  timestamps: { createdBy: true, updatedBy: true },
  owner: { read: 'all' },
  softDelete: true,
  versioned: { required: true },
  audit: true,
  protectedFields: ['approved'],
})
