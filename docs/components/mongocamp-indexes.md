# MongocampIndexes

The indexes of one collection with their **size** and **how often each was used**, plus creating and dropping them. It is the index card of [`MongocampCollectionInfos`](/components/mongocamp-collection-infos) as a component of its own.

## Usage

```vue
<template>
  <MongocampIndexes
    collection-name="orders"
    :fields="['status', 'customerId', 'createdAt']"
    @changed="reloadStats"
  />
</template>
```

## Props

| Prop | Type | Default | Description |
|---|---|---|---|
| `collectionName` | `string` | — | Required. The component loads and reloads by itself when it changes |
| `canManage` | `boolean` | `true` | `false` hides **Create Index** and the drop buttons (a read-only view). It is a UI hint: the server decides what is allowed |
| `fields` | `string[]` | `[]` | Field names offered while typing a field of a new index |

## Events and methods

| Name | When |
|---|---|
| `changed` | after an index was created or dropped, so a parent can refresh its own numbers (the info cards do) |
| `refresh()` | exposed: reloads indexes, sizes and usage |

## The table

| Column | Shows |
|---|---|
| Index | the name |
| Keys | the fields **in index order** (`country: ↑, age: ↓`); a text index shows its fields as `body (text)` |
| Type | `standard`, or the badges `unique`, `text` (+ its default language), `expire <seconds>`, `sparse`, `partial`, `hidden`, `collation` |
| Size | bytes per index from the collection information |
| Usage | `12 uses since 11/1/2026`, or a **never used since …** badge |

::: tip The order is the server's
The indexes come from `GET …/index/details`, which lists the keys as an **ordered** array — so the order is right for a custom-named compound index too. Order matters: queries must filter on the first field.
:::

::: warning A partial filter is shown as a flag only
The server lists an index's `partialFilterExpression` garbled (`{ "n": { "underlying": null } }`), so the table only says that there **is** a partial filter, never what it is. Creating one works.
:::

::: warning "Never used" is a hint
Usage comes from MongoDB's `$indexStats`, a counter that **starts again whenever the database server restarts** — an index can look unused only because the server restarted recently. The `_id_` index is never flagged. If the usage numbers cannot be read, the indexes are still listed with a note.
:::

## Charts

When two or more indexes have a size (or a use count), a collapsed **Charts** section shows the index size and the uses per index as bars, built from the numbers the table already holds (no request). Each chart has its data table as a text alternative.

## Creating

**Create Index** opens a dialog:

| Type | Fields | Notes |
|---|---|---|
| Standard | 1–8, each ascending or descending | compound when there are several |
| Unique | 1–8 | compound unique works too; fails when existing documents repeat the values |
| Text | 1–8 | one text index may cover several fields (a collection has at most one); the direction is not used |
| Expiring | one (a date field) | *Expire after*: a number and `s`, `m`, `h` or `d` — `3600s`, `7d` |

Every kind but expiring can get a **name**, be **sparse** (only documents that have the field), **hidden** (kept up to date but not used by queries) and have an optional **partial filter** (a MongoDB filter as JSON — only matching documents are indexed; not together with sparse, the form refuses the combination). Compound order is kept: the keys go to the server as an ordered list. The form says what is missing (empty or repeated field, bad duration, a partial filter that is not a JSON object, too many fields) before anything is sent. Creating an index that already exists is a no-op on the server, not an error; an index with the same fields but other options is refused and the server's message is shown. A unique index over duplicate data answers with a readable "the existing documents repeat values of these fields" instead of MongoDB's raw error.

## Dropping

The trash button asks for the **index name** (the same typed confirmation as dropping a collection, [`MongocampConfirmByName`](/components/mongocamp-confirm-by-name)). The `_id_` index has no drop button and the component refuses it as well. An index that is already gone (server 2.8 answers `404`, code `27` — dropped elsewhere meanwhile) counts as dropped: the dialog closes, an info toast says so, the list reloads and `changed` is emitted.

## Declared collections

For a [declared collection](/guide/declared-collections) with `indexes` (server 2.4) the server owns its `mongocamp_idx_*`
indexes: it creates them at every start, re-creates one that was dropped, and drops an own one the declaration no longer
lists. The list marks a declared index *declared* — or, when a behaviour asked for it (server 2.6 `origin`), *for owner*
(…) — and such a leftover *removed at next start*; dropping a declared index
says that it comes back, and the create dialog notes that lasting indexes belong in the declaration. Hand-made indexes
are left alone, by the server and here.

On a collection that is **not** declared, a `mongocamp_idx_*` index (typically copied from a declared collection with
**Also create the same indexes** before server 2.8, which leaves them out) is marked *not managed here*: the server only syncs declared collections, so it keeps such
an index as an ordinary one — until a declaration for this collection is added that does not list it.
