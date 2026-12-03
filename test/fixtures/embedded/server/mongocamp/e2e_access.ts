import { looseSchema } from '../support/looseSchema'

// Server 2.10: access rules (on top of the grants) and a field rule; administrators bypass them.
export default defineMongocampCollection({
  name: 'e2e_access',
  schema: looseSchema<{ name: string, salary?: number }>('e2e'),
  validation: 'warn',
  access: {
    create: ['e2e-access-writer'],
    update: ({ user }) => ({ name: { $ne: `locked-${user.userId}` } }),
    delete: false,
  },
  fields: { salary: { read: ['e2e-hr'], write: ['e2e-hr'] } },
})
