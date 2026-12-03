import { looseSchema } from '../support/looseSchema'

// The target of `orders.customerId` (server 2.4 references), for the manual checks of plan 31. Server 2.11: `avatarId` is a
// file reference into the declared bucket `avatars` (plan 38).
export default defineMongocampCollection({
  name: 'customers',
  schema: looseSchema<{ name: string, email?: string }>('playground'),
  validation: 'warn',
  indexes: [{ fields: { email: 1 }, unique: true, sparse: true }],
  refs: { avatarId: { bucket: 'avatars' } },
})
