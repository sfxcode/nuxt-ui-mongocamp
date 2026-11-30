import { looseSchema } from '../support/looseSchema'

// Server 2.3 behaviours: nested timestamps whose update time is the version (versioned mode 'timestamp').
export default defineMongocampCollection({
  name: 'e2e_stamped',
  schema: looseSchema<{ name: string, qty?: number }>('e2e'),
  validation: 'warn',
  timestamps: { createdAt: 'metaData.created', updatedAt: 'metaData.updated' },
  versioned: { mode: 'timestamp', required: true },
})
