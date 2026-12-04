// Server 2.11 migration example (plan 38 phase 16): orders written without a status get `open`. Runs once per database,
// at the start (`MIGRATIONS_ON_START`) or from the Maintenance page; `collection()` writes through the API rules as the
// user `system` (timestamps, versions, audit apply).
export default defineMongocampMigration({
  description: 'orders without a status are open',
  async up({ collection }) {
    await collection('orders').updateMany({ status: { $exists: false } }, { status: 'open' })
  },
})
