import { looseSchema } from '../support/looseSchema'

// Nested timestamps and the update time as version (versioned mode 'timestamp'), for the system-field and version paths
// of plan 30 that `orders` does not cover. Server 2.7 `preserveOnInsert`: an administrator's insert (an import of an export)
// keeps the creation and change fields it sends (plan 37).
export default defineMongocampCollection({
  name: 'notes',
  schema: looseSchema<{ name: string, text?: string }>('playground'),
  validation: 'warn',
  timestamps: { createdAt: 'metaData.created', updatedAt: 'metaData.updated', createdBy: 'metaData.createdBy', updatedBy: 'metaData.updatedBy', preserveOnInsert: true },
  versioned: { mode: 'timestamp' },
  audit: true,
})
