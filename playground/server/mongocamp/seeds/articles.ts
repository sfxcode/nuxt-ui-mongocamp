// Server 2.11 seed (plan 38 phase 17): upserted by `name` at every dev start (`SEED_ON_START`, set by the Nuxt module in
// development) through the API rules as the user `system` — so new articles are drafts, and a second start changes nothing.
// The demo accounts and the sample orders/customers/notes stay in `scripts/playground-seed.mjs` (passwords from .env).
export default defineMongocampSeed({
  collection: 'articles',
  key: ['name'],
  documents: [
    { name: 'Welcome to the drafts demo', body: 'Publish me from the Publishing menu of the data table (turn on Drafts).', tags: ['demo'] },
    { name: 'Second draft', body: 'Edit, publish, unpublish, discard — the history records each step.', tags: ['demo'] },
  ],
})
