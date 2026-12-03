import { looseSchema } from '../support/looseSchema'

// Standard Schema of the parameters of `byStatus`: a non-empty `status` text.
const statusParams = {
  '~standard': {
    version: 1 as const,
    vendor: 'e2e',
    validate(value: unknown) {
      const params = (value ?? {}) as Record<string, unknown>
      if (typeof params.status !== 'string' || params.status === '') return { issues: [{ message: 'is required', path: ['status'] }] }
      return { value: { status: params.status } }
    },
    types: undefined as unknown as { input: { status: string }, output: { status: string } },
  },
}

// Server 2.10: declared views — named read-only aggregations, one with parameters, one without.
export default defineMongocampCollection({
  name: 'e2e_views',
  schema: looseSchema<{ name: string, status?: string, qty?: number }>('e2e'),
  validation: 'warn',
  views: {
    byStatus: {
      params: statusParams,
      description: 'Documents of one status',
      pipeline: ({ status }: { status: string }) => [{ $match: { status } }, { $sort: { name: 1 } }],
    },
    totals: {
      pipeline: () => [{ $group: { _id: '$status', qty: { $sum: '$qty' } } }, { $sort: { _id: 1 } }],
    },
  },
})
