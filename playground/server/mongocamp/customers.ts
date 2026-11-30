import { looseSchema } from '../support/looseSchema'

// The target of `orders.customerId` (server 2.4 references), for the manual checks of plan 31.
export default defineMongocampCollection({
  name: 'customers',
  schema: looseSchema<{ name: string, email?: string }>('playground'),
  validation: 'warn',
  indexes: [{ fields: { email: 1 }, unique: true, sparse: true }],
})
