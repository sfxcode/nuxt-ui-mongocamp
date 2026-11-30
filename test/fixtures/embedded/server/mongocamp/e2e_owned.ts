import { looseSchema } from '../support/looseSchema'

// Server 2.3 behaviours: documents belong to the user who created them (read: own).
export default defineMongocampCollection({
  name: 'e2e_owned',
  schema: looseSchema<{ name: string }>('e2e'),
  validation: 'warn',
  owner: true,
})
