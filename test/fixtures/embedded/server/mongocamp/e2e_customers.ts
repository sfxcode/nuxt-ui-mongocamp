import { looseSchema } from '../support/looseSchema'

// Server 2.4: the target of the references of e2e_orders.
export default defineMongocampCollection({
  name: 'e2e_customers',
  schema: looseSchema<{ name: string, email?: string }>('e2e'),
  validation: 'warn',
})
