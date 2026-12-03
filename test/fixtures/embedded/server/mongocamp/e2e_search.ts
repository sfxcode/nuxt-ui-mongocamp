import { looseSchema } from '../support/looseSchema'

// Server 2.10: full-text search — a managed text index over the weighted fields, `q` on reads.
export default defineMongocampCollection({
  name: 'e2e_search',
  schema: looseSchema<{ name: string, title?: string, body?: string }>('e2e'),
  validation: 'warn',
  search: { fields: { title: 10, body: 1 } },
})
