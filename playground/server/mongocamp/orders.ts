import { looseSchema } from '../support/looseSchema'

const STATUSES = ['open', 'paid', 'shipped', 'delivered', 'cancelled']

// Standard Schema of the parameters of the view `byStatus`: one of the seeded statuses (server 2.10 answers refused
// parameters with 400 code 4010 and the issues)
const statusParams = {
  '~standard': {
    version: 1 as const,
    vendor: 'playground',
    validate(value: unknown) {
      const status = ((value ?? {}) as Record<string, unknown>).status
      if (typeof status !== 'string' || !STATUSES.includes(status)) return { issues: [{ message: `one of ${STATUSES.join(', ')}`, path: ['status'] }] }
      return { value: { status } }
    },
    types: undefined as unknown as { input: { status: string }, output: { status: string } },
  },
}

// Every server 2.3 behaviour on one collection, for the manual checks of plan 30 (declaration card, versioned edits,
// conflicts, soft delete + restore, history) and plan 31 (declared indexes, references to `customers`). Everybody with
// the read grant sees every order (owner read: 'all').
export default defineMongocampCollection({
  name: 'orders',
  schema: looseSchema<{ name: string, status?: string, total?: number }>('playground'),
  validation: 'warn',
  timestamps: { createdBy: true, updatedBy: true },
  owner: { read: 'all' },
  softDelete: true,
  versioned: { required: true },
  audit: true,
  protectedFields: ['approved'],
  // server 2.4: synced at the start (own `mongocamp_idx_*` indexes only), and references for `expand`
  indexes: ['status', ['customerId', '-createdAt'], { fields: { number: 1 }, unique: true }],
  refs: { customerId: 'customers' },
  // server 2.10: declared views (plan 38 phase 8) — run from the data page's Views button
  views: {
    revenueByStatus: {
      description: 'Orders and revenue per status',
      pipeline: () => [
        { $group: { _id: '$status', orders: { $sum: 1 }, revenue: { $sum: '$total' } } },
        { $sort: { revenue: -1 } },
      ],
    },
    byStatus: {
      params: statusParams,
      description: 'The orders of one status, by number',
      pipeline: ({ status }: { status: string }) => [
        { $match: { status } },
        { $sort: { number: 1 } },
        { $project: { number: 1, name: 1, total: 1, customerId: 1 } },
      ],
    },
  },
})
