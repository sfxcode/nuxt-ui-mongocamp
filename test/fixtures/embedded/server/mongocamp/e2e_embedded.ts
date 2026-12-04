import { looseSchema } from '../support/looseSchema'

// Server 3.0 embeddings: a vector of `name` + `body`, kept in sync through the job queue; a fake embedder (length 3).
export default defineMongocampCollection({
  name: 'e2e_embedded',
  schema: looseSchema<{ name: string, body?: string }>('e2e'),
  validation: 'warn',
  embedding: {
    from: ['name', 'body'],
    dimensions: 3,
    embed: async (texts: string[]) => texts.map(text => [text.length, 1, 0]),
  },
})
