import { looseSchema } from '../support/looseSchema'

// Server 2.10: multi-tenancy — every document belongs to the tenant of its creator.
export default defineMongocampCollection({
  name: 'e2e_tenant',
  schema: looseSchema<{ name: string }>('e2e'),
  validation: 'warn',
  tenant: { field: 'tenantId', of: ({ user }) => (user.userId === 'e2e-admin' ? null : 'acme') },
})
