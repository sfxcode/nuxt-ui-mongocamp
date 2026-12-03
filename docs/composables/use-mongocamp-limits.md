# useMongocampLimits

The limits of the server (2.6, `GET /system/capabilities` → `limits`), readable by **every** signed-in user — so a component
can respect a limit before the server refuses a request.

```ts
const { limits, status, load } = useMongocampLimits()
await load()
if (limits.value.gridfsUploadMaxBytes !== undefined && file.size > limits.value.gridfsUploadMaxBytes) { /* … */ }
```

| Return | Description |
|---|---|
| `limits` | `ComputedRef<ServerLimits>` — only the limits that are **on** (`0` on the wire is "off" and left out): `bodyMaxBytes`, `pagingMaxRows`, `exportMaxDocuments`, `gridfsUploadMaxBytes`, `importMaxBytes`, and since server 2.11 the rate limits as configured text (`rateLimitLogin` `10/15m`, `rateLimitRequests`). Empty until loaded and after a failure — treat "unknown" like "no limit", the server still refuses what is too large |
| `status` | `'idle' \| 'loading' \| 'ready' \| 'failed'` |
| `load(force?)` | Asks once per signed-in user; callers asking together share one request. Never throws; 15 s timeout |

The cache is a shared `useState` per signed-in user: another user starts empty, and an answer that arrives after the user
changed is dropped. The pure part is `utils/serverLimits.ts` (`normalizeLimits`).

Used by [`MongocampCollectionData`](/components/mongocamp-collection-data) (no page size above `pagingMaxRows`),
[`MongocampBucketFiles`](/components/mongocamp-bucket-files) (an upload over `gridfsUploadMaxBytes` is not sent) and
[`MongocampExportAll`](/components/mongocamp-export-all) (says before the export that `exportMaxDocuments` cuts it).
[`MongocampServerInfo`](/components/mongocamp-server-info) lists all limits.
