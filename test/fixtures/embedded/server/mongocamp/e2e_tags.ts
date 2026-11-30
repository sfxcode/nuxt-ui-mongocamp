import { looseSchema } from '../support/looseSchema'

// Server 2.4: the target of the array reference `tagIds` of e2e_orders.
export default defineMongocampCollection({
  name: 'e2e_tags',
  schema: looseSchema<{ name: string }>('e2e'),
  validation: 'warn',
})
