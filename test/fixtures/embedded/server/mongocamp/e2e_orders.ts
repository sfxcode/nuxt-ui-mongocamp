import { looseSchema } from '../support/looseSchema'

// Server 2.4: declared indexes (synced at the start) and references for `expand`; soft delete makes the unique index
// partial on the documents that are not deleted.
export default defineMongocampCollection({
  name: 'e2e_orders',
  schema: looseSchema<{ name: string, number?: number, status?: string }>('e2e'),
  validation: 'warn',
  softDelete: true,
  indexes: [
    'status',
    ['customerId', '-number'],
    { fields: { number: 1 }, unique: true },
    { fields: { name: 'text', notes: 'text' } },
  ],
  refs: { customerId: 'e2e_customers', tagIds: 'e2e_tags' },
})
