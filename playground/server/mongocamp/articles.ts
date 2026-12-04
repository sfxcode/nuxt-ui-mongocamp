import { looseSchema } from '../support/looseSchema'

// Server 2.11 drafts with audit (plan 38 phases 9–11): new articles are drafts; an edit of a published article goes to its
// working copy until it is published; the history records publish / unpublish / discardDraft and can restore a version.
export default defineMongocampCollection({
  name: 'articles',
  schema: looseSchema<{ name: string, body?: string, tags?: string[] }>('playground'),
  validation: 'warn',
  timestamps: { createdBy: true, updatedBy: true },
  drafts: true,
  audit: true,
  // server 2.10 access rule: only managers delete (administrators bypass); anyone else with the write grant gets 403 code 4033
  access: { delete: ['manager'] },
})
