# useMongocampAdmin

Wraps `adminApi` and `collectionApi` (from `useMongocampApi()`) for user and role management.

```ts
const {
  listUsers,          // (filter?: string) => Promise<UserProfile[]>
  addUser,            // (userId, password, apiKey?, roles?) => Promise<UserProfile>
  deleteUser,         // (userId) => Promise<JsonValueBoolean>  — a user that is already gone (404) counts as deleted
  updateUserRoles,    // (userId, roles) => Promise<UserProfile>
  updateUserPassword, // (userId, password) => Promise<void>
  listRoles,          // (filter?: string) => Promise<Role[]>
  addRole,            // (name, isAdmin?, collectionGrants?) => Promise<Role>
  updateRole,         // (roleName, isAdmin, collectionGrants?) => Promise<Role>
  deleteRole,         // (roleName) => Promise<JsonValueBoolean>  — likewise for a role
  listCollections,    // () => Promise<string[]>
  clearCollection,    // (collectionName) => Promise<JsonValueBoolean>  — deletes every document
  deleteCollection,   // (collectionName) => Promise<JsonValueBoolean>  — drops the collection
  getJsonSchema,      // (collectionName) => Promise<JsonSchema>
  getSchemaAnalysis,  // (collectionName, documents, depth = 3) => Promise<SchemaAnalysis>  — the server's field analysis
  getSuggestedValidator, // (collectionName, sampleSize?) => Promise<SuggestedValidator>  — server 2.3, { validator: { $jsonSchema }, count, sample, warnings }
  getUser,            // (userId) => Promise<UserProfile>
  getRole,            // (roleName) => Promise<Role>
  regenerateUserApiKey, // (userId) => Promise<string>  — the new key, plain
} = useMongocampAdmin()
```

## Clearing and dropping collections

A collection that no longer exists (`404`) has nothing to clear and is already dropped, so `clearCollection` and `deleteCollection` resolve (`{ value: true }`) for it.

`clearCollection` and `deleteCollection` are **irreversible** and have no guard of their own. Put them behind a type-the-name confirmation ([`MongocampConfirmByName`](/components/mongocamp-confirm-by-name)) and keep MongoCamp's `mc_*` collections and GridFS `.files`/`.chunks` members out of reach (they belong to the bucket actions — see [`useMongocampBucket`](/composables/use-mongocamp-bucket)); [`MongocampCollections`](/components/mongocamp-collections) does both. The three collection methods are bounded by a 15 s timeout, so a hung server rejects instead of hanging, and a refused call (`403`, ...) is rethrown unchanged.

## `getSchemaAnalysis`

The server's own field analysis: for every field the number of documents that have it and the split by value type, nested to `depth` levels (default 3). `documents` is how many documents to analyse — pass the collection's count to analyse every one; the value sent is always at least 1 and at most 1 000 000, and asking for more than the collection holds simply analyses everything (a negative size would be a `400`). The server reads about 86 000 documents per second (100 000 in 1.2 s on a local server), so the request is not capped at 15 s like the others: the timeout is 15 s plus 0.05 ms per document, at most 2 minutes (a request that outlasts it rejects with a `TimeoutError`). Counts are exact for nested objects, arrays of objects, mixed types, nulls and sparse fields (checked against generated data). `statisticsFromSchemaAnalysis` (in `utils/schemaAnalysis.ts`) turns the answer into the rows of the field-statistics table. Used by the **Analyze all documents** button of [`MongocampCollectionInfos`](/components/mongocamp-collection-infos#analyze-all-documents).

## `getUser`, `getRole`

Single-entry reads (15 s timeout). They return the same object the list call already carries for that entry, so [`MongocampUsers`](/components/mongocamp-users) and [`MongocampRoles`](/components/mongocamp-roles) render their detail drawers from the list row instead of calling them; they are here for consumers that only know an id.

## `regenerateUserApiKey`

Generates a new API key for a user and returns it as a plain string. The old key **stops working immediately**, and the new one is only available in this return value — show it once and discard it; don't store or log it. The generated client names its method `gnerateNewApiKeyForUser` (sic); that typo is confined to this wrapper. Regenerating the *signed-in* user's key through this path is not what [`MongocampUsers`](/components/mongocamp-users) offers — that is [`useMongocampAccount().regenerateApiKey`](/composables/use-mongocamp-account), because the session profile carries the key.

## `updateRole` replaces the whole grants array

There is no PATCH endpoint for roles — `updateRole(roleName, isAdmin, collectionGrants)` replaces `isAdmin` and the **entire** `collectionGrants` array. When building an edit form:

- Always shallow-clone grants before binding them to the form: `role.collectionGrants.map(g => ({ ...g }))`.
- If your edit form only exposes `isAdmin` (no grant UI), still populate the grants from the role and pass them back on save — otherwise grants are silently wiped.

See [`MongocampRoleGrants`](/components/mongocamp-role-grants) for the full pattern.
