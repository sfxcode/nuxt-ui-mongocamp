import { looseSchema } from '../support/looseSchema'

// Server 2.11: drafts (published state + working copy) with audit (publish/unpublish/discardDraft, restore of a version).
export default defineMongocampCollection({
  name: 'e2e_drafts',
  schema: looseSchema<{ name: string, qty?: number }>('e2e'),
  validation: 'warn',
  drafts: true,
  audit: true,
})
