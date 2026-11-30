import { looseSchema } from '../support/looseSchema'

// Server 2.3 behaviours: timestamps + a required version counter (a write without the version is refused with 428).
export default defineMongocampCollection({
  name: 'e2e_versioned',
  schema: looseSchema<{ name: string, qty?: number }>('e2e'),
  validation: 'warn',
  timestamps: { createdBy: true, updatedBy: true },
  versioned: { required: true },
  protectedFields: ['secret'],
})
