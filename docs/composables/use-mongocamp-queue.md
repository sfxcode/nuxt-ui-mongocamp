# useMongocampQueue

The job queue of server 3.0 (administrators). Used by [`MongocampJobQueue`](/components/mongocamp-job-queue).

```ts
const { list, retry, remove } = useMongocampQueue()
const { rows, total } = await list({ state: 'failed', name: 'sendMail', page: 1, rowsPerPage: 25 })
await retry(rows[0].id)   // 'retried' | 'gone'
await remove(rows[0].id)  // 'removed' | 'gone'
```

- `list({ state?, name?, page = 1, rowsPerPage = 25, signal? })` — `GET /system/queue`, newest first; rows from `utils/queue.ts` `queueRow` (`{ id, name, state, attempts, maxAttempts, runAt, createdAt, finishedAt, lastError, payload, key }`, times in ms, payload as JSON text); `total` from `x-pagination-count-rows`. 15 s timeout unless a `signal` is given.
- `retry(id)` — `POST /system/queue/{id}/retry` (a failed job runs again); `remove(id)` — `DELETE /system/queue/{id}`. An unknown job (`404`) resolves `'gone'`; deleting a running job (server 3.1: `409`, code `4094`) resolves `'running'`; other failures reject.
- Rules for a UI in `utils/queue.ts`: `queueActions(row)` (retry only `failed`, delete everything but `running`), `queueStateColor(state)`.
