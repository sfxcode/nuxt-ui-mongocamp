# useMongocampHistory

The audit records of a declared collection with `audit` (server 2.3), newest first and paged, as display rows. See
[Declared collections](/guide/declared-collections).

```ts
const { documentHistory, collectionHistory } = useMongocampHistory()
const { rows, total, audited } = await documentHistory('orders', id, { page: 1, rowsPerPage: 20, signal })
const recent = await collectionHistory('orders', { since: '2026-11-01T00:00:00.000Z', operation: 'restore' })
```

| Function | Description |
|---|---|
| `documentHistory(collection, documentId, { page, rowsPerPage, signal })` | `GET …/documents/{id}/history` — read grant (a deleted document: administrators only) |
| `collectionHistory(collection, { since, operation, page, rowsPerPage, signal })` | `GET /mongodb/collections/{name}/history` — administrate grant; a 403 rejects |

Both resolve with `{ rows: HistoryRow[], total, audited }`: `total` from `x-pagination-count-rows`, `audited: false` (and
no rows) for the server's 404 — a collection without audit, or a deleted document the user may not see. An unknown
document id is simply no records. Defaults: page 1, 20 rows, 15 s timeout; `signal` aborts.

The body is read from the response text, so integers beyond 2^53 in `before`/`after` stay exact (`{ $numberLong }`).
`HistoryRow` (`utils/auditEntry.ts`, `toHistoryRow`): `id`, `operation` (`insert`, `replace`, `update`, `delete`,
`softDelete`, `restore`, or `other`), `user`, `at` (`Date | null`), `documentId?`, `before?`, `after?`, `summary?` (a
many-write). `changedPaths(row)` lists what a record changed.
