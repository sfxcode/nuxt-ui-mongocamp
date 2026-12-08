# MongocampCollectionData

Paginated, filterable, sortable document table for a collection, with insert/edit/delete, import, bulk edit and bulk delete, a filter builder, page export and a column menu, and — for GridFS bucket collections — per-row download and bucket upload.

## Usage

```vue
<template>
  <MongocampCollectionData collection-name="myCollection" />
</template>
```

## Props

| Prop | Type | Description |
|---|---|---|
| `collectionName` | `string` | Required. Collection to browse. |
| `aggregatePath` | `string` | Base path of the page rendering [`MongocampAggregationBuilder`](/components/mongocamp-aggregation-builder). With it the toolbar has an **Aggregate the matching documents** link to `<aggregatePath>/<collectionName>/aggregate?filter=<applied Lucene>`, plus `&matchCase=true` when the table matches case (the page passes both to the builder). The filter is in that page's URL, so the link is disabled for a filter over 6 000 encoded characters. No link without it (default empty). |
| `infoPath` | `string` | Base path of the page rendering [`MongocampCollectionInfos`](/components/mongocamp-collection-infos); the "index created" toast links to `<infoPath>/<collectionName>`. Default `/secured/admin/collections`. |
| `persistState` | `boolean` | Remember page size, sort and hidden columns per collection in `localStorage` (see [`useMongocampPersistedState`](/composables/use-mongocamp-persisted-state)). Default `true`; the quick search and filters are **not** remembered. |
| `stateKey` | `string` | Extra key part so two tables over the same collection keep separate state. |
| `hideRefresh` | `boolean` | Hide the component's own reload button, e.g. when the page calls the exposed `refresh()` from its own header. Default `false`. |
| `stickyActions` | `boolean` | Keep the row actions column (view / edit / delete) fixed at the right edge while the table scrolls sideways. Default `true`; `false` lets it scroll with the other columns. |
| `stickyId` | `boolean` | Keep the first data column (usually `_id`) fixed at the left edge while the table scrolls sideways. Default `false`. |
| `pageSizes` | `number[]` | Page sizes offered in the size select. Default `[10, 20, 50, 100]`; non-positive or fractional entries and duplicates are dropped (an empty result falls back to the default). |
| `defaultPageSize` | `number` | Size a collection opens with until a size is remembered for it. Default `20`; if it is not one of `pageSizes`, the second offered size is used. A remembered size counts only while it is still offered. |
| `initialFilter` | `string` | A Lucene filter the table opens with — see [initial filter](#initial-filter). |
| `initialMatchCase` | `boolean` | With `initialFilter`: match the case of its wildcard terms. |

## In a page with its own header

The component can hand its toolbar to the page around it:

- **`refresh()`** is exposed — call it through a template ref from your own reload button, and set `hideRefresh` to drop the built-in one.
- **`toolbar` slot** — your own buttons, placed beside the built-in ones.
- **`changed` event** — emitted after documents were inserted, saved, deleted, bulk-edited or imported, or a file was uploaded, once the component has reloaded. Never on a failed or cancelled action, never on a plain reload.

```vue
<script setup lang="ts">
const list = useTemplateRef<{ refresh: () => void }>('list')
</script>

<template>
  <header>
    <h1>My title</h1>
    <UButton icon="i-lucide-refresh-cw" @click="list?.refresh()" />
  </header>
  <MongocampCollectionData ref="list" :collection-name="name" hide-refresh @changed="reloadOtherLists">
    <template #toolbar>
      <UButton>Mine</UButton>
    </template>
  </MongocampCollectionData>
</template>
```

## Columns

Columns are derived from the first fetched row's keys (`_id` first, `metaData` last, everything else A–Z). The first data column stays pinned while the table scrolls sideways, so rows stay identifiable on narrow screens; the [column menu](#toolbar) hides and shows the rest.

### Index this field

Managers (`useMongocampRoles().isManager`) get a small menu next to the sort button of each data column: **Create ascending index** / **Create descending index**. It makes one plain single-field index through [`useMongocampIndex().createIndexForField`](/composables/use-mongocamp-index). It is not offered for GridFS bucket collections, for `_id` (always indexed) or for the `metaData` object, nor to non-managers.

On success a toast names the index and offers **View indexes** (the info page, see `infoPath`). On failure a toast shows the server's own message (a conflicting existing index, for example) with the database address removed. Asking for an index that already exists is **not** an error: MongoDB treats an identical request as a no-op and the server answers with the same index name. Compound, unique, text and expiring indexes stay in the Indexes card of `MongocampCollectionInfos`.

## Cell rendering

- ISO timestamp strings (date **and** time, e.g. `2018-02-02T22:23:44Z`) and MongoDB `$date` extended JSON → locale-formatted date string, decided per cell — a column that mixes both formats renders consistently. Date-only strings (`2018-02-02`) are left as they are
- MongoDB `$oid` → monospaced ID string
- `{ $string }` (text that looks like a date but is stored as text) → that text, never a date
- Binary, regular expression, timestamp, MinKey/MaxKey wrappers → a short monospaced text (`Binary(00, 12 bytes)`, `/a.c/i`, `Timestamp(1700000000, 1)`, `MinKey`)
- `metaData` objects (with `created`/`updated` fields) → structured `created` / `updated` / `by` rows
- Other scalar values longer than 60 characters are truncated with `…`; the full value is available via a hover tooltip
- All other objects and arrays → icon button (`{}` / list); click opens a modal with pretty-printed JSON

## Filtering & sorting

- The search input is debounced (300ms) and built with [`useMongocampQuery`](/composables/use-mongocamp-query)'s `like`/`or` helpers (`col1:"*term*" OR col2:"*term*"`) across all text columns (plain strings and `{ $string }` values) — disabled until at least one such column exists.
- **Case:** the server matches wildcards case-sensitively, so every request whose filter has a wildcard (the quick search always does) is sent with `filterCaseInsensitive=true` — unless **Match case** is on in the [query bar](#query-bar). The same rule goes with the count, select-all-matching delete/edit, export all, the chart and the copy dialog.
- Column headers are clickable and trigger a server-side sort (`field` / `-field`). Every request gets a total order: the sort, then `_id` (`stableSort` in `utils/cursorPaging.ts`), so ties are always broken the same way.
- The **Filters** button (badge = number of active conditions) opens a [`MongocampFilterBuilder`](/components/mongocamp-filter-builder) panel. **Apply filters** reloads from page 1; each applied condition shows as a removable chip with a **Clear filters** link. The builder and the search input narrow the result together (AND).
  - The fields offered come from the rows on the first page, with their types inferred from the values. `_id` is offered with `equals`, `notEquals`, `oneOf` (24-character hex ids) and, since server 2.2, *starts with* / *ends with* / *contains* on its hex text (hex characters only, any case); arrays and objects offer *exists* / *does not exist*. The button is disabled for an empty collection.
  - Applied filters, the panel and the draft are reset when `collectionName` changes and by the reload button.
  - **Value suggestions:** focusing the value of a text field's *equals* / *not equals* / *is one of* condition lists that field's distinct values (one `distinct` request per field, cached until the collection changes or the table is reloaded; sorted, up to 100). A field with more than 100 distinct values (names, ids) gets no suggestions — an arbitrary hundred would only mislead — and a failed lookup quietly leaves a plain input.

## Toolbar

- **Filters** — see above.
- **Import documents** — opens [`MongocampImport`](/components/mongocamp-import): load a JSON or CSV file, check the preview and insert it in batches. Not shown for GridFS bucket collections; the table reloads when rows were imported.
- **Columns** — a checklist of every data column; unchecked columns are hidden (and left out of the CSV export). Resets when you reload or switch collection.
- **Export** — downloads the rows **on the current page**, as JSON (full documents, extended JSON unwrapped to plain values) or CSV (visible columns; nested values as JSON; RFC 4180 quoting). No extra request is made, so export what you need page by page, or raise the page size first. An integer beyond 2^53 is written with every digit (a bare number in JSON). To export the whole collection or everything a filter matches, use [`useMongocampExportAll`](/composables/use-mongocamp-export-all).
- **Rows per page** — 10, 20 (default), 50 or 100; changing it reloads from page 1.
- **Paging** — **next** loads the following page by the server's **cursor** (`after=`, from the `x-pagination-next` header of the page before), so every step costs the same however deep; **previous** reuses the cursor remembered for that page. A jump to a page not reached by stepping (first, last, a typed number) uses the page number. The remembered cursors belong to one list — collection, filter, sort, fields, page size and case rule — and are forgotten when any of them changes.
- **Reload** — refetches and resets sorting, search, filters and column choices.

## Selecting, editing and deleting several documents

The first column is a checkbox column (with select-all for the current page). While rows are selected a bar shows **N selected · Delete selected · Edit selected · Clear selection** ([`MongocampBulkDelete`](/components/mongocamp-bulk-delete)).

- **Edit selected** ([`MongocampBulkEdit`](/components/mongocamp-bulk-edit)) sets one scalar field to one value on every selected document, in one request per 100 documents. Fields that were not updated stay selected and are reported; `metaData` is not touched.
- **Delete selected** asks for confirmation first, listing the first few ids.

- The selection is dropped whenever the table reloads — paging, sorting, searching, filtering, page size — so rows you can no longer see are never deleted.
- Deletion is one `deleteMany` request for the selection (with a one-by-one fallback); if some fail the rest are still deleted, the failed ones stay selected and the modal reports how many failed and why. Documents whose `_id` is not a 24-character hex string can only be deleted one by one, and cannot be bulk-edited. A document that is already gone (`404`, deleted in another tab) counts as deleted.
- GridFS bucket collections (`*.files` / `*.chunks`) have no selection: deleting those documents one by one would orphan the other half of a file. Use [`MongocampBucketFiles`](/components/mongocamp-bucket-files) for buckets.

## When loading fails

A failed load shows a [`MongocampErrorAlert`](/components/mongocamp-error-alert) above the table (retry, or "log in again" when the session has expired) instead of an empty table, and an empty result shows an empty state. A search or filter the server rejects answers `400`; when that happens while a search or filter is active the alert says **"The filter could not be applied"** and offers **Clear filters** (which drops the search and every condition). A 401 is shown as an expired session; any other failure keeps the generic message. No extra request is made.

## Without a write grant

The table is read-only for a user whose grant for this collection has no `write` — no insert, import, edit, delete or row selection (so no bulk edit or delete either); rows, filtering, sorting, the column menu and export stay. The decision comes from the server's answer to `GET /auth/permissions` ([`useMongocampPermissions`](/composables/use-mongocamp-permissions)): administrators, [server proxy mode](/guide/server-proxy-auth), a permission check that has not answered or failed and GridFS bucket collections always keep every control, and the server refuses a write without a grant anyway — this only hides what could not work.

## Insert / Edit / Delete

- **Insert / Edit** — opens a form generated by `@sfxcode/nuxt-ui-formkit`'s `FUAutoForm`, which infers a FormKit schema directly from the currently-loaded page of rows (unwrapped via [`useMongocampExtendedJson`](/composables/use-mongocamp-extended-json)) — scalar fields, nested objects, and arrays (including arrays of objects, with `FUAutoForm`'s own add/clone/delete row controls) all render as real inputs instead of raw JSON. `_id` is stripped from the samples/form data before they ever reach `FUAutoForm`, so it never appears as an editable field — it is not something a document's own value should drive. Saving rewraps the form data back through `useMongocampExtendedJson`, stamps `metaData` via `useMongocampDocument`'s `ensureMetaData`, then calls `documentApi.insert` (any `_id` is stripped before sending). FormKit's internal `slots` form entry is dropped first so it never lands in a document.
- **Large integers stay exact.** The server sends an integer beyond 2^53 as `{ $numberLong: "…" }`, and the component reads the response text itself (`utils/bigIntJson.ts`) so no `JSON.parse` can round it (`9007199254740993` would otherwise show as `9007199254740992`): such an integer is shown, edited and exported as its exact digits, and written back as `{ $numberLong }` when you change it. An untouched one is never part of an edit request. In the edit form it is a text field, and the filter builder still offers number operators for it.
- **Edit sends only what changed** — the edited document is compared with the row it was opened from (values compared as plain values, so a date or number that merely round-tripped through its extended-JSON wrapper — or a date the server prints without its zero milliseconds — is not a change) and sent with `documentApi.updateDocumentPartial`: a changed leaf of a nested object as a dotted key (`nested.y`), an array or a changed `$date`/`$oid`/number wrapper as a whole value, a removed field as `$unset`, plus `metaData.updatedBy`/`metaData.updated`. A concurrent change to another field of the same document is therefore not overwritten, and fields the form never saw are simply not part of the request. Nothing changed ⇒ the dialog closes without a request. If the server answers `404` (or reports `matchedCount: 0`) the document is gone and the dialog shows "The document no longer exists." A change a partial update cannot express (a top-level field name containing a dot or starting with `$`) falls back to the full `documentApi.update`. Helpers: `utils/documentDiff.ts`.
- **Empty-collection fallback** — if the currently-loaded page has zero rows, there's nothing to infer a schema from, so Insert falls back to a raw-JSON textarea modal instead (Edit never hits this path, since editing requires an existing row to have been loaded in the first place).
- **Delete** — confirmation modal, then `documentApi._delete`; a document that is already gone (`404`) counts as deleted and the table reloads.

### Unsaved changes

The insert/edit dialog knows when it holds changes: the form compares its live value with the one it started with
(`dirty-behavior="compare"`, [nuxt-ui-formkit](https://github.com/sfxcode/nuxt-ui-formkit) 1.8.1), so a value changed back is
not a change; the JSON fallback compares its text. With changes, **closing the dialog** (X, Esc, click outside, Cancel),
**leaving the page** (any route change; the target is kept and followed after **Discard**) and **closing or reloading the tab**
ask first — *Discard unsaved changes?* with **Keep editing** / **Discard** inside the dialog. Saving closes it without a
question. The form's **Reset** button returns every field to the value the dialog opened with. An untouched dialog closes
without a question.

## `mc_users`

MongoCamp's own user documents carry the password hash and the API key, and the server returns both to an administrator. The
table never shows `password` and `apiKey` — not in the cells, the View drawer, Compare or a page export — and treats `mc_users`
as read-only (no insert, edit, delete or selection, no **Export all matching**), with a note saying so. The two fields are not
offered in the filter builder, and the aggregation builder hides them too. Users are managed with
[`MongocampUsers`](/components/mongocamp-users).

## GridFS bucket collections

When `collectionName` ends in `.files` or `.chunks` (i.e. you're browsing a GridFS bucket), the toolbar and actions column change:

- The **Insert** (+) button is replaced with an **Upload** button — picks a file and uploads it to the underlying bucket via `fileApi.insertFile`.
- Each row gets a **Download** button that fetches the file (by `_id` on `.files` rows, by `files_id` on `.chunks` rows) and triggers a browser download using the real filename.

This logic is provided by [`useMongocampFiles`](/composables/use-mongocamp-files) — see that page for the bucket-naming convention and how file IDs are resolved from each row shape.

## Related composables

- [`useMongocampCollectionPaging`](/composables/use-mongocamp-collection-paging)
- [`useMongocampFiles`](/composables/use-mongocamp-files)
- [`useMongocampQuery`](/composables/use-mongocamp-query) / [`useMongocampQueryBuilder`](/composables/use-mongocamp-query-builder) — for building custom Lucene filters
- [`useMongocampExtendedJson`](/composables/use-mongocamp-extended-json) — extended-JSON unwrap/rewrap that feeds `FUAutoForm`'s Add/Edit modal
- [`useMongocampDocument`](/composables/use-mongocamp-document) — `ensureMetaData` stamps `metaData` on insert/update
- [`useMongocampFilterBuilder`](/composables/use-mongocamp-filter-builder), [`useMongocampExport`](/composables/use-mongocamp-export), [`useMongocampBulkDelete`](/composables/use-mongocamp-bulk-delete) — the logic behind the filter panel, page export and bulk delete
- [`useMongocampImport`](/composables/use-mongocamp-import) — the batched insert behind the import dialog

## Viewing documents

Every row has a **View** button (also without a write grant) that opens the document in a drawer with [`MongocampDocumentView`](/components/mongocamp-document-view): typed values, copy of path and value, tree or JSON. The row appears at once and is replaced a moment later by the **typed read** of the document (`extendedJson=canonical`, see below), so the viewer shows the real types — an id, a date, `int` / `long` / `double` / `decimal`, and text that merely looks like a date — instead of what the table's relaxed read can tell apart (if that request fails the table's row stays). A **Table | JSON** switch in the toolbar shows the page as JSON text.

## Filters

The filter builder's field list comes from the server's field analysis for the **whole collection** ([`useMongocampFieldTypes`](/composables/use-mongocamp-field-types), `fields/detail`), not from the rows on screen: a field the current page lacks is still offered, nested paths (`address.city`) are offered and filtered with the server's dotted-path Lucene (verified live: equals, wildcard, ranges, negation), arrays and objects are offered for *exists* / *does not exist*, and binary fields are left out. While the analysis loads, or when it fails, the fields of the loaded rows are used as before. It is loaded when the collection changes and after an insert or import.

## Charting what the table shows

The **Chart a field** button (not for GridFS collections) opens a dialog with a field select and a chart ([`MongocampCollectionCharts`](/components/mongocamp-collection-charts)) of that field over **the documents the table currently matches**: the applied Lucene filter (quick search + filter builder) is sent in the aggregate request body (any length, with the table's case rule) and the server applies it as the first `$match`. Only fields with something to count are offered — text, numbers, dates, booleans (no `_id`, objects or arrays).

## Comparing two documents

**Compare selected** (exactly two ticked rows) reads both documents with their real types (`extendedJson=canonical`, two parallel requests) and opens [`MongocampDocumentCompare`](/components/mongocamp-document-compare) on them, so an `int` 5 and a `long` 5, or a `double` and a `decimal` with the same text, show up as a **type change** with both types named. If a read fails, the table's rows are compared and the dialog says that types were not compared.

## Inserting with the collection's types

An insert (and a field the edited document did not have) is written with the collection's field types from [`useMongocampFieldTypes`](/composables/use-mongocamp-field-types): a field that holds **text** everywhere stays text even when the new value looks like a timestamp (written as `{ $string }` — the server would otherwise store it as a date), an `int` field is written as `{ $numberInt }`, a long keeps its digits. Fields with more than one type found, or without a known type, are written as plain JSON and the old rule applies (a timestamp-shaped text becomes a date).

## Typed reads

The table's own page is a **relaxed Extended JSON** read: ids are `{ $oid }`, dates `{ $date }`, a long beyond 2^53 `{ $numberLong }`, decimals `{ $numberDecimal }` and date-looking text `{ $string }`, but `int`, `long` and `double` are all bare numbers — canonical, which tells them apart, would about triple the page's size. Everything that needs the real types reads **one document** with `extendedJson=canonical` — **View**, **Edit** and **Compare selected**. Canonical writes `{ $oid }`, `{ $date }`, `{ $numberInt }`, `{ $numberLong }`, `{ $numberDouble }`, `{ $numberDecimal }`, and `{ $string }` for text that looks like a timestamp.

**Edit** always starts from that typed document (one request), and the save writes every value back as the type it had: an edited `int` goes back as `{ $numberInt }` instead of becoming a long, a decimal stays a decimal, and text such as `"2026-01-01T00:00:00.000Z"` is sent as `{ $string }` — otherwise the server stores a timestamp-shaped string as a **date** (verified live: that is what happens to a plain string). Untouched fields are not sent at all. The raw-JSON editor shows the canonical wrappers and parses them back as they are.

## Query bar

Below the toolbar sits a [`MongocampQueryBar`](/components/mongocamp-query-bar): the visual filter (button, count and chips), **Match case**, a **sort** (it follows clicks on the column headers), the **fields to load** and the recent/saved queries of the collection. The quick search stays as the simple mode and is ANDed with the bar's filter.

With fields chosen, only those are requested (`projection`); the other columns are hidden and **Edit** loads the complete document first, so a partial row is never written back. A failed load shows a toast and the form stays closed.

## Select all matching

Tick the header checkbox to select the page. When more documents match the current filter, the selection bar offers **Select all N matching documents**. The table counts the matches (`GET …/documents/count`, one request) and **Delete selected** / **Edit selected** then work on the **filter**, not on a list of ids: one `deleteMany` / `updateMany` request with the Lucene filter of the table and the case rule it was counted with ([`useMongocampBulkByFilter`](/composables/use-mongocamp-bulk-by-filter)).

- **No cap, no chunks:** a million matches are one request.
- **Confirmation:** deleting every match needs the **collection name typed**; the count is on the button.
- **Not a snapshot:** the server applies the filter when the request arrives. If the count differs from what the list showed (documents added or removed meanwhile) the bar says so, and the result is reported (`Deleted 500 of 500 documents`).
- **Failure:** the dialog stays open with the server's message and the selection stays, so a retry is one click.
- An empty filter (no quick search, no query) sends `matchAll=true` — the typed collection name is the only guard.
- Reloading, paging, filtering or sorting drops the selection.

## Export all matching

The export menu has **Export all matching…** next to the page exports: it opens [`MongocampExportAll`](/components/mongocamp-export-all) with the current filter, sort and fields and the match count, and the server streams every matching document as JSON, NDJSON or CSV (no document cap; a file cut short — no end marker from the server — is reported as incomplete).

## Declared collections

On a collection declared on the server (2.3, see [Declared collections](/guide/declared-collections)) the table reads
the declaration once ([`useMongocampDeclaration`](/composables/use-mongocamp-declaration)) and then:

- **system and protected fields** are read-only in the edit form (with a note naming them; nuxt-ui-formkit's `readonly`
  overrides, only for fields the document has), left out of an insert and of bulk edit, and never sent as a change; with
  `timestamps` the module's own `metaData` stamp is not added;
- **versioned**: an edit sends the version it was based on; a 409 opens
  [`MongocampVersionConflict`](/components/mongocamp-version-conflict) (apply my changes on top / discard / keep editing),
  a 428 says to reload;
- **softDelete**: delete wording says the document can be restored; **Show deleted** (administrate grant) lists deleted
  documents too (`withDeleted`, also for **Export all matching**) — they carry a *Deleted* badge, have only View, History
  and **Restore** (write grant), and cannot be selected;
- **audit**: a **History** row action opens [`MongocampDocumentHistory`](/components/mongocamp-document-history);
- **refs** (2.4): a **References** menu in the query bar expands references on the page read (at most 5; `QueryState.expand`,
  saved with a query). Cells show the referenced document by name and open it in the view drawer; *not readable* for one
  the user may not see. Edits, bulk actions and the page export use ids; the view has **Show references**, export-all can
  expand JSON/NDJSON. Server 2.6: the edit form **picks** a reference by name (a search over the target), the filter
  button next to a reference narrows the table to its rows, and a row of a referenced collection links to the rows that
  point to it (**Referenced by**). See [Declared collections](/guide/declared-collections#references).
- **drafts** (2.11): readers see the published state only (a never-published document is hidden). A writer gets a
  **Drafts** switch (`data-test="show-drafts"`, off at first) that lists the working copies (`drafts=true`, from page 1);
  the `_status` column is a badge — *Draft*, *Published*, or *Unpublished changes* when the server marks pending changes
  (it does so only after a replace; a partial edit's pending values show without a marker); `_draft`/`_draftReplace` are
  never shown. The edit form always starts from the working copy (the save goes there). A new document is a draft: with
  **Drafts** off a toast says so. Export all, the aggregate link, the chart and *select all matching* are off while drafts
  are shown (the server has no `drafts` there). A writer's rows get a **Publishing** menu (`data-test="draft-actions"`): a
  draft → **Publish**; a published document → **Publish changes**, **Discard changes** and **Unpublish** (the last two
  confirm first; discarding with nothing pending says so — the server answers 400). Each reloads and emits `changed`;
  the history shows *Published*, *Unpublished* and *Changes discarded*. Reload starts afresh with Drafts off, like Show
  deleted.
- **views** (2.10): a **Views** button (only when the collection declares views) opens [`MongocampCollectionView`](/components/mongocamp-collection-view) in a dialog.
- **search** (2.10): the query bar's search box sends `q` with the page read — relevance order without a sort (the table then
  sends no `_id` tie-breaker) and pages by page number (the server has no cursor for `q`). The server ignores `q` in exports,
  aggregations and filter-based bulk writes, so **Export all matching…**, the aggregate link, **Chart a field** and *select
  all matching* are off while a search is active (the page export still works).
- **file references** (2.11, a ref with `bucket`): the cell shows the file — its name when expanded (the References menu
  offers file references too; bucket grants are not in `/auth/permissions`, so they are offered and an unreadable one shows
  *not readable*), else its id — and opens [`MongocampFilePreview`](/components/mongocamp-file-preview) (an unexpanded id loads
  the file information first). The edit form takes the file id as 24-hex text naming the bucket (no picker); new values are
  written as ObjectIds; bulk edit leaves the field out; exports write the id back as `{ $oid }`.

An undeclared collection behaves exactly as before.

## Initial filter

`initialFilter` (Lucene) opens the table already filtered — for a page that reads it from its URL, like the playground's
data page (`?filter=…&matchCase=true`), which the module's lookup links open. The query bar shows it as one removable
chip; sort, fields and page size stay as remembered, and the filter itself is never remembered. A new value replaces the
filter on screen and starts at page 1. A filter the server refuses shows **Clear filters** like any other.

```vue
<MongocampCollectionData :collection-name="name" :initial-filter="route.query.filter" />
```

## Irregular documents in the edit form

The form is inferred from the page rows **and the edited document** (nuxt-ui-formkit 1.6), so a field that is `null` in
every row on the page (an unreadable reference, say) still gets its input. A field that is `null` in the edited document
but an object in another row (an address) opens as an empty group with optional fields and is saved as `null` again when
left empty.

## Server limits (2.5, 2.6)

- **`PAGING_MAX_ROWS`**: server 2.6 tells the cap up front ([`useMongocampLimits`](/composables/use-mongocamp-limits)), so
  no page size above it is offered (a cap above every size changes nothing); and when a page comes back with fewer rows
  than asked (`x-pagination-rows-per-page`) the table pages with that size from then on. Either way it says *The server
  reads at most n documents per page*.
- **Export page as CSV for spreadsheets** writes a text cell that starts with `=`, `+`, `-`, `@`, tab or CR with a
  leading `'` (like the server's `EXPORT_CSV_ESCAPE_FORMULAS`), so a spreadsheet shows it instead of running it.
- **Export all matching** says before the export when `EXPORT_MAX_DOCUMENTS` cuts it, and reports a file the server
  stopped at that limit (its end marker / `x-export-max-documents`, server 2.6).
