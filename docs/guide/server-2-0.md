# Server 2.0

The module needs **MongoCamp server 2.0** (`mongocamp-nitro-server`, from `@sfxcode/nuxt-mongocamp-server` ^2.0.0). It runs
**embedded** in your Nuxt app (`mongocamp.server.enabled`) or as the **standalone** image of the same package. The Scala
`mongocamp-server` and the 1.x line are no longer supported, and there is no compatibility code for them.

The dependency needs **Nitro 3**, so add `nitro` to your app's dependencies; it is a peer dependency of this module.

```ts
// nuxt.config.ts — the embedded server
export default defineNuxtConfig({
  modules: ['@sfxcode/nuxt-ui-mongocamp'],
  mongocamp: {
    server: { enabled: true, config: { CONNECTION_DATABASE: 'mongocamp' } },
    refreshToken: true,
  },
})
```

The server's own migration guide (`docs/migration-2.0.md` in `@sfxcode/nuxt-mongocamp-server`) covers the database side: moving
from the Scala server, password hashes, and `MIGRATION_DROP_SCALA_LEFTOVERS`.

## What changes for your code

- **Documents are relaxed Extended JSON.** Ids are `{ $oid }`, dates `{ $date }`, integers beyond 2^53 `{ $numberLong }`,
  decimals `{ $numberDecimal }`, and date-like text `{ $string }`.
  - Plain values come from [`idOf`](/guide/utilities#documents) (`@sfxcode/nuxt-ui-mongocamp/utils`) and
    `unwrapExtendedJson` ([`useMongocampExtendedJson`](/composables/use-mongocamp-extended-json)).
  - **`useMongocampFetchAll`** rows come in this form.
  - [`MongocampExportAll`](/components/mongocamp-export-all) / `useMongocampExportAll` JSON and NDJSON files do too. Pass
    `extendedJson: 'canonical'` (the **Keep exact number types** checkbox) and a re-import keeps Int32/Int64/Double exactly.
  - CSV stays plain.
- **Wildcards are case-sensitive on the server.**
  - The module still searches case-insensitively by default: it sends `filterCaseInsensitive=true` with every wildcard filter.
  - **Match case** in [`MongocampQueryBar`](/components/mongocamp-query-bar) (`QueryState.matchCase`, kept with saved
    queries) switches to the fast case-sensitive match.
  - Components that take a `filter` got a `matchCase` prop. The composables take `filterCaseInsensitive`.
- **Lucene follows Lucene.** [`useMongocampQuery`](/composables/use-mongocamp-query) now writes the direct forms:
  - `_exists_:f` for every type. Like MongoDB `$exists`, it is also true for `null`, `''` and `[]`.
  - open ranges as `*`.
  - `-( … )` for negated groups; the De Morgan rewrite is gone.
  - `f.0:*` for a non-empty array.

  A bare date is midnight UTC, so an upper bound and `onDay` still reach to the end of that day. `fuzzy` and `boost` are
  refused by the server (400).
- **Saved raw Lucene strings** keep their text, and the server now reads them by Lucene's rules. In particular, `a AND b OR c`
  means "a and b"; write `(a AND b) OR c`.
- **404 instead of `200 false`.** Deletes treat "already gone" as done: users, roles, jobs, collections, bucket files, buckets,
  and documents in the data table. `useMongocampError` has a `notFound` kind. A missing collection shows an error on its info
  page.
- **`byId` / `byIds`** also take `{ $oid }`. The `filter` of the bucket file list
  ([`useMongocampBucket().listFiles`](/composables/use-mongocamp-bucket)) is a MongoDB query as JSON text, not Lucene; the
  server ignores a Lucene string there and returns every file.
- **NDJSON import is all or nothing.** After an aborted import, nothing is kept; send the whole file again.

## What the module uses from 2.0

| Server feature | Where you see it |
|---|---|
| `count=none` | samples, `$indexStats` and stage previews skip the count (`runAggregation(…, { skipCount: true })`) |
| cursor paging (`after=` / `x-pagination-next`) | `useMongocampFetchAll` pages by cursor; the data table steps next/previous by cursor and sorts by a total order (the chosen sort, then `_id`) |
| `filterCaseInsensitive` | quick search, filter builder, select-all-matching, export, charts, aggregation, copy |
| `GET /system/capabilities` (every user) | the **MongoDB** badge of [`MongocampVersion`](/components/mongocamp-version) for non-administrators; `/system/info` and `/system/stats` are for administrators |
| schema analysis `sampleSize` | full analysis up to 1 000 000 documents (the server reads ~86 000 per second) |

## Server settings worth knowing

- **`AUTH_GRANT_DENIED_STATUS`**: a missing grant is answered with `401` by default. On a `401` the dependency would clear the
  session, so the module turns that `401` into a `403`
  ([`useMongocampClientApi`](/composables/use-mongocamp-client-api#a-missing-grant-is-not-a-dead-session)). With `403` the
  middleware never fires.
- **`FILTER_TIME_ZONE`**: the zone of dates without one in a filter (default UTC). The module always writes UTC (`Z`).
- **`IMPORT_MAX_BYTES`**: the size limit of an NDJSON import (`413` above it).

## Still in place

- Filters sent in a URL (aggregation, export, count) are refused by the module above 6 000 encoded characters. The 2.0 server
  takes longer URLs, but a proxy in front of it may not. The document list sends its filter in the request body.
- A wildcard on an ObjectId `_id` matches nothing, so `_id` keeps the exact operators only.
- An equality filter on date-like text cannot match: the value is read as a date.
- The aggregation builder refuses the server's default deny-list up front (`$out`, `$merge`, `$function`, `$accumulator`,
  `$where`, `$currentOp`, `$listSessions`, `$collStats`, `$indexStats`). Joins are allowed; the server checks their grants.
