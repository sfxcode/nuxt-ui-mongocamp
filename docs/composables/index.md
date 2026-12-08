# Composables

All composables are auto-imported.

| Composable | Purpose |
|---|---|
| [`useMongocampAdmin`](/composables/use-mongocamp-admin) | User and role CRUD |
| [`useMongocampCollectionPaging`](/composables/use-mongocamp-collection-paging) | Reactive state for paginated collection queries |
| [`useMongocampDocument`](/composables/use-mongocamp-document) | Document-level helpers (metadata stamping, partial updates) |
| [`useMongocampSchema`](/composables/use-mongocamp-schema) | Infers a schema from sampled documents; generates a matching TS interface |
| [`useMongocampFiles`](/composables/use-mongocamp-files) | GridFS bucket detection, file-id resolution, upload (also `uploadFiles`)/download/`fetchFileBlob` |
| [`useMongocampIndex`](/composables/use-mongocamp-index) | Create/list/delete MongoDB indexes (standard, unique, text, expiring) |
| [`useMongocampJobs`](/composables/use-mongocamp-jobs) | List/register/update/execute/delete scheduled background jobs |
| [`useMongocampWebhooks`](/composables/use-mongocamp-webhooks) | Outbound webhooks (server 3.0): list, create (secret once), update, remove, deliveries |
| [`useMongocampQueue`](/composables/use-mongocamp-queue) | The job queue (server 3.0): list by state/name, retry, delete |
| [`useMongocampAccount`](/composables/use-mongocamp-account) | Account self-service: profile, password change, API key regeneration |
| [`useMongocampMaintenance`](/composables/use-mongocamp-maintenance) | list/run backups and migrations (server 2.11, administrators) |
| [`useMongocampSystem`](/composables/use-mongocamp-system) | Read-only database viewer (list, per-database info, collections), cluster members and masked server settings |
| [`useMongocampExport`](/composables/use-mongocamp-export) | `rowsToCsv` and `downloadTextFile` for exporting rows already on screen |
| [`useMongocampFilterBuilder`](/composables/use-mongocamp-filter-builder) | Turns filter rows (field, operator, value) into one Lucene query; type-aware operators, injection-safe |
| [`useMongocampAdminGate`](/composables/use-mongocamp-admin-gate) | `blocked` / `message` for components that need an administrator: show "administrators only" without a request |
| [`useMongocampFieldTypes`](/composables/use-mongocamp-field-types) | field paths with the types of their values for a collection (`fields/detail`, cached): filter fields, write hints |
| [`useMongocampDeclaration`](/composables/use-mongocamp-declaration) | the declaration of a collection (server 2.3: behaviours, system/protected fields), cached per collection and user; 404 ⇒ `null` |
| [`useMongocampSelf`](/composables/use-mongocamp-self) | who "I" am in both auth modes: the signed-in user, or in proxy mode the api key's user (asked once) |
| [`useMongocampLimits`](/composables/use-mongocamp-limits) | the limits of the server (2.6: body, page rows, export documents, upload, import), cached per user; empty = unknown |
| [`useMongocampReferenceOptions`](/composables/use-mongocamp-reference-options) | the reference picker's choices: search a declared reference's target by name, label ids (cached per user), read grant |
| [`useMongocampHistory`](/composables/use-mongocamp-history) | audit records of a document or a collection (server 2.3), paged display rows, longs exact |
| [`useMongocampViews`](/composables/use-mongocamp-views) | runs a declared view (server 2.10) with parameters, one page, longs exact |
| [`useMongocampDrafts`](/composables/use-mongocamp-drafts) | publish / unpublish / discard the working copy of a document (server 2.11 drafts) |
| [`useMongocampSessions`](/composables/use-mongocamp-sessions) | the signed-in user's own sessions (server 3.0): `list` (`null` = no sessions), `revoke`, `revokeOthers` |
| [`useMongocampSoftDelete`](/composables/use-mongocamp-soft-delete) | `restoreDocument` of a soft-deleted document (server 2.3); 404 ⇒ `'notDeleted'` |
| [`useMongocampActAs`](/composables/use-mongocamp-act-as) | Administrators: write as another user (`X-AUTH-ACT-AS`); `set`/`clear`/`target`, header on writes only |
| [`useMongocampBulkByFilter`](/composables/use-mongocamp-bulk-by-filter) | `countDocuments` / `deleteByFilter` / `updateByFilter`: one request each by the Lucene filter of the list |
| [`useMongocampBulkDelete`](/composables/use-mongocamp-bulk-delete) | `runBulkDelete`: delete many items with limited concurrency (or one request per chunk) and a per-item failure report |
| [`useMongocampImport`](/composables/use-mongocamp-import) | `importRows`: insert documents in batches with a per-batch failure report; `importNdjson`: send a NDJSON file to the server as it is |
| [`useMongocampAggregation`](/composables/use-mongocamp-aggregation) | `runAggregation` (server-side paging, optional `count=none`, deny-listed stages refused), `listDistinct`, `sampleDocuments`, readable aggregation errors |
| [`useMongocampError`](/composables/use-mongocamp-error) | Maps API errors (network / 401 / 403 / 404 / other) to readable messages |
| [`useMongocampQuery`](/composables/use-mongocamp-query) | High-level Lucene query helpers (`equals`, `like`, `inRange`, `and`, `or`, …) |
| [`useMongocampQueryBuilder`](/composables/use-mongocamp-query-builder) | Low-level Lucene syntax builder used by `useMongocampQuery` |
| [`useMongocampExtendedJson`](/composables/use-mongocamp-extended-json) | Converts MongoDB extended-JSON documents to/from the plain values `FUAutoForm` binds to |
| [`useMongocampConnection`](/composables/use-mongocamp-connection) | Can the server be reached? `online` / `offline` / `unreachable`, `check()`, `report(error)`; kept current with the `offline` option |
| [`useMongocampSession`](/composables/use-mongocamp-session) | Is the login still usable? Token-expiry check (no request), optional server check (`verify`), `invalidateSession` |
| [`useMongocampRoles`](/composables/use-mongocamp-roles) | Role/route-pattern access checks (`isAdmin`, `isManager`, `canSeeAdmin`, `canSeeManagement`, `isAllowedPathForRoute`, `isLogoutRoute`); powers the global nav guard |
| [`useMongocampCollectionNames`](/composables/use-mongocamp-collection-names) | The collection names, loaded once and shared (sidebar, switcher, panel), split into collections / buckets / `mc_*` |
| [`useMongocampNavigation`](/composables/use-mongocamp-navigation) | The module's pages as role-aware, translated navigation data (`groups`, and `menu` for `UNavigationMenu`) |
| [`useMongocampBreadcrumbs`](/composables/use-mongocamp-breadcrumbs) | The breadcrumb of the current route among the module's pages |
| [`useMongocampPaths`](/composables/use-mongocamp-paths) | The base routes of the app's MongoCamp pages (module option `paths`) — what the components' `*Path` props fall back to |
| [`useMongocampProxyMode`](/composables/use-mongocamp-proxy-mode) | `true` in server proxy mode (no login, the api key decides) |
| [`useMongocampUi`](/composables/use-mongocamp-ui) | The module's look from `app.config.ts` (`nuxtUiMongocamp.ui`), merged over the defaults |
| [`useMongocampPermissions`](/composables/use-mongocamp-permissions) | May the user read / write / administer a collection? From `GET /auth/permissions` (never from the session); UI-level gating that fails open |
| [`useMongocampFetchAll`](/composables/use-mongocamp-fetch-all) | Reads every page of a document or file list by cursor, with a cap, progress and abort (`fetchAllDocuments`, `fetchAllFiles`); rows are relaxed Extended JSON |
| [`useMongocampExportAll`](/composables/use-mongocamp-export-all) | Exports a whole collection or filter as JSON, NDJSON (relaxed or canonical Extended JSON) or CSV, streamed by the server (progress, abort; exact 64-bit integers) |
| [`useMongocampPersistedState`](/composables/use-mongocamp-persisted-state) | A ref remembered in `localStorage` (versioned, size-capped, never throws) |
| [`useMongocampSavedQueries`](/composables/use-mongocamp-saved-queries) | Saved filters and recent history per collection, browser-only, validated and capped; JSON export/import |
| [`useMongocampAutoRefresh`](/composables/use-mongocamp-auto-refresh) | Interval loads for live views: no overlap, backoff, pauses in a hidden tab, stops on unmount |
| [`useMongocampCollectionStats`](/composables/use-mongocamp-collection-stats) | Typed storage sizes and per-index usage (`$indexStats`, host stripped) of one collection |
| [`useMongocampCollectionCopy`](/composables/use-mongocamp-collection-copy) | Copy a collection into a new one (`copyCollection`) and a timestamped quick backup (`backupCollection`) |
| [`useMongocampSavedPipelines`](/composables/use-mongocamp-saved-pipelines) | Saved aggregation pipelines per collection, browser-only, re-checked against the deny-list on every read |
| [`useMongocampServerOverview`](/composables/use-mongocamp-server-overview) | Databases, per-collection sizes (one request for all, capped), cluster and jobs in one call; parts fail independently |
| [`useMongocampClientApi`](/composables/use-mongocamp-client-api) | Mode-switching drop-in for `useMongocampApi()` — session or [server proxy](/guide/server-proxy-auth) mode |
| [`useMongocampProxyApi`](/composables/use-mongocamp-proxy-api) | The server-proxy-mode branch `useMongocampClientApi` switches to |

`@sfxcode/nuxt-mongocamp-server` additionally provides `useMongocampApi()` (raw API clients: `adminApi`, `collectionApi`, `documentApi`, `fileApi`, `bucketApi`, `systemApi`, …) and `useMongocampAuth()` (`login`, `logout`, `isLoggedIn`) — this module's composables are built on top of those. In server code (Nitro routes and plugins) the dependency's client is `useMongocampEventApi(event, token?)` since 2.8; the old server-side name `useMongocampApi(event)` is deprecated (it clashed with the browser composable) and goes in 3.0.
