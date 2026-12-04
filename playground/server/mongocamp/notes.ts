import { looseSchema } from '../support/looseSchema'

// Nested timestamps and the update time as version (versioned mode 'timestamp'), for the system-field and version paths
// of plan 30 that `orders` does not cover. Server 2.7 `preserveOnInsert`: an administrator's insert (an import of an export)
// keeps the creation and change fields it sends (plan 37). Server 2.10 full-text search over name (weight 5) and text (plan 38).
// Server 3.0 embeddings (plan 39): a toy vector of name + text (no model needed: length, words, vowels) kept in sync by the queue.
export default defineMongocampCollection({
  name: 'notes',
  schema: looseSchema<{ name: string, text?: string }>('playground'),
  validation: 'warn',
  timestamps: { createdAt: 'metaData.created', updatedAt: 'metaData.updated', createdBy: 'metaData.createdBy', updatedBy: 'metaData.updatedBy', preserveOnInsert: true },
  versioned: { mode: 'timestamp' },
  audit: true,
  search: { fields: { name: 5, text: 1 } },
  embedding: {
    from: ['name', 'text'],
    dimensions: 3,
    embed: async (texts: string[]) => texts.map(text => [text.length, text.split(/\s+/).filter(Boolean).length, (text.match(/[aeiou]/gi) ?? []).length]),
  },
})
