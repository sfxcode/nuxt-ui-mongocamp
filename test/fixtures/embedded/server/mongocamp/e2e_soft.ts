import { looseSchema } from '../support/looseSchema'

// Server 2.3 behaviours: soft delete (deletedAt) + audit history.
export default defineMongocampCollection({
  name: 'e2e_soft',
  schema: looseSchema<{ name: string, qty?: number }>('e2e'),
  validation: 'warn',
  softDelete: true,
  audit: true,
})
