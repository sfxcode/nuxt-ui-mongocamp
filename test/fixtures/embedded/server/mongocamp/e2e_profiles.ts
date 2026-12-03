import { looseSchema } from '../support/looseSchema'

// Server 2.11: a file reference into the declared bucket e2e_avatars, next to a document reference.
export default defineMongocampCollection({
  name: 'e2e_profiles',
  schema: looseSchema<{ name: string }>('e2e'),
  validation: 'warn',
  refs: { avatarId: { bucket: 'e2e_avatars' }, customerId: 'e2e_customers' },
})
