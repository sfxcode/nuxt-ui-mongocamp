import { looseSchema } from '../support/looseSchema'

// Nested timestamps and the update time as version (versioned mode 'timestamp'), for the system-field and version paths
// of plan 30 that `orders` does not cover.
export default defineMongocampCollection({
  name: 'notes',
  schema: looseSchema<{ name: string, text?: string }>('playground'),
  validation: 'warn',
  timestamps: { createdAt: 'metaData.created', updatedAt: 'metaData.updated', createdBy: 'metaData.createdBy', updatedBy: 'metaData.updatedBy' },
  versioned: { mode: 'timestamp' },
  audit: true,
})
