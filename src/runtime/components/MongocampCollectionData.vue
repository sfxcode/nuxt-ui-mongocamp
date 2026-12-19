<script setup lang="ts">
import { computed, h, onBeforeUnmount, onMounted, ref, resolveComponent, shallowRef, toRaw, watch } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import type { Column } from '@tanstack/vue-table'
import { navigateTo, useI18n, useMongocampClientApi, useMongocampError, useMongocampPermissions, useMongocampRoles, useMongocampSchema, useRouter, useToast, useMongocampPaths } from '#imports'
import useMongocampCollectionPaging from '../composables/useMongocampCollectionPaging'
import { useMongocampFiles } from '../composables/useMongocampFiles'
import { useMongocampActAs } from '../composables/useMongocampActAs'
import { useMongocampIndex } from '../composables/useMongocampIndex'
import { unwrapExtendedJson, wrapExtendedJson } from '../composables/useMongocampExtendedJson'
import { actionsHeader, STICKY_ACTIONS } from '../utils/actionsColumn'
import { useButtonLabels } from '../utils/responsiveLabels'
import { readJsonKeepingLongs } from '../utils/bigIntJson'
import { getPath } from '../utils/documentPaths'
import { diffDocument, hasChanges } from '../utils/documentDiff'
import { isIsoDateTimeString } from '../utils/isoDate'
import { formatDocuments, toExportRow, valueToJson } from '../utils/exportDocuments'
import { downloadTextFile, rowsToCsv } from '../utils/exportRows'
import { runBulkDelete } from '../utils/bulkDelete'
import { BulkMatchShortfall, BulkUnaddressableId, buildIdFilter, isEditableField, runBulkUpdate } from '../utils/bulkEdit'
import type { ImportColumnType } from '../utils/importRows'
import { isObjectIdHex } from '../utils/objectId'
import { createSelectColumn } from '../utils/createSelectColumn'
import { operatorsFor, toFilterFieldType } from '../utils/filterBuilder'
import type { FilterFieldType } from '../utils/filterBuilder'
import { activeSearch, emptyGroup, emptyQueryState, parseSortEntry, usableExpand, usableProjection } from '../utils/queryState'
import type { QueryState } from '../utils/queryState'
import useMongocampDocument from '../composables/useMongocampDocument'
import { useMongocampQuery } from '../composables/useMongocampQuery'
import { useMongocampAggregation } from '../composables/useMongocampAggregation'
import { useMongocampPersistedState } from '../composables/useMongocampPersistedState'
import { useMongocampBulkByFilter } from '../composables/useMongocampBulkByFilter'
import { useMongocampFieldTypes } from '../composables/useMongocampFieldTypes'
import { useMongocampDeclaration } from '../composables/useMongocampDeclaration'
import { useMongocampLimits } from '../composables/useMongocampLimits'
import { useMongocampReferenceOptions } from '../composables/useMongocampReferenceOptions'
import type { DeclaredRef, DraftState } from '../utils/declaration'
import type { ReferenceOption } from '../utils/references'
import { useFormKitContextById, useFormKitNodeById } from '@formkit/vue'
import { useMongocampSoftDelete } from '../composables/useMongocampSoftDelete'
import { declaredPartialBody, versionedReplaceBody, withoutServerOwnedChanges, withoutServerOwnedFields } from '../utils/declaredWrite'
import { deletedMarkOf, DRAFT_FIELDS, draftStateOf, isServerOwnedField, withoutDraftInternals } from '../utils/declaration'
import { wireValue } from '../utils/bsonTypes'
import type { BsonType } from '../utils/bsonTypes'
import MongocampDocumentView from './MongocampDocumentView.vue'
import MongocampQueryBar from './MongocampQueryBar.vue'
import MongocampExportAll from './MongocampExportAll.vue'
import MongocampCollectionCharts from './MongocampCollectionCharts.vue'
import MongocampVersionConflict from './MongocampVersionConflict.vue'
import MongocampDocumentHistory from './MongocampDocumentHistory.vue'
import MongocampFilePreview from './MongocampFilePreview.vue'
import MongocampCollectionView from './MongocampCollectionView.vue'
import { useMongocampDrafts } from '../composables/useMongocampDrafts'
import type { DraftAction } from '../composables/useMongocampDrafts'
import type { FileInformation } from '@sfxcode/nuxt-mongocamp-server'
import { isFilterTooLong } from '../utils/requestLimits'
import { idOf, isStringWrapper, isTextValue, leafWrapperText } from '../utils/relaxedValues'
import { caseInsensitiveFlag } from '../utils/caseInsensitive'
import { ignoringNotFound, isNotFound, readServerError, unreadableField, VERSION_CONFLICT_CODE } from '../utils/serverError'
import { applyChanges, rebaseChanges } from '../utils/versionConflict'
import type { RebaseResult } from '../utils/versionConflict'
import { cursorFor, emptyCursorMemory, rememberNext, stableSort } from '../utils/cursorPaging'
import { effectiveRowsPerPage, sizesUnderCap } from '../utils/pagingHeaders'
import { collapseRefs, collectionDataLink, fileInfoOf, readableRefs, referencesTo, refFilter, refLabel, refState } from '../utils/references'
import { sensitiveFieldsOf, withoutSensitiveFields } from '../utils/sensitiveFields'
import { useMongocampUi } from '../composables/useMongocampUi'

const props = withDefaults(defineProps<{
  collectionName: string
  // base path of the page rendering MongocampCollectionInfos (`<infoPath>/<name>`); the "index created" toast links there
  infoPath?: string
  // base path of the page rendering MongocampAggregationBuilder (`<aggregatePath>/<name>/aggregate?filter=…`); no link without it
  aggregatePath?: string
  // remember page size, sort and hidden columns per collection in localStorage
  persistState?: boolean
  // extra key part, for two tables over the same collection that should not share their state
  stateKey?: string
  // hide the component's own reload button, e.g. when the page calls the exposed `refresh()` from its own header
  hideRefresh?: boolean
  // keep the row actions column in view at the right edge while the table scrolls sideways
  stickyActions?: boolean
  // keep the first data column (usually `_id`) in view at the left edge while the table scrolls sideways
  stickyId?: boolean
  // the page sizes offered in the size select (positive whole numbers; anything else is dropped)
  pageSizes?: number[]
  // the size a collection opens with until its own size is remembered; one of `pageSizes`, else the second offered
  defaultPageSize?: number
  // a Lucene filter the table opens with (e.g. from the page URL `?filter=`), shown as a removable chip; never remembered
  initialFilter?: string
  // with `initialFilter`: match the case of its wildcard terms
  initialMatchCase?: boolean
}>(), {
  hideRefresh: false,
  pageSizes: () => [10, 20, 50, 100],
  defaultPageSize: 20,
  stickyActions: true,
  stickyId: false,
  aggregatePath: '',
  persistState: true,
  stateKey: '',
})

const emit = defineEmits<{
  // a write went through and the list was reloaded
  changed: []
}>()

const { t } = useI18n()
const ui = useMongocampUi()
const buttonLabels = useButtonLabels()
const paths = useMongocampPaths()
const { documentApi } = useMongocampClientApi()
const { pagination, total } = useMongocampCollectionPaging()
const { state: persisted } = useMongocampPersistedState(
  () => `collectionData:${props.collectionName}${props.stateKey ? `:${props.stateKey}` : ''}`,
  // pageSize 0 = nothing remembered yet, so the collection opens with `defaultPageSize`
  { pageSize: 0, sort: [] as SortEntry[], hidden: [] as string[] },
  { storage: props.persistState ? undefined : null },
)
const { isBucketCollection, fileIdForRow, downloadingFileIds, uploading, downloadFile, uploadFile, getFileInformation } = useMongocampFiles()
const { ensureMetaData } = useMongocampDocument()
const { and, like, or } = useMongocampQuery()
const { schemaFromSamples } = useMongocampSchema()
const { listDistinct } = useMongocampAggregation()
const { createIndexForField } = useMongocampIndex()
const { isManager } = useMongocampRoles()
// Without a write grant the table is read-only: no insert, import, edit, delete or selection. UI-level only (the server
// refuses a write without a grant anyway); it shows everything when the grants are unknown (utils/grantMatching.ts).
const { canRead, canWrite, canAdminister, load: loadPermissions } = useMongocampPermissions()
watch(() => props.collectionName, name => loadPermissions(name), { immediate: true })
// `mc_users`: the password hash and API key are never shown, and the collection is read-only here (users are managed on the
// users page; an edit would send the hidden fields back as removed) — utils/sensitiveFields.ts
const hidesSensitiveFields = computed(() => sensitiveFieldsOf(props.collectionName).length > 0)
// a "write as" choice never outlives the table it was made on (a forgotten one would credit later writes to someone else)
const { clear: clearActAs } = useMongocampActAs()
onBeforeUnmount(clearActAs)
const writable = computed(() => canWrite(props.collectionName) && !hidesSensitiveFields.value)
const toast = useToast()

const fileInputRef = ref<HTMLInputElement | null>(null)

function openFilePicker() {
  fileInputRef.value?.click()
}

async function handleFileSelected(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const success = await uploadFile(props.collectionName, file)
  if (success) {
    await fetchDocuments()
    emit('changed')
  }
}

const UButton = resolveComponent('UButton')
const UTooltip = resolveComponent('UTooltip')
const UDropdownMenu = resolveComponent('UDropdownMenu')
const UCheckbox = resolveComponent('UCheckbox')
const UBadge = resolveComponent('UBadge')

function withTooltip(text: string, node: ReturnType<typeof h>) {
  return h(UTooltip, { text }, { default: () => node })
}

type Row = Record<string, unknown>
type SortEntry = { id: string, desc: boolean }

const isEditModalOpen = ref(false)
const isDeleteModalOpen = ref(false)
const editMode = ref<'insert' | 'update'>('insert')
const editDocId = ref<string | undefined>(undefined)
const editJson = ref('{}')
const editError = ref('')
const docToDelete = ref<string | undefined>(undefined)
const deleteError = ref('')

// Unwrapped current page of rows, passed to FUAutoForm purely as schema-inference input —
// empty when the collection has no loaded rows to infer a schema from, which is the signal to
// fall back to the raw-JSON-textarea modal below (editSamples.length === 0).
const editSamples = ref<Record<string, unknown>[]>([])
const editFormData = ref<Record<string, unknown>>({})

// Unsaved changes of the insert/edit dialog. The form compares its live value with the one it started with (`dirty-behavior
// "compare"`, nuxt-ui-formkit 1.8.1 — a field changed back is not a change, **Reset** returns to the start); the JSON fallback
// compares its text. A dirty dialog asks before it closes (X, Esc, click outside, Cancel), before the route changes (the
// target is kept and followed after **Discard**) and before the tab is closed or reloaded.
// a fresh id per open: the closing dialog's form can still be mounted (transition) when the next one opens
let editFormSeq = 0
const editFormId = ref('mongocamp-edit-form')
const editFormContext = shallowRef<{ state: { dirty: boolean } } | undefined>()
const editJsonStart = ref('{}')
const discardConfirmOpen = ref(false)
let pendingLeave: string | undefined
const editDirty = computed(() => {
  if (!isEditModalOpen.value) return false
  return editSamples.value.length > 0 ? editFormContext.value?.state.dirty === true : editJson.value !== editJsonStart.value
})

watch(isEditModalOpen, (open) => {
  discardConfirmOpen.value = false
  pendingLeave = undefined
  editFormContext.value = undefined
  // the form node is created when the dialog's content mounts, a new one on every open
  if (!open) return
  const id = `mongocamp-edit-form-${++editFormSeq}`
  editFormId.value = id
  useFormKitContextById(id, (context) => {
    if (isEditModalOpen.value && editFormId.value === id) editFormContext.value = context
  })
})

function onEditOpenUpdate(open: boolean) {
  if (open) {
    isEditModalOpen.value = true
    return
  }
  if (editDirty.value) {
    discardConfirmOpen.value = true
    return
  }
  isEditModalOpen.value = false
}

function keepEditing() {
  discardConfirmOpen.value = false
  pendingLeave = undefined
}

async function discardEdit() {
  const target = pendingLeave
  isEditModalOpen.value = false
  if (target) await navigateTo(target)
}

// a router-level guard rather than `onBeforeRouteLeave`: that one only works below a `<router-view>`
const removeLeaveGuard = useRouter().beforeEach((to) => {
  if (!editDirty.value) return true
  pendingLeave = to.fullPath
  discardConfirmOpen.value = true
  return false
})
onBeforeUnmount(removeLeaveGuard)

function warnBeforeUnload(event: BeforeUnloadEvent) {
  if (!editDirty.value) return
  event.preventDefault()
  event.returnValue = ''
}
onMounted(() => window.addEventListener('beforeunload', warnBeforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', warnBeforeUnload))
const originalRow = ref<Row | undefined>(undefined)

// Server 2.3: the fields the server writes (system fields of the behaviours) or keeps for server code (protected fields).
// The form shows them read-only on an edit and leaves them out of an insert; the save never sends them as a change.
const serverOwnedFields = computed(() => [...(declaration.value?.systemFields ?? []), ...(declaration.value?.protectedFields ?? [])])
// A `readonly` override (nuxt-ui-formkit 1.6) disables the inferred input and never adds one for a path the form does not
// have; `false` leaves the field out of an insert.
const editOverrides = computed<Record<string, false | Record<string, unknown>> | undefined>(() => {
  const readonly = { readonly: true as const, help: t('nuxtUiMongocamp.collectionData.serverOwnedHelp') }
  const owned = serverOwnedFields.value.map(field => [field, editMode.value === 'insert' ? false : readonly] as const)
  const all = [...Object.entries(idOnlyOverrides.value), ...Object.entries(fileRefOverrides.value), ...Object.entries(pickerOverrides.value), ...owned]
  return all.length > 0 ? Object.fromEntries(all) : undefined
})

function omitId(row: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...row }
  delete rest._id
  return rest
}

function getDocId(row: Row): string | undefined {
  const id = row._id
  if (typeof id === 'string') return id
  if (typeof id === 'object' && id !== null && '$oid' in (id as Record<string, unknown>))
    return String((id as Record<string, unknown>).$oid)
  return undefined
}

async function openInsert() {
  await loadPickerPermissions()
  editMode.value = 'insert'
  editDocId.value = undefined
  editError.value = ''
  originalRow.value = undefined
  // the form's fields come from the page rows: expanded references (server 2.4) are ids again, not nested documents
  editSamples.value = documents.value.map(row => omitId(unwrapExtendedJson(collapseRefs(row, expandedFields.value)) as Record<string, unknown>))
  if (editSamples.value.length > 0) {
    editFormData.value = {}
  }
  else {
    editJson.value = '{}'
    editJsonStart.value = editJson.value
  }
  isEditModalOpen.value = true
  if (editSamples.value.length > 0) void preparePickers()
}

// One document read with its real types: `extendedJson=canonical` (server 1.8.1) writes every value as the extended-JSON
// wrapper of its type — `{ $oid }`, `{ $date }`, `{ $numberInt | $numberLong | $numberDouble | $numberDecimal }`, and
// `{ $string }` for text that looks like a date. (`relaxed` is lighter but writes int, long and double all as a bare number, so the types cannot be told apart.)
// The table's own page stays a plain read: every number as a wrapper would triple its size.
// Server 2.11 drafts: an edit (and the view while **Drafts** is on) reads the working copy (`drafts=true`), without its
// bookkeeping — the save goes to the working copy anyway, so it must start from it.
async function loadTypedRow(row: Row, workingCopy = false): Promise<Row | undefined> {
  const id = getDocId(row)
  if (!id) return undefined
  const drafts = workingCopy && hasDrafts.value
  const res = await documentApi.getDocumentRaw({ collectionName: props.collectionName, documentId: id, extendedJson: 'canonical', ...(drafts ? { drafts: true } : {}) })
  const typed = withoutSensitiveFields(await readJsonKeepingLongs<Row>(res), props.collectionName)
  return drafts ? withoutDraftInternals(typed) : typed
}

// An edit always starts from the typed document: the save then writes every value back as the type it had (an int stays an
// int, text that looks like a date stays text — the server would turn it into a date), and a row loaded with a projection is
// complete (the full-replace fallback would otherwise write the partial row back as the whole document).
async function openEdit(row: Row) {
  const projected = activeProjection.value.length > 0
  let source: Row
  try {
    const [typed] = await Promise.all([loadTypedRow(row, true), loadPickerPermissions()])
    if (!typed) throw new Error('no id')
    source = typed
  }
  catch {
    toast.add({ title: t('nuxtUiMongocamp.collectionData.editLoadFailed'), color: 'error' })
    return
  }
  editMode.value = 'update'
  editDocId.value = getDocId(source)
  editError.value = ''
  originalRow.value = source
  // FUAutoForm (nuxt-ui-formkit 1.6) also infers from the edited value itself, so a field that is `null` in every page row
  // (an unreadable reference) keeps its input, and a `null` group of it opens empty and is saved as `null` again
  const own = omitId(unwrapExtendedJson(source) as Record<string, unknown>)
  editSamples.value = projected
    ? [own]
    : documents.value.map(r => omitId(unwrapExtendedJson(collapseRefs(r, expandedFields.value)) as Record<string, unknown>))
  if (editSamples.value.length > 0) {
    editFormData.value = own
  }
  else {
    editJson.value = JSON.stringify(source, null, 2)
    editJsonStart.value = editJson.value
  }
  isEditModalOpen.value = true
  if (editSamples.value.length > 0) void preparePickers()
}

function confirmDelete(row: Row) {
  docToDelete.value = getDocId(row)
  deleteError.value = ''
  isDeleteModalOpen.value = true
}

async function handleSave() {
  editError.value = ''
  let payload: Record<string, unknown> & { metaData?: Partial<{ createdBy: string, updatedBy: string, created: string | Date, updated: string | Date }> }
  if (editSamples.value.length > 0) {
    // the v-model carries only the document (no FormKit `slots`, `null` groups as `null` — nuxt-ui-formkit 1.6); the
    // collection's field types type what has no typed original — an insert, or a field the edited document did not have
    payload = wrapExtendedJson(editFormData.value, editMode.value === 'update' ? originalRow.value : undefined, { ...fieldTypes.hints(), ...refHints.value })
  }
  else {
    try {
      payload = JSON.parse(editJson.value)
    }
    catch {
      editError.value = t('nuxtUiMongocamp.collectionData.invalidJson')
      return
    }
  }
  // Edit: only what the user actually changed is sent (a partial update), so a concurrent change to another field
  // is not overwritten. Nothing changed ⇒ no request. A change a partial update cannot express falls back to the
  // full replace below.
  const original = editMode.value === 'update' ? originalRow.value : undefined
  // a versioned collection needs the version of the document with the write (usually loaded long before)
  await declarationState.load()
  if (original && editDocId.value) {
    const unchanged = diffDocument(original, payload)
    if (unchanged && !hasChanges(withoutServerOwnedChanges(unchanged, declaration.value))) {
      isEditModalOpen.value = false
      return
    }
  }
  // a declared collection with timestamps (server 2.3) gets its times from the server — no second set in `metaData`
  if (!declaration.value?.timestamps) ensureMetaData(payload)
  try {
    if (editMode.value === 'insert') {
      const document = withoutServerOwnedFields(payload, declaration.value)
      await documentApi.insert({ collectionName: props.collectionName, requestBody: document as { [key: string]: string } })
      // the new document may have fields the collection did not have
      void fieldTypes.load(true)
      // server 2.11: a new document of a drafts collection is a draft — hidden from the list until it is published
      if (hasDrafts.value && !listsDrafts.value) {
        toast.add({ title: t('nuxtUiMongocamp.collectionData.savedAsDraft'), description: t('nuxtUiMongocamp.collectionData.savedAsDraftHint'), color: 'info' })
      }
    }
    else {
      if (!editDocId.value) return
      const changes = original ? diffDocument(original, payload) : null
      if (changes && hasChanges(withoutServerOwnedChanges(changes, declaration.value))) {
        // versioned (server 2.3): the version the edit was based on goes along, so an outdated edit is refused (409)
        const result = await documentApi.updateDocumentPartial({
          collectionName: props.collectionName,
          documentId: editDocId.value,
          requestBody: declaredPartialBody(changes, declaration.value, original),
          // server 2.8: the stored document of a 409 comes canonical, like `original` (exact longs, typed version)
          extendedJson: 'canonical',
        })
        // server 2.0 answers 404 for a document that is gone (caught below); a 0 match means the same
        if (result.matchedCount === 0) throw new Error(t('nuxtUiMongocamp.collectionData.documentGone'))
        isEditModalOpen.value = false
        await fetchDocuments()
        emit('changed')
        return
      }
      const body: Record<string, unknown> = versionedReplaceBody(payload, declaration.value, original)
      delete body._id
      await documentApi.update({ collectionName: props.collectionName, documentId: editDocId.value, requestBody: body, extendedJson: 'canonical' })
    }
    isEditModalOpen.value = false
    await fetchDocuments()
    emit('changed')
  }
  catch (e) {
    // server 2.3: someone else changed the document since it was read — let the user merge instead of losing the edit
    if (original && editDocId.value && await openVersionConflict(e, editDocId.value, original, payload)) return
    // server 2.3: an invalid document (declared schema, before-hook, validator) is a 400 that names the fields
    editError.value = isNotFound(e)
      ? t('nuxtUiMongocamp.collectionData.documentGone')
      : (await describeServerError(e, 'nuxtUiMongocamp.collectionData.errorSave')).message
  }
}

// A version conflict (server 2.3, 409 / code 4092) of an edit: the stored document (`current`), my edit, and how my
// changes apply on top of it (utils/versionConflict.ts). The edit dialog stays open below, so "keep editing" loses nothing.
interface VersionConflictState {
  documentId: string
  original: Record<string, unknown>
  mine: Record<string, unknown>
  current: Record<string, unknown>
  rebase: RebaseResult
}
const versionConflict = ref<VersionConflictState | null>(null)
const isConflictOpen = ref(false)
const conflictSaving = ref(false)
const conflictError = ref('')
const conflictMerged = computed(() => (versionConflict.value ? applyChanges(versionConflict.value.current, versionConflict.value.rebase.changes) : {}))

/** Opens the merge dialog for a version conflict; `false` when `error` is not one (the caller shows it as usual). */
async function openVersionConflict(error: unknown, documentId: string, original: Record<string, unknown>, mine: Record<string, unknown>): Promise<boolean> {
  const server = await readServerError(error)
  if (server.code !== VERSION_CONFLICT_CODE || !server.current) return false
  const rebase = rebaseChanges(original, mine, server.current, declaration.value)
  if (!rebase) {
    editError.value = t('nuxtUiMongocamp.versionConflict.cannotMerge')
    return true
  }
  versionConflict.value = { documentId, original, mine, current: server.current, rebase }
  conflictError.value = ''
  isConflictOpen.value = true
  return true
}

// my changes again, with the version of the stored document: they win where both sides changed something
async function applyVersionConflict() {
  const conflict = versionConflict.value
  if (!conflict || conflictSaving.value) return
  conflictSaving.value = true
  conflictError.value = ''
  try {
    const result = await documentApi.updateDocumentPartial({
      collectionName: props.collectionName,
      documentId: conflict.documentId,
      requestBody: declaredPartialBody(conflict.rebase.changes, declaration.value, conflict.current),
      extendedJson: 'canonical',
    })
    if (result.matchedCount === 0) throw new Error(t('nuxtUiMongocamp.collectionData.documentGone'))
    isConflictOpen.value = false
    isEditModalOpen.value = false
    versionConflict.value = null
    await fetchDocuments()
    emit('changed')
  }
  catch (e) {
    // changed once more in the meantime: show the newer stored document
    const server = await readServerError(e)
    const rebase = server.code === VERSION_CONFLICT_CODE && server.current
      ? rebaseChanges(conflict.original, conflict.mine, server.current, declaration.value)
      : null
    if (rebase && server.current) {
      versionConflict.value = { ...conflict, current: server.current, rebase }
    }
    else {
      conflictError.value = isNotFound(e)
        ? t('nuxtUiMongocamp.collectionData.documentGone')
        : (await describeServerError(e, 'nuxtUiMongocamp.collectionData.errorSave')).message
    }
  }
  finally {
    conflictSaving.value = false
  }
}

// my changes are dropped: both dialogs close and the table shows what is stored
async function discardVersionConflict() {
  isConflictOpen.value = false
  isEditModalOpen.value = false
  versionConflict.value = null
  await fetchDocuments()
}

async function handleDelete() {
  deleteError.value = ''
  if (!docToDelete.value) return
  try {
    // a document someone else already deleted (server 2.0: 404) is what was asked for
    const documentId = docToDelete.value
    await ignoringNotFound(() => documentApi._delete({ collectionName: props.collectionName, documentId }))
    isDeleteModalOpen.value = false
    await fetchDocuments()
    emit('changed')
  }
  catch (e) {
    // a before-delete hook of the server (2.3) can refuse with its own reason
    deleteError.value = (await describeServerError(e, 'nuxtUiMongocamp.collectionData.errorDelete')).message
  }
}

function makeActionsColumn(): TableColumn<Row> {
  return {
    id: 'actions',
    header: actionsHeader(t('nuxtUiMongocamp.common.actions')),
    cell: ({ row }: { row: { original: Row } }) => {
      const buttons: ReturnType<typeof h>[] = []
      if (isBucketCollection(props.collectionName)) {
        const fileId = fileIdForRow(props.collectionName, row.original)
        if (fileId) {
          buttons.push(withTooltip(t('nuxtUiMongocamp.collectionData.downloadFileTooltip'), h(UButton, {
            'icon': 'i-lucide-download',
            ...ui.value.iconButton,
            'aria-label': t('nuxtUiMongocamp.collectionData.downloadFileTooltip'),
            'loading': downloadingFileIds.value.has(fileId),
            'onClick': () => downloadFile(props.collectionName, fileId),
          })))
        }
      }
      buttons.push(withTooltip(t('nuxtUiMongocamp.collectionData.viewDocumentTooltip'), h(UButton, {
        'icon': 'i-lucide-eye',
        ...ui.value.iconButton,
        'aria-label': t('nuxtUiMongocamp.collectionData.viewDocumentTooltip'),
        'onClick': () => openView(row.original),
      })))
      if (audited.value) {
        buttons.push(withTooltip(t('nuxtUiMongocamp.collectionData.historyTooltip'), h(UButton, {
          'icon': 'i-lucide-history',
          ...ui.value.iconButton,
          'aria-label': t('nuxtUiMongocamp.collectionData.historyTooltip'),
          'onClick': () => openHistory(row.original),
        })))
      }
      if (isDeletedRow(row.original)) {
        // a soft-deleted document: nothing to edit or delete; it is marked so it is not mistaken for a live one
        buttons.unshift(h(UBadge, { 'label': t('nuxtUiMongocamp.collectionData.deletedBadge'), 'color': 'warning', ...ui.value.badge, 'size': 'sm', 'data-test': 'deleted-badge' }))
        // restoring needs the write grant (the server checks it too)
        if (writable.value) {
          const id = getDocId(row.original)
          buttons.push(withTooltip(t('nuxtUiMongocamp.collectionData.restoreDocumentTooltip'), h(UButton, {
            'icon': 'i-lucide-archive-restore',
            ...ui.value.iconButton,
            'aria-label': t('nuxtUiMongocamp.collectionData.restoreDocumentTooltip'),
            'loading': id !== undefined && restoringIds.value.has(id),
            'onClick': () => restoreRow(row.original),
          })))
        }
        return h('div', { 'class': 'flex gap-1 justify-end items-center', 'data-mongocamp-part': 'row-actions' }, buttons)
      }
      if (!writable.value) return h('div', { 'class': 'flex gap-1 justify-end', 'data-mongocamp-part': 'row-actions' }, buttons)
      if (hasDrafts.value) buttons.push(draftActionsMenu(row.original))
      buttons.push(
        withTooltip(t('nuxtUiMongocamp.collectionData.editDocumentTooltip'), h(UButton, {
          'icon': 'i-lucide-pencil',
          ...ui.value.iconButton,
          'aria-label': t('nuxtUiMongocamp.collectionData.editDocumentTooltip'),
          'onClick': () => openEdit(row.original),
        })),
        withTooltip(t('nuxtUiMongocamp.collectionData.deleteDocumentTooltip'), h(UButton, {
          'icon': 'i-lucide-trash-2',
          ...ui.value.iconButton,
          'color': 'error',
          'aria-label': t('nuxtUiMongocamp.collectionData.deleteDocumentTooltip'),
          'onClick': () => confirmDelete(row.original),
        })),
      )
      return h('div', { 'class': 'flex gap-1 justify-end', 'data-mongocamp-part': 'row-actions' }, buttons)
    },
  }
}

function sortHeader(column: Column<Row>, label: string) {
  const isSorted = column.getIsSorted()
  return h(UButton, {
    ...ui.value.sortHeader,
    label,
    icon: isSorted === 'asc'
      ? 'i-lucide-arrow-up-narrow-wide'
      : isSorted === 'desc'
        ? 'i-lucide-arrow-down-wide-narrow'
        : 'i-lucide-arrow-up-down',
    class: '-mx-2.5',
    onClick: () => column.toggleSorting(isSorted === 'asc'),
  })
}

// "Index this field": one plain single-field index from the column header. Managers only, never on GridFS
// buckets (their own indexes are the bucket's business), and not for `_id` (always indexed) or the
// `metaData` object.
const indexing = ref<Set<string>>(new Set())

function canIndexField(key: string): boolean {
  return isManager.value && !isBucketCollection(props.collectionName) && key !== '_id' && key !== 'metaData'
}

// The server's refusal (a duplicate or conflicting index) is the useful part; its text can carry the
// database host:port, which readServerError strips.
async function indexFailureMessage(error: unknown): Promise<string> {
  return (await describeServerError(error)).message
}

async function indexField(key: string, ascending: boolean) {
  if (indexing.value.has(key)) return
  indexing.value = new Set(indexing.value).add(key)
  try {
    const created = await createIndexForField(props.collectionName, key, ascending)
    toast.add({
      title: t('nuxtUiMongocamp.collectionData.indexCreatedTitle'),
      description: t('nuxtUiMongocamp.collectionData.indexCreatedDescription', { name: created.name, collection: props.collectionName }),
      color: 'success',
      actions: [{ label: t('nuxtUiMongocamp.collectionData.viewIndexes'), to: `${props.infoPath ?? paths.collections}/${props.collectionName}` }],
    })
  }
  catch (e: unknown) {
    toast.add({ title: t('nuxtUiMongocamp.collectionData.indexFailedTitle', { field: key }), description: await indexFailureMessage(e), color: 'error' })
  }
  finally {
    const next = new Set(indexing.value)
    next.delete(key)
    indexing.value = next
  }
}

function columnHeader(column: Column<Row>, key: string) {
  const sort = sortHeader(column, key)
  if (!canIndexField(key)) return sort
  const label = t('nuxtUiMongocamp.collectionData.indexFieldTooltip', { field: key })
  return h('div', { class: 'flex items-center gap-1' }, [
    sort,
    h(UDropdownMenu, {
      items: [[
        { label: t('nuxtUiMongocamp.collectionData.indexAscending'), icon: 'i-lucide-arrow-up-narrow-wide', onSelect: () => indexField(key, true) },
        { label: t('nuxtUiMongocamp.collectionData.indexDescending'), icon: 'i-lucide-arrow-down-wide-narrow', onSelect: () => indexField(key, false) },
      ]],
    }, {
      default: () => h(UButton, {
        'icon': 'i-lucide-list-tree',
        ...ui.value.compactButton,
        'aria-label': label,
        'loading': indexing.value.has(key),
      }),
    }),
  ])
}

const columns = ref<TableColumn<Row>[]>([])
// columns are pinned here, not where they are built, so the props stay reactive
const STICKY_ID = 'sticky left-0 z-10 bg-default'
const tableColumns = computed<TableColumn<Row>[]>(() => {
  if (!props.stickyActions && !props.stickyId) return columns.value
  // the first data column: the select and actions columns have an `id`, data columns an `accessorKey`
  const firstData = columns.value.find(column => 'accessorKey' in column)
  return columns.value.map((column) => {
    if (props.stickyActions && column.id === 'actions') return { ...column, meta: { class: { th: STICKY_ACTIONS, td: STICKY_ACTIONS } } }
    if (props.stickyId && column === firstData) return { ...column, meta: { class: { th: STICKY_ID, td: STICKY_ID } } }
    return column
  })
})
const documents = ref<Row[]>([])
const loading = ref(false)
const filterText = ref('')
const filterableColumns = ref<string[]>([])

// the applied query: what MongocampQueryBar edits (filter group + the Lucene string it builds, sort, fields to load)
const query = ref<QueryState>(emptyQueryState())
const queryBar = ref<InstanceType<typeof MongocampQueryBar> | null>(null)
// The filter builder's fields come from the server's field analysis for the whole collection (`fields/detail`, nested paths
// included: the server's Lucene takes `address.city`), not from the rows on screen — a field that the current page lacks is
// still offered. Until it has loaded, or when it failed, the fields of the loaded rows are used as before.
const fieldTypes = useMongocampFieldTypes(() => props.collectionName)
// Server 2.3: the declaration of the collection (behaviours, system fields) — `null` when it is not declared or unknown,
// which keeps the table exactly as it is for an undeclared collection.
const declarationState = useMongocampDeclaration(() => props.collectionName)
const declaration = declarationState.declaration
// Server 2.3 soft delete: a delete only marks the document, and lists hide it. An administrator of the collection may
// list the deleted ones too (`withDeleted`; others get a 403) — they show a badge and can only be viewed (or restored).
const softDeletes = computed(() => Boolean(declaration.value?.softDelete))
const canShowDeleted = computed(() => softDeletes.value && canAdminister(props.collectionName))
const showDeleted = ref(false)
const listsDeleted = computed(() => showDeleted.value && canShowDeleted.value)
const isDeletedRow = (row: Row) => softDeletes.value && deletedMarkOf(row, declaration.value) !== undefined
// Server 2.11 drafts: readers see the published state only (never-published documents are hidden); an editor (write grant)
// may switch **Drafts** on to list the working copies (`drafts=true`, else 403). New documents start as drafts.
const hasDrafts = computed(() => Boolean(declaration.value?.drafts))
const canShowDrafts = computed(() => hasDrafts.value && writable.value)
const showDrafts = ref(false)
const listsDrafts = computed(() => showDrafts.value && canShowDrafts.value)
// the state of each row on screen, taken before `_draft` is dropped (rows are replaced by every read)
const draftStates = new WeakMap<Row, DraftState>()
// Server 2.4: the declared references; the query bar turns `expand` on per field, the page read sends it (display only —
// edits, bulk actions, counts and charts read the documents without it)
const refFields = computed(() => (declaration.value?.refs ?? []).map(ref => ref.field))
// what the References menu and "Show references" offer: only targets the user may read (others come back `null`)
const readableRefFields = computed(() => readableRefs(declaration.value?.refs, canRead, declaration.value?.database).map(ref => ref.field))
// Server 2.11: references to files of a bucket (same database). Their readability is unknown here (bucket grants are not in
// /auth/permissions): they are offered, and the server answers an unreadable one with `null`.
const fileRefs = computed(() => (declaration.value?.fileRefs ?? []).filter(ref => !ref.database || ref.database === declaration.value?.database))
const fileRefFields = computed(() => fileRefs.value.map(ref => ref.field))
// what `expand` may name: document references and file references
const expandableFields = computed(() => [...refFields.value, ...fileRefFields.value])
const offeredExpandFields = computed(() => [...readableRefFields.value, ...fileRefFields.value])
// Server 2.10: full-text search (`q`) for a collection declared with `search`. The server ignores `q` in exports, aggregations
// and filter-based bulk writes (plan 38 phase 1), so those are off while a search is active.
const searchable = computed(() => Boolean(declaration.value?.search))
const searching = computed(() => activeSearch(query.value, searchable.value) !== undefined)
// Server 2.10: declared views of the collection — run in a dialog (MongocampCollectionView)
const hasViews = computed(() => (declaration.value?.views.length ?? 0) > 0)
const viewsOpen = ref(false)

// ---- reference picker (plan 32, server 2.6): a declared ref field is a searchable select of the target's documents ----
// The form value stays the id (hex); the save writes it back as `{ $oid }` (typed original, or the hints below). Options
// are set on the FormKit node (`useFormKitNodeById`): a schema inside FUDataEdit cannot read outside state, and changing
// the overrides would rebuild the form and drop the focus.
const referenceOptions = useMongocampReferenceOptions()
const pickerRefs = computed<DeclaredRef[]>(() => (declaration.value?.refs ?? []).filter(ref => referenceOptions.canPick(ref)))
const pickerId = (field: string) => `mongocamp-ref-${props.collectionName}-${field}`.replace(/[^\w-]/g, '_')
// every option seen per field, so the chosen documents keep their names when a new search comes back
const pickerKnown = new Map<string, Map<string, ReferenceOption>>()
const pickerTimers = new Map<string, ReturnType<typeof setTimeout>>()
const pickerSearches = new Map<string, AbortController>()

// FUAutoForm's rule for `required`: filled (not null/undefined, '' or []) in every sample of the form
function isFilledInEverySample(field: string): boolean {
  return editSamples.value.length > 0 && editSamples.value.every((sample) => {
    const value = getPath(sample, field)
    return value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0)
  })
}

// a reference the user may not search (no read grant on the target, another database): the id as text, checked to be one
const idOnlyOverrides = computed<Record<string, Record<string, unknown>>>(() => Object.fromEntries((declaration.value?.refs ?? [])
  .filter(ref => !ref.many && !pickerRefs.value.includes(ref))
  .map(ref => [ref.field, {
    // FUAutoForm spreads an override over the inferred node, so its `required` (the field is filled in every sample) is
    // decided here again, the same way
    'validation': `${isFilledInEverySample(ref.field) ? 'required|' : ''}matches:/^[0-9a-fA-F]{24}$/`,
    'validation-messages': { matches: t('nuxtUiMongocamp.collectionData.pickerIdInvalid') },
    'help': t('nuxtUiMongocamp.collectionData.pickerNoGrant', { collection: ref.collection }),
  }])))

const pickerOverrides = computed<Record<string, Record<string, unknown>>>(() => Object.fromEntries(pickerRefs.value.map(ref => [ref.field, {
  '$formkit': 'nuxtUISelectMenu',
  'id': pickerId(ref.field),
  'options': [],
  'valueKey': 'value',
  'labelKey': 'label',
  'descriptionKey': 'description',
  'ignoreFilter': true,
  'multiple': ref.many,
  'placeholder': t('nuxtUiMongocamp.collectionData.pickerPlaceholder', { collection: ref.collection }),
  'searchInput': { placeholder: t('nuxtUiMongocamp.collectionData.pickerSearch') },
  'class': 'w-full',
  'onUpdate:searchTerm': (term: string) => onPickerSearch(ref, term),
}])))

// server 2.11: a file reference is the id of a file (24 hex); the server refuses a missing file only with `validateRefs`
const fileRefOverrides = computed<Record<string, Record<string, unknown>>>(() => Object.fromEntries(fileRefs.value
  .filter(ref => !ref.many)
  .map(ref => [ref.field, {
    'validation': `${isFilledInEverySample(ref.field) ? 'required|' : ''}matches:/^[0-9a-fA-F]{24}$/`,
    'validation-messages': { matches: t('nuxtUiMongocamp.collectionData.pickerIdInvalid') },
    'help': t('nuxtUiMongocamp.collectionData.fileRefHelp', { bucket: ref.bucket }),
  }])))

// an id with no other type yet (an insert, a new array element) is written as an ObjectId — also a file reference's
const refHints = computed(() => Object.fromEntries([...(declaration.value?.refs ?? []), ...fileRefs.value].map(ref => [ref.many ? `${ref.field}[]` : ref.field, 'objectId' as const])))

function pickedIds(field: string): string[] {
  const value = editFormData.value[field]
  return (Array.isArray(value) ? value : [value]).filter((id): id is string => typeof id === 'string' && id !== '')
}

function showPickerOptions(ref: DeclaredRef, found: ReferenceOption[], loading = false) {
  const known = pickerKnown.get(ref.field) ?? new Map<string, ReferenceOption>()
  for (const option of found) known.set(option.value, option)
  pickerKnown.set(ref.field, known)
  const chosen = pickedIds(ref.field).map(id => known.get(id) ?? { value: id, label: id })
  const options = [...new Map([...chosen, ...found].map(option => [option.value, option])).values()]
  useFormKitNodeById(pickerId(ref.field), (node) => {
    node.props.options = options
    node.props.loading = loading
  })
}

async function runPickerSearch(ref: DeclaredRef, term: string) {
  pickerSearches.get(ref.field)?.abort()
  const controller = new AbortController()
  pickerSearches.set(ref.field, controller)
  showPickerOptions(ref, [], true)
  try {
    const found = await referenceOptions.search(ref, term, { signal: controller.signal })
    if (!controller.signal.aborted) showPickerOptions(ref, found)
  }
  catch {
    // a failed or aborted search keeps the chosen documents; typing again searches again
    if (!controller.signal.aborted) showPickerOptions(ref, [])
  }
}

function onPickerSearch(ref: DeclaredRef, term: string) {
  // FUSelectMenu (nuxt-ui-formkit >= 1.8) keeps the typed term itself
  clearTimeout(pickerTimers.get(ref.field))
  pickerTimers.set(ref.field, setTimeout(() => void runPickerSearch(ref, term), 300))
}

// before the form is built: whether the user may read each target — a change afterwards would rebuild the form
async function loadPickerPermissions() {
  await Promise.all((declaration.value?.refs ?? []).map(ref => referenceOptions.loadPermission(ref)))
}
// the References menu needs the same answers as soon as the declaration is known
watch(() => declaration.value?.refs, (refs) => {
  if (refs?.length) void loadPickerPermissions()
}, { immediate: true })

// on opening the form: the names of the ids the document holds, and a first page of choices
async function preparePickers() {
  pickerKnown.clear()
  for (const ref of pickerRefs.value) {
    const ids = pickedIds(ref.field)
    const labels = await referenceOptions.label(ref, ids)
    const known = new Map<string, ReferenceOption>()
    for (const id of ids) {
      const option = labels.get(id.toLowerCase())
      known.set(id, option ? { ...option, value: id } : { value: id, label: id, ...(option === null ? { description: t('nuxtUiMongocamp.collectionData.refUnreadable') } : {}) })
    }
    pickerKnown.set(ref.field, known)
    void runPickerSearch(ref, '')
  }
}
// the references expanded in the rows on screen (what the last page read sent)
const expandedFields = ref<string[]>([])
const REF_CELL_ITEMS = 3

// the referenced document the view drawer shows (plan 32: its lookup actions), `null` for a row of this table
const viewReference = ref<{ field: string, id: string, collection: string } | null>(null)

function openReferenced(field: string, document: Record<string, unknown>) {
  const target = declaration.value?.refs.find(ref => ref.field === field)?.collection ?? field
  viewTitle.value = t('nuxtUiMongocamp.collectionData.referencedTitle', { collection: target })
  viewDoc.value = document as Row
  const id = idOf(document._id)
  viewReference.value = id && isObjectIdHex(id) ? { field, id, collection: target } : null
  viewOpen.value = true
}

// "only rows with this customer": the declared ref filter (server 2.6) AND what the table shows now
function filterByReference(field: string, id: string) {
  const narrowed = and(query.value.lucene, refFilter(field, [id]))
  query.value = { ...query.value, filterGroup: emptyGroup(), lucene: narrowed }
  pagination.value.pageIndex = 1
  viewOpen.value = false
  void fetchDocuments()
}

// plan 32 "referenced by" (server 2.6): the declared references of other collections that point to this one — the drawer of a
// row links to their data pages filtered to this row (`<collection>:<field> = this id`); not for a collection the user cannot read
const viewRowId = ref<string | undefined>(undefined)
const referencingLinks = computed(() => {
  const id = viewRowId.value
  if (!id || !isObjectIdHex(id) || viewReference.value) return []
  const database = declaration.value?.database
  return referencesTo(declaration.value)
    .filter(ref => (!ref.database || ref.database === database) && canRead(ref.collection))
    .flatMap((ref) => {
      const to = collectionDataLink(props.infoPath ?? paths.collections, ref.collection, refFilter(ref.field, [id]))
      return to ? [{ key: `${ref.collection}:${ref.field}`, label: `${ref.collection} · ${ref.field}`, to }] : []
    })
})

// the referenced document on its own collection's data page (its `_id`)
const referencedLink = computed(() => viewReference.value
  ? collectionDataLink(props.infoPath ?? paths.collections, viewReference.value.collection, `_id:${viewReference.value.id}`)
  : undefined)

// An expanded reference shows the referenced document's name, opening it in the view drawer (no request: it is in the
// row); an array shows the first few; `null` is a reference that is missing or not readable for this user.
function referenceCell(field: string, value: unknown): ReturnType<typeof h> | undefined {
  const button = (document: Record<string, unknown>) => {
    const id = idOf(document._id)
    const open = h(UButton, {
      'label': refLabel(document),
      ...ui.value.compactButton,
      'class': 'max-w-48 truncate',
      'data-test': 'ref-cell',
      'onClick': () => openReferenced(field, document),
    })
    if (!id || !isObjectIdHex(id)) return open
    // narrow the table to the rows with this reference
    const only = h(UButton, {
      ...ui.value.iconButton,
      'size': 'xs',
      'icon': 'i-lucide-list-filter',
      'aria-label': t('nuxtUiMongocamp.collectionData.onlyThisReference', { name: refLabel(document) }),
      'title': t('nuxtUiMongocamp.collectionData.onlyThisReference', { name: refLabel(document) }),
      'data-test': 'ref-only',
      'onClick': () => filterByReference(field, id),
    })
    return h('span', { class: 'inline-flex items-center' }, [open, only])
  }
  if (refState(value) === 'unreadable') {
    return h('span', { 'class': 'text-xs text-muted', 'title': t('nuxtUiMongocamp.collectionData.refUnreadableHint'), 'data-test': 'ref-unreadable' }, t('nuxtUiMongocamp.collectionData.refUnreadable'))
  }
  if (refState(value) === 'expanded') return button(value as Record<string, unknown>)
  if (Array.isArray(value) && value.some(item => refState(item) === 'expanded')) {
    const documents = value.filter(item => refState(item) === 'expanded') as Record<string, unknown>[]
    const shown = documents.slice(0, REF_CELL_ITEMS).map(button)
    const more = documents.length - REF_CELL_ITEMS
    return h('div', { class: 'flex flex-wrap items-center gap-1' }, more > 0 ? [...shown, h('span', { class: 'text-xs text-muted' }, `+${more}`)] : shown)
  }
  return undefined
}
// ---- file references (server 2.11): a cell per file — its name when expanded, else its id — opening the file preview ----
const filePreviewOpen = ref(false)
const filePreviewBucket = ref('')
const filePreviewFile = ref<FileInformation | undefined>(undefined)

async function openFileReference(field: string, value: unknown) {
  const bucket = fileRefs.value.find(ref => ref.field === field)?.bucket
  if (!bucket) return
  let file: FileInformation | undefined = fileInfoOf(value) as FileInformation | undefined
  if (!file) {
    const id = idOf(value)
    if (!id || !isObjectIdHex(id)) return
    try {
      file = await getFileInformation(bucket, id)
    }
    catch (e) {
      toast.add({ title: t('nuxtUiMongocamp.collectionData.fileRefOpenFailed'), description: (await describeServerError(e)).message, color: 'error' })
      return
    }
  }
  filePreviewBucket.value = bucket
  filePreviewFile.value = file
  filePreviewOpen.value = true
}

function fileReferenceCell(field: string, value: unknown): ReturnType<typeof h> | undefined {
  const button = (item: unknown) => {
    const info = fileInfoOf(item)
    const id = info?.id ?? idOf(item)
    if (!id) return undefined
    return h(UButton, {
      'label': info?.filename ?? id,
      'icon': 'i-lucide-file',
      ...ui.value.compactButton,
      'class': info ? 'max-w-48 truncate' : 'max-w-48 truncate font-mono text-xs',
      'title': t('nuxtUiMongocamp.collectionData.fileRefOpen', { name: info?.filename ?? id }),
      'data-test': 'file-ref-cell',
      'onClick': () => openFileReference(field, item),
    })
  }
  if (value === null) {
    return h('span', { 'class': 'text-xs text-muted', 'title': t('nuxtUiMongocamp.collectionData.refUnreadableHint'), 'data-test': 'ref-unreadable' }, t('nuxtUiMongocamp.collectionData.refUnreadable'))
  }
  if (Array.isArray(value)) {
    const buttons = value.slice(0, REF_CELL_ITEMS).map(button).filter((b): b is ReturnType<typeof h> => b !== undefined)
    if (buttons.length === 0) return undefined
    const more = value.length - REF_CELL_ITEMS
    return h('div', { class: 'flex flex-wrap items-center gap-1' }, more > 0 ? [...buttons, h('span', { class: 'text-xs text-muted' }, `+${more}`)] : buttons)
  }
  return button(value)
}

const { restoreDocument } = useMongocampSoftDelete()
// Server 2.3 audit: who changed a document, when and what — a drawer per row (also read-only and deleted rows)
const audited = computed(() => Boolean(declaration.value?.audit))
const historyOpen = ref(false)
const historyDocId = ref('')

function openHistory(row: Row) {
  const id = getDocId(row)
  if (!id) return
  historyDocId.value = id
  historyOpen.value = true
}
const restoringIds = ref<Set<string>>(new Set())

async function restoreRow(row: Row) {
  const id = getDocId(row)
  if (!id || restoringIds.value.has(id)) return
  restoringIds.value = new Set(restoringIds.value).add(id)
  try {
    const outcome = await restoreDocument(props.collectionName, id)
    toast.add(outcome === 'restored'
      ? { title: t('nuxtUiMongocamp.collectionData.restoredTitle'), color: 'success' }
      : { title: t('nuxtUiMongocamp.collectionData.notDeletedTitle'), color: 'info' })
    await fetchDocuments()
    if (outcome === 'restored') emit('changed')
  }
  catch (e) {
    toast.add({ title: t('nuxtUiMongocamp.collectionData.restoreFailedTitle'), description: (await describeServerError(e)).message, color: 'error' })
  }
  finally {
    const next = new Set(restoringIds.value)
    next.delete(id)
    restoringIds.value = next
  }
}
// server 2.11: a version restored from the history drawer changed the document (or brought a deleted one back)
async function onVersionRestored() {
  await fetchDocuments()
  emit('changed')
}

// ---- drafts workflow (server 2.11): publish / unpublish / discard the working copy of a row ----
const drafts = useMongocampDrafts()
const draftBusyIds = ref<Set<string>>(new Set())
// unpublish and discard need a confirmation (readers lose the document / the pending changes are gone)
const draftConfirm = ref<{ action: DraftAction, row: Row } | null>(null)
const draftConfirmOpen = computed({
  get: () => draftConfirm.value !== null,
  set: (open: boolean) => {
    if (!open) draftConfirm.value = null
  },
})

function draftStateOfRow(row: Row): DraftState | undefined {
  return draftStates.get(toRaw(row)) ?? draftStateOf(row, declaration.value)
}

function askDraftAction(action: DraftAction, row: Row) {
  if (action === 'publish') void performDraftAction(action, row)
  else draftConfirm.value = { action, row }
}

async function performDraftAction(action: DraftAction, row: Row) {
  draftConfirm.value = null
  const id = getDocId(row)
  if (!id || draftBusyIds.value.has(id)) return
  draftBusyIds.value = new Set(draftBusyIds.value).add(id)
  try {
    await drafts.run(action, props.collectionName, id)
    toast.add({ title: t(`nuxtUiMongocamp.collectionData.draftDone.${action}`), color: 'success' })
    await fetchDocuments()
    emit('changed')
  }
  catch (e) {
    // the server answers 400 when there are no pending changes to discard (a partial edit leaves no marker to tell before)
    const status = (e as { response?: { status?: number } } | null)?.response?.status
    if (action === 'discardDraft' && status === 400) {
      toast.add({ title: t('nuxtUiMongocamp.collectionData.draftNothingToDiscard'), color: 'info' })
    }
    else {
      toast.add({ title: t(`nuxtUiMongocamp.collectionData.draftFailed.${action}`), description: (await describeServerError(e)).message, color: 'error' })
    }
  }
  finally {
    const next = new Set(draftBusyIds.value)
    next.delete(id)
    draftBusyIds.value = next
  }
}

// the row's drafts menu: a draft can be published; a published document can publish its changes, drop them, or go back
function draftActionsMenu(row: Row): ReturnType<typeof h> {
  const state = draftStateOfRow(row)
  const id = getDocId(row)
  const item = (action: DraftAction, label: string, icon: string, color?: 'error') => ({ label: t(`nuxtUiMongocamp.collectionData.draftAction.${label}`), icon, ...(color ? { color } : {}), onSelect: () => askDraftAction(action, row) })
  const items = state === 'draft'
    ? [item('publish', 'publish', 'i-lucide-send')]
    : [item('publish', 'publishChanges', 'i-lucide-send'), item('discardDraft', 'discard', 'i-lucide-undo-2'), item('unpublish', 'unpublish', 'i-lucide-eye-off', 'error')]
  return withTooltip(t('nuxtUiMongocamp.collectionData.draftActionsTooltip'), h(UDropdownMenu, { items, content: { align: 'end' } }, () => h(UButton, {
    'icon': 'i-lucide-send',
    ...ui.value.iconButton,
    'aria-label': t('nuxtUiMongocamp.collectionData.draftActionsTooltip'),
    'loading': id !== undefined && draftBusyIds.value.has(id),
    'data-test': 'draft-actions',
  })))
}

const pageFilterFields = ref<{ key: string, type: FilterFieldType }[]>([])
const filterFields = computed(() => {
  // the hidden fields of `mc_users` are not offered for filters, charts or bulk edits either
  const hidden = sensitiveFieldsOf(props.collectionName)
  const fromServer = fieldTypes.filterFields().filter(f => operatorsFor(f.type).length > 0 && !hidden.includes(f.key))
  return fromServer.length > 0 ? fromServer : pageFilterFields.value
})
const sorting = ref<SortEntry[]>([])
const columnVisibility = ref<Record<string, boolean>>({})
// A host may offer its own sizes; a bad list falls back to the built-in one rather than an empty select
// Server 2.5 `PAGING_MAX_ROWS`: the most rows per page the server reads, once a page came back smaller than asked for —
// or, since 2.6, known before the first read from the limits of the capabilities (when it is below a size on offer)
const serverRowCap = ref<number | null>(null)
const { limits, load: loadLimits } = useMongocampLimits()
const offeredSizes = computed(() => {
  const sizes = [...new Set(props.pageSizes.filter(size => Number.isInteger(size) && size > 0))].sort((a, b) => a - b)
  return sizes.length > 0 ? sizes : [10, 20, 50, 100]
})
const rowCap = computed<number | null>(() => {
  if (serverRowCap.value !== null) return serverRowCap.value
  const cap = limits.value.pagingMaxRows
  return cap !== undefined && cap < offeredSizes.value.at(-1)! ? cap : null
})
const pageSizeOptions = computed(() => sizesUnderCap(offeredSizes.value, rowCap.value))
const startPageSize = computed(() => pageSizeOptions.value.includes(props.defaultPageSize)
  ? props.defaultPageSize
  : pageSizeOptions.value[Math.min(1, pageSizeOptions.value.length - 1)]!)
const isInitializing = ref(false)
const detailOpen = ref(false)
// exactly two ticked rows on screen can be compared side by side
const compareOpen = ref(false)
// Compare reads both documents with their real types (canonical), so `1` as an int and `1` as a long show up as a type
// change; if a read fails the table's rows are compared and the dialog says the types were not.
const compareState = ref<'loading' | 'typed' | 'untyped'>('loading')
const typedPair = ref<[Row, Row] | null>(null)
const compareRows = computed<Row[]>(() => {
  const ticked = documents.value.filter((row, index) => rowSelection.value[rowId(row, index)])
  return ticked.length === 2 && selectedDocIds.value.length === 2 ? ticked : []
})

const viewDoc = ref<Row | null>(null)
const viewOpen = ref(false)
const viewTitle = ref('')
const viewMode = ref<'table' | 'json'>('table')
const detailContent = ref('')
let filterTimer: ReturnType<typeof setTimeout> | undefined

// The row is shown at once; a moment later it is replaced by the typed read of the same document, so the viewer shows real
// types (an id, a date, int/long/double/decimal, text that merely looks like a date) instead of what plain JSON allows.
// Server 2.4: the viewed document with its references expanded (display only; one read with `expand`). Off: the typed read.
const viewWithReferences = ref(false)
let viewRow: Row | null = null

async function showWithReferences(row: Row) {
  const id = getDocId(row)
  if (!id) return
  try {
    const res = await documentApi.getDocumentRaw({ collectionName: props.collectionName, documentId: id, extendedJson: 'relaxed', expand: offeredExpandFields.value.slice(0, 5) })
    const expanded = withoutSensitiveFields(await readJsonKeepingLongs<Row>(res), props.collectionName)
    if (viewRow === row && viewWithReferences.value) viewDoc.value = expanded
  }
  catch {
    // the document stays as it was shown
  }
}

watch(viewWithReferences, (on) => {
  if (!viewRow || !viewOpen.value) return
  void (on ? showWithReferences(viewRow) : showTyped(viewRow))
})

function openView(row: Row) {
  viewTitle.value = ''
  viewReference.value = null
  viewRowId.value = getDocId(row)
  for (const ref of referencesTo(declaration.value)) void loadPermissions(ref.collection)
  viewRow = row
  viewWithReferences.value = false
  viewDoc.value = row
  viewOpen.value = true
  void showTyped(row)
}

async function showTyped(row: Row) {
  try {
    const typed = await loadTypedRow(row, listsDrafts.value)
    if (typed && viewRow === row && !viewWithReferences.value) viewDoc.value = typed
  }
  catch {
    // the row from the table stays: untyped, but never wrong
  }
}

const pageJson = computed(() => valueToJson(documents.value, true))

function openDetail(value: unknown) {
  detailContent.value = JSON.stringify(value, null, 2)
  detailOpen.value = true
}

// server 2.0 matches wildcards case-sensitively; unless the user asked to match case, every wildcard filter (the quick
// search always is one) is sent with `filterCaseInsensitive=true`
function insensitiveFor(filter: string | undefined): true | undefined {
  return caseInsensitiveFlag(filter, query.value.matchCase)
}

// the quick search box and the filter builder both narrow the result, so they combine with AND
function buildLuceneFilter(term: string): string | undefined {
  const trimmed = term.trim()
  const quick = trimmed && filterableColumns.value.length > 0
    ? or(...filterableColumns.value.map(col => like(col, trimmed)))
    : ''
  return and(quick, query.value.lucene) || undefined
}

function onFilterInput() {
  clearTimeout(filterTimer)
  filterTimer = setTimeout(() => {
    pagination.value.pageIndex = 1
    fetchDocuments()
  }, 300)
}

function sortingToMongoSort(s: SortEntry[]): string[] {
  return s.map(col => (col.desc ? `-${col.id}` : col.id))
}

watch(sorting, (sort) => {
  if (isInitializing.value) return
  query.value = { ...query.value, sort: sortingToMongoSort(sort) }
  pagination.value.pageIndex = 1
  fetchDocuments()
})

function toIso(value: unknown): string {
  if (!value) return ''
  try {
    if (value instanceof Date) return value.toISOString()
    if (typeof value === 'string' || typeof value === 'number') return new Date(value).toISOString()
    if (typeof value === 'object') {
      const obj = value as Record<string, unknown>
      if ('$date' in obj) {
        const d = obj.$date
        if (typeof d === 'string' || typeof d === 'number') return new Date(d).toISOString()
        // { $date: { $numberLong: "..." } }
        if (typeof d === 'object' && d !== null && '$numberLong' in (d as Record<string, unknown>)) {
          return new Date(Number((d as Record<string, unknown>).$numberLong)).toISOString()
        }
      }
    }
    return String(value)
  }
  catch {
    return String(value)
  }
}

function toDateDisplay(value: unknown): string {
  const iso = toIso(value)
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleString()
  }
  catch {
    return iso
  }
}

function isMetaData(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const obj = value as Record<string, unknown>
  return 'created' in obj || 'updated' in obj
}

const CELL_TEXT_MAX_LENGTH = 60
const TIMESTAMP_PREFIX = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/

function truncateText(value: string, maxLength = CELL_TEXT_MAX_LENGTH): string {
  return value.length > maxLength ? `${value.slice(0, maxLength)}...` : value
}

function makeCell(key: string, type: string) {
  return ({ row }: { row: { original: Row } }) => {
    const raw = row.original[key]
    if (fileRefFields.value.includes(key)) {
      const file = fileReferenceCell(key, raw)
      if (file) return file
    }
    // server 2.11: the drafts status as a badge (a published document with changes the working copy shows as pending)
    if (key === DRAFT_FIELDS.status && hasDrafts.value) {
      const state = draftStates.get(toRaw(row.original)) ?? draftStateOf(row.original, declaration.value)
      if (state) {
        return h(UBadge, {
          'label': t(`nuxtUiMongocamp.collectionData.draftState.${state}`),
          'color': state === 'published' ? 'success' : state === 'changed' ? 'info' : 'warning',
          ...ui.value.badge,
          'size': 'sm',
          'data-test': 'draft-state',
        })
      }
    }
    if (expandedFields.value.includes(key)) {
      const reference = referenceCell(key, raw)
      if (reference) return reference
    }
    if (type === 'date-time' && raw) {
      return h('span', toDateDisplay(raw))
    }
    if (raw === null || raw === undefined) {
      return h('span', '')
    }
    if (typeof raw === 'object') {
      if (!Array.isArray(raw)) {
        const obj = raw as Record<string, unknown>
        if ('$oid' in obj) return h('span', { class: 'font-mono text-xs' }, String(obj.$oid))
        // date-looking text the server keeps as text, and binary/regex/timestamp/min-max keys: shown as text, never a date
        const leafText = leafWrapperText(obj)
        if (leafText !== undefined) {
          const shown = truncateText(leafText)
          return h('span', { class: isStringWrapper(obj) ? undefined : 'font-mono text-xs', title: shown !== leafText ? leafText : undefined }, shown)
        }
        // exact 64-bit integers and decimals arrive as wrappers (see utils/bigIntJson.ts)
        const numberKey = Object.keys(obj).find(k => k === '$numberLong' || k === '$numberDecimal' || k === '$numberInt' || k === '$numberDouble')
        if (numberKey && Object.keys(obj).length === 1) return h('span', { class: 'font-mono text-xs' }, String(obj[numberKey]))
        if ('$date' in obj) return h('span', toDateDisplay(obj))
        if (isMetaData(obj)) {
          const rows: ReturnType<typeof h>[] = []
          if (obj.created) {
            rows.push(h('div', [
              h('span', { class: 'text-muted' }, t('nuxtUiMongocamp.collectionData.createdByPrefix')),
              h('span', toDateDisplay(obj.created)),
            ]))
          }
          if (obj.updated && obj.updated !== obj.created) {
            rows.push(h('div', [
              h('span', { class: 'text-muted' }, t('nuxtUiMongocamp.collectionData.updatedByPrefix')),
              h('span', toDateDisplay(obj.updated)),
            ]))
          }
          if (obj.createdBy) {
            rows.push(h('div', [
              h('span', { class: 'text-muted' }, t('nuxtUiMongocamp.collectionData.byPrefix')),
              h('span', String(obj.createdBy)),
            ]))
          }
          return h('div', { class: 'flex flex-col gap-0.5 text-xs py-1' }, rows)
        }
      }
      const viewLabel = Array.isArray(raw) ? t('nuxtUiMongocamp.collectionData.viewArray') : t('nuxtUiMongocamp.collectionData.viewObject')
      return withTooltip(viewLabel, h(UButton, {
        'icon': Array.isArray(raw) ? 'i-lucide-list' : 'i-lucide-braces',
        ...ui.value.compactButton,
        'aria-label': viewLabel,
        'onClick': () => openDetail(raw),
      }))
    }
    // a column can mix real dates and ISO strings (e.g. generated data), so decide per cell; date-only
    // strings are left alone because formatting them would shift the day by the UTC offset
    if (typeof raw === 'string' && TIMESTAMP_PREFIX.test(raw) && isIsoDateTimeString(raw)) {
      return h('span', toDateDisplay(raw))
    }
    const text = String(raw)
    const truncated = truncateText(text)
    return h('span', { title: truncated !== text ? text : undefined }, truncated)
  }
}

const loadError = ref<unknown>(null)
// true when the server answered a filtered request with 400, i.e. it rejected the filter itself
const filterRejected = ref(false)

const { describeError, describeServerError } = useMongocampError()
const rowSelection = ref<Record<string, boolean>>({})
const selectedDocIds = computed(() => Object.keys(rowSelection.value).filter(id => rowSelection.value[id]))
const bulkDeleting = ref(false)
const bulkError = ref('')
const bulkEditing = ref(false)
const bulkEditError = ref('')
const bulkEditOpen = ref(false)

// ---- "select all matching": the selection is the Lucene filter of the list, not a list of ids. Delete and edit are one
// request each (server 1.7.0), so there is no cap and no id snapshot; the count is read once when the selection is made and
// compared with what the server reports afterwards.
const { countDocuments, deleteByFilter, updateByFilter } = useMongocampBulkByFilter()
// what "select all matching" counted, with the case rule it was counted under, so a delete/edit touches the same documents
const matching = ref<{ filter: string | undefined, count: number, insensitive: true | undefined } | null>(null)
const counting = ref(false)
const bulkNote = ref('')
// what a bulk action works on: the ticked rows (never listed while "all matching" is on — the filter is the selection)
const bulkIds = computed(() => (matching.value ? [] : selectedDocIds.value))
const bulkCount = computed(() => matching.value?.count ?? bulkIds.value.length)
const selectablePageCount = computed(() => (writable.value && !isBucketCollection(props.collectionName) ? documents.value.filter(row => !isDeletedRow(row)).length : 0))

function clearMatching() {
  matching.value = null
  bulkNote.value = ''
}

async function collectMatching() {
  clearMatching()
  const filter = buildLuceneFilter(filterText.value)
  counting.value = true
  try {
    const insensitive = insensitiveFor(filter)
    const count = await countDocuments(props.collectionName, filter, { filterCaseInsensitive: insensitive })
    matching.value = { filter, count, insensitive }
    rowSelection.value = {}
    if (count !== total.value) bulkNote.value = t('nuxtUiMongocamp.bulk.matchingDrift', { counted: count, reported: total.value })
  }
  catch (e: unknown) {
    bulkNote.value = (await describeServerError(e)).message
  }
  finally {
    counting.value = false
  }
}

function clearBulkSelection() {
  rowSelection.value = {}
  clearMatching()
}

async function openCompare() {
  const [left, right] = compareRows.value
  if (!left || !right) return
  compareOpen.value = true
  compareState.value = 'loading'
  typedPair.value = null
  try {
    const [typedLeft, typedRight] = await Promise.all([loadTypedRow(left), loadTypedRow(right)])
    if (!typedLeft || !typedRight) throw new Error('no id')
    // closed meanwhile: this answer is stale
    if (!compareOpen.value) return
    typedPair.value = [typedLeft, typedRight]
    compareState.value = 'typed'
  }
  catch {
    compareState.value = 'untyped'
  }
}

function openBulkEdit() {
  bulkEditError.value = ''
  bulkEditOpen.value = true
}

function rowId(row: Row, index: number): string {
  return getDocId(row) ?? String(index)
}

async function handleBulkDelete() {
  bulkDeleting.value = true
  bulkError.value = ''
  try {
    if (matching.value) {
      const { filter, count, insensitive } = matching.value
      const deleted = await deleteByFilter(props.collectionName, filter, { filterCaseInsensitive: insensitive })
      clearMatching()
      await fetchDocuments()
      emit('changed')
      toast.add({ title: t('nuxtUiMongocamp.bulk.matchingDeleted', { deleted, total: count }), color: 'success' })
      return
    }
    const ids = [...bulkIds.value]
    const { failed } = await runBulkDelete(
      ids,
      // the one-by-one fallback also runs for ids a short chunk left behind — some may be gone already (404 = deleted)
      documentId => ignoringNotFound(() => documentApi._delete({ collectionName: props.collectionName, documentId })),
      undefined,
      {
        // one request per chunk for ids a filter can address; the rest (and any chunk that does not
        // come back fully deleted) go one by one. The generated type says string values only.
        canHandle: isObjectIdHex,
        run: async chunk => (await documentApi.deleteMany({
          collectionName: props.collectionName,
          requestBody: buildIdFilter(chunk) as unknown as { [key: string]: string },
        })).deletedCount,
      },
    )
    await fetchDocuments()
    emit('changed')
    if (failed.length > 0) {
      // keep only what is still there selected, and say why
      rowSelection.value = Object.fromEntries(failed.map(f => [f.item, true]))
      bulkError.value = t('nuxtUiMongocamp.bulk.partialFailure', { failed: failed.length, total: ids.length, reason: describeError(failed[0]!.error).message })
    }
  }
  catch (e: unknown) {
    bulkError.value = (await describeServerError(e)).message
  }
  finally {
    bulkDeleting.value = false
  }
}

// scalar fields of the loaded rows a bulk edit can write; `_id` and the metaData object are never offered
const editableFields = computed<{ key: string, type: ImportColumnType, bson?: BsonType, mixed?: boolean }[]>(() =>
  filterFields.value
    // a declared reference is not offered either: one id for many documents is rarely meant (plan 32)
    .filter(f => f.key !== 'metaData' && isEditableField(f.key) && !isServerOwnedField(declaration.value, f.key) && !expandableFields.value.includes(f.key))
    .flatMap((f) => {
      if (f.type === 'objectId') return []
      // the field's real BSON type, when the server's field analysis is there: an int stays an int
      const info = fieldTypes.typeOf(f.key)
      return [{ key: f.key, type: f.type === 'array' || f.type === 'object' ? 'json' as const : f.type, bson: info?.dominant, mixed: info?.mixed }]
    }),
)

function bulkEditFailureReason(error: unknown): string {
  if (error instanceof BulkMatchShortfall) return t('nuxtUiMongocamp.bulk.editShortfall', { matched: error.matched, expected: error.expected })
  if (error instanceof BulkUnaddressableId) return t('nuxtUiMongocamp.bulk.editUnaddressable')
  return describeError(error).message
}

async function handleBulkEdit(edit: { field: string, value: unknown, bson?: BsonType }) {
  bulkEditing.value = true
  bulkEditError.value = ''
  // the generated types say string values only; the server takes any JSON value
  // written as the chosen BSON type (an int as `{ $numberInt }`, text that looks like a date as `{ $string }`, …); no type chosen: plain
  const value = edit.bson ? wireValue(edit.bson, edit.value) : edit.value
  const document = { [edit.field]: value } as unknown as { [key: string]: string }
  try {
    if (matching.value) {
      const { filter, count, insensitive } = matching.value
      const { modified } = await updateByFilter(props.collectionName, filter, document, { filterCaseInsensitive: insensitive })
      clearMatching()
      await fetchDocuments()
      emit('changed')
      toast.add({ title: t('nuxtUiMongocamp.bulk.matchingUpdated', { updated: modified, total: count }), color: 'success' })
      return
    }
    const ids = [...bulkIds.value]
    const { failed } = await runBulkUpdate(
      ids,
      chunk => documentApi.updateMany({
        collectionName: props.collectionName,
        updateRequest: { filter: buildIdFilter(chunk) as unknown as { [key: string]: string }, document },
      }),
    )
    await fetchDocuments()
    emit('changed')
    if (failed.length > 0) {
      // keep selected only what is still on screen and was not updated, and say why
      const failedIds = failed.flatMap(f => f.ids)
      const onScreen = new Set(documents.value.map(row => getDocId(row)))
      rowSelection.value = Object.fromEntries(failedIds.filter(id => onScreen.has(id)).map(id => [id, true]))
      bulkEditError.value = t('nuxtUiMongocamp.bulk.editPartialFailure', { failed: failedIds.length, total: ids.length, reason: bulkEditFailureReason(failed[0]!.error) })
    }
  }
  catch (e: unknown) {
    bulkEditError.value = (await describeServerError(e)).message
  }
  finally {
    bulkEditing.value = false
  }
}

// a restored query may name fields this collection lacks; before the columns are known nothing is projected
const projectableKeys = computed(() => dataColumnKeys.value.filter(k => k !== '_id'))
const activeProjection = computed(() => (columns.value.length === 0 ? [] : usableProjection(query.value.projection, projectableKeys.value)))

// the cursors of the pages reached with "next" (server 2.0): those pages load by cursor, a jump uses the page number
let cursorMemory = emptyCursorMemory()

async function fetchDocuments() {
  loading.value = true
  loadError.value = null
  // paging, filtering and sorting all fetch — a selection from rows no longer on screen must not survive
  rowSelection.value = {}
  clearMatching()
  filterRejected.value = false
  const filter = buildLuceneFilter(filterText.value)
  const q = activeSearch(query.value, searchable.value)
  // a total order (the sort, then `_id`), so pages loaded by cursor and by number agree — except a search without a sort,
  // which keeps the server's relevance order (best matches first) and pages by number (no cursor for `q`)
  const sort = q && sorting.value.length === 0 ? undefined : stableSort(sorting.value.length ? sortingToMongoSort(sorting.value) : undefined)
  // only the fields asked for are loaded (the server always adds `_id`); never an empty list, which is a 500
  const projection = activeProjection.value.length > 0 ? activeProjection.value : undefined
  const insensitive = insensitiveFor(filter)
  const page = pagination.value.pageIndex
  const withDeleted = listsDeleted.value
  const drafts = listsDrafts.value
  const expand = usableExpand(query.value.expand, expandableFields.value, projection ?? [])
  const listKey = JSON.stringify([props.collectionName, filter, sort, projection, pagination.value.pageSize, insensitive, withDeleted, expand, q, drafts])
  const after = q ? undefined : cursorFor(cursorMemory, listKey, page)
  try {
    // POST, so a long filter is no URL (a proxy in front of the server may limit the URL). Relaxed Extended JSON — the server's
    // default, asked for by name: ids `{ $oid }`, dates `{ $date }`, long > 2^53, decimals and date-looking text wrapped.
    const res = await documentApi.searchDocumentsRaw({
      collectionName: props.collectionName,
      extendedJson: 'relaxed',
      filterCaseInsensitive: insensitive,
      ...(withDeleted ? { withDeleted: true } : {}),
      ...(drafts ? { drafts: true } : {}),
      ...(q ? { q } : {}),
      rowsPerPage: pagination.value.pageSize,
      // `after` and `page` together are a 400
      ...(after !== undefined ? { after } : { page }),
      searchRequest: { filter, sort, projection, ...(expand.length > 0 ? { expand } : {}) },
    })
    cursorMemory = rememberNext(cursorMemory, listKey, page, res.raw.headers.get('x-pagination-next') || undefined)
    expandedFields.value = expand
    // the server read fewer rows than asked (PAGING_MAX_ROWS): page with its size from now on, so pages and counts agree
    const served = effectiveRowsPerPage(res.raw.headers, pagination.value.pageSize)
    if (served < pagination.value.pageSize) {
      serverRowCap.value = served
      pagination.value.pageSize = served
    }
    total.value = +(res.raw.headers.get('x-pagination-count-rows') ?? 0)
    // read from the response text: the generated client's JSON.parse would round integers beyond 2^53
    // server 2.11: a working copy's state is kept for its badge; the bookkeeping itself (`_draft`) is no data to show
    const rows = (await readJsonKeepingLongs<Row[]>(res)).map((read) => {
      const row = withoutSensitiveFields(read, props.collectionName)
      const state = draftStateOf(row, declaration.value)
      const clean = withoutDraftInternals(row)
      if (state) draftStates.set(clean, state)
      return clean
    })
    documents.value = rows
    // fallback: derive columns from first row if schema produced nothing
    const firstRow = rows[0]
    if (columns.value.length === 0 && firstRow) {
      const keys = Object.keys(firstRow)
      const orderedKeys = [
        ...keys.filter(k => k === '_id'),
        ...keys.filter(k => k !== '_id' && k !== 'metaData').sort(),
        ...keys.filter(k => k === 'metaData'),
      ]
      columns.value = orderedKeys.map(key => ({
        accessorKey: key,
        header: ({ column }: { column: Column<Row> }) => columnHeader(column, key),
        cell: makeCell(key, 'string'),
      }))
      filterableColumns.value = orderedKeys.filter(k => k !== '_id' && k !== 'metaData' && isTextValue(firstRow[k]))
      // `_id` only gets the exact operators (the server matches `_id:"<oid>"`, but
      // wildcards on it match nothing). Arrays/objects have no operators at all.
      // `exactLongs: false`: a huge integer is still a number field for the filter, whatever its exact text
      pageFilterFields.value = schemaFromSamples(rows.map(row => unwrapExtendedJson(row, { exactLongs: false }) as Row))
        .map(c => ({ key: c.columnKey, type: c.columnKey === '_id' ? 'objectId' as const : toFilterFieldType(c.columnType) }))
        .filter(f => operatorsFor(f.type).length > 0)
      // GridFS files/chunks documents are managed through the bucket (deleting them one by one would
      // orphan the other half of a file), so bucket collections get no bulk selection
      if (!isBucketCollection(props.collectionName) && writable.value) {
        columns.value.unshift(createSelectColumn<Row>(UCheckbox, { selectAll: t('nuxtUiMongocamp.bulk.selectAll'), selectRow: t('nuxtUiMongocamp.bulk.selectRow') }))
      }
      columns.value.push(makeActionsColumn())
    }
  }
  catch (e: unknown) {
    loadError.value = e
    documents.value = []
    total.value = 0
    // The server answers a filter it cannot parse with a plain 400; since 2.10 a filter on a field that a field rule hides
    // from this user with 403 code 4033 (`fields/detail` still lists such a field, so the filter builder offers it).
    const status = (e as { response?: { status?: number } } | null)?.response?.status
    filterRejected.value = Boolean(filter) && (status === 400 || (status === 403 && unreadableField((await readServerError(e)).message) !== undefined))
  }
  finally {
    loading.value = false
  }
}

function clearAllFilters() {
  filterText.value = ''
  query.value = { ...query.value, filterGroup: emptyGroup(), lucene: '' }
  pagination.value.pageIndex = 1
  fetchDocuments()
}

// The bar applied a new query (filter, sort or fields). A changed sort goes through `sorting`, whose watcher fetches.
function onQueryApply(next: QueryState) {
  query.value = next
  const wanted = next.sort.map((entry) => {
    const { field, desc } = parseSortEntry(entry)
    return { id: field, desc }
  })
  const same = wanted.length === sorting.value.length && wanted.every((w, i) => w.id === sorting.value[i]!.id && w.desc === sorting.value[i]!.desc)
  if (same) {
    pagination.value.pageIndex = 1
    fetchDocuments()
  }
  else {
    sorting.value = wanted
  }
}

function onPageSizeChange() {
  pagination.value.pageIndex = 1
  fetchDocuments()
}

const dataColumnKeys = computed(() =>
  columns.value.flatMap(column => ('accessorKey' in column && typeof column.accessorKey === 'string' ? [column.accessorKey] : [])),
)

// columns the projection does not load are hidden whatever the visibility toggles say (and are not remembered as hidden)
const projectedOut = computed(() => new Set(activeProjection.value.length > 0 ? dataColumnKeys.value.filter(k => k !== '_id' && !activeProjection.value.includes(k)) : []))
const effectiveVisibility = computed(() => ({ ...columnVisibility.value, ...Object.fromEntries([...projectedOut.value].map(k => [k, false])) }))

const columnMenuItems = computed(() =>
  dataColumnKeys.value.map(key => ({
    label: key,
    type: 'checkbox' as const,
    disabled: projectedOut.value.has(key),
    checked: columnVisibility.value[key] !== false && !projectedOut.value.has(key),
    onUpdateChecked: (checked: boolean) => {
      columnVisibility.value = { ...columnVisibility.value, [key]: checked }
    },
    onSelect: (e: Event) => e.preventDefault(),
  })),
)

// Exports the rows on the current page (not the whole collection) so no extra requests are made;
// CSV honours the column-visibility toggles, JSON always carries the full documents.
function exportPage(format: 'json' | 'csv', options: { escapeFormulas?: boolean } = {}) {
  // an integer beyond 2^53 keeps every digit (a bare number in JSON), see utils/exportDocuments.ts
  // expanded references go out as their ids: a page export is the collection's own data, fit for a re-import
  const rows = documents.value.map(row => toExportRow(collapseRefs(row, expandedFields.value)) as Row)
  if (format === 'json') {
    downloadTextFile(`${props.collectionName}.json`, formatDocuments(rows, 'json', { pretty: true }), 'application/json')
    return
  }
  const keys = dataColumnKeys.value.filter(key => effectiveVisibility.value[key] !== false)
  downloadTextFile(`${props.collectionName}.csv`, rowsToCsv(rows, keys, options), 'text/csv')
}

// "Chart this filter": the distribution of one field over the documents the table currently shows (the server applies the Lucene
// filter as the first `$match`, see MongocampCollectionCharts). Only fields with something to count: text, numbers, dates, booleans.
const chartOpen = ref(false)
const chartField = ref('')
const chartFields = computed(() => filterFields.value.filter(f => f.type === 'string' || f.type === 'number' || f.type === 'date-time' || f.type === 'boolean').map(f => f.key))
const chartItems = computed(() => chartFields.value.map(key => ({ label: key, value: key })))
const chartFilter = computed(() => buildLuceneFilter(filterText.value))
// the aggregate page gets the filter in its own URL (`?filter=`): a filter too long for a URL leaves the link disabled
const aggregateLinkTooLong = computed(() => isFilterTooLong(chartFilter.value))
// what the server would compute without the search or the working copies (it ignores `q` and has no `drafts` in
// aggregations, exports and filter-based bulk writes): those are off in either list mode, with the reason as the title
const searchHint = computed(() => searching.value
  ? t('nuxtUiMongocamp.collectionData.notWithSearch')
  : listsDrafts.value ? t('nuxtUiMongocamp.collectionData.notWithDrafts') : undefined)
const listOnlyMode = computed(() => searching.value || listsDrafts.value)

function openChart() {
  if (!chartFields.value.includes(chartField.value)) chartField.value = chartFields.value[0] ?? ''
  chartOpen.value = true
}

const exportAllOpen = ref(false)
const exportMenuItems = computed(() => [
  { label: t('nuxtUiMongocamp.collectionData.exportJson'), icon: 'i-lucide-file-json', onSelect: () => exportPage('json') },
  { label: t('nuxtUiMongocamp.collectionData.exportCsv'), icon: 'i-lucide-file-spreadsheet', onSelect: () => exportPage('csv') },
  // text that starts like a formula (=, +, -, @) is shown by a spreadsheet instead of run
  { label: t('nuxtUiMongocamp.collectionData.exportCsvSafe'), icon: 'i-lucide-shield-check', onSelect: () => exportPage('csv', { escapeFormulas: true }) },
  // the server's export file would contain the hidden fields
  ...(hidesSensitiveFields.value ? [] : [{ label: t('nuxtUiMongocamp.exportAll.menuItem'), icon: 'i-lucide-download-cloud', disabled: listOnlyMode.value, ...(listOnlyMode.value ? { description: searchHint.value } : {}), onSelect: () => (exportAllOpen.value = true) }]),
])

// Values a text field really has, for the filter builder's suggestions. Only offered when the whole
// value set fits in one page of results: for a field with more distinct values (names, ids) an
// arbitrary hundred of them would only mislead. Cached per field until the collection changes or the
// table is reloaded; a failed lookup is cached as "no suggestions" so a dead server is not asked on every focus.
const DISTINCT_SUGGESTION_LIMIT = 100
let distinctCache = new Map<string, string[]>()

async function loadDistinctSuggestions(field: string): Promise<string[]> {
  const cached = distinctCache.get(field)
  if (cached) return cached
  const cache = distinctCache
  const collection = props.collectionName
  let suggestions: string[] = []
  try {
    const { values, truncated } = await listDistinct(collection, field, DISTINCT_SUGGESTION_LIMIT)
    if (!truncated) suggestions = [...new Set(values.map(String))].sort((a, b) => a.localeCompare(b))
  }
  catch {
    // no suggestions
  }
  // a reload or a collection change while the request ran must not be overwritten with stale values
  if (cache === distinctCache && collection === props.collectionName) cache.set(field, suggestions)
  return suggestions
}

// The import wizard wrote documents: reload and tell the page
async function onImported() {
  await init()
  emit('changed')
}

// the filter a page hands in (plan 32): a raw Lucene string without a builder group — the query bar shows it as one chip
function initialFilterState(): Pick<QueryState, 'lucene' | 'matchCase'> {
  return { lucene: props.initialFilter?.trim() ?? '', matchCase: props.initialMatchCase === true }
}

async function init() {
  distinctCache = new Map()
  isInitializing.value = true
  // a remembered state is only trusted in its own shape: a hand-edited or stale entry must not break the table
  const rememberedSize = pageSizeOptions.value.includes(persisted.value.pageSize) ? persisted.value.pageSize : startPageSize.value
  pagination.value.pageSize = rememberedSize
  sorting.value = (Array.isArray(persisted.value.sort) ? persisted.value.sort : [])
    .filter(e => typeof e?.id === 'string' && e.id !== '' && typeof e.desc === 'boolean')
  pagination.value.pageIndex = 1
  filterText.value = ''
  filterableColumns.value = []
  pageFilterFields.value = []
  void fieldTypes.load(true)
  void declarationState.load()
  void loadLimits()
  showDeleted.value = false
  showDrafts.value = false
  query.value = { ...emptyQueryState(), ...initialFilterState(), sort: sorting.value.map(e => (e.desc ? `-${e.id}` : e.id)) }
  queryBar.value?.closePanel()
  columnVisibility.value = Object.fromEntries(
    (Array.isArray(persisted.value.hidden) ? persisted.value.hidden : []).filter(k => typeof k === 'string').map(k => [k, false]),
  )
  columns.value = []
  documents.value = []
  await fetchDocuments()
  isInitializing.value = false
}

// remembered as they change (not while a collection is being set up, which would overwrite the new collection's entry)
watch(() => pagination.value.pageSize, (size) => {
  if (!isInitializing.value) persisted.value = { ...persisted.value, pageSize: size }
})
watch(sorting, (sort) => {
  if (!isInitializing.value) persisted.value = { ...persisted.value, sort: sort.map(e => ({ id: e.id, desc: e.desc })) }
}, { deep: true })
watch(columnVisibility, (visibility) => {
  if (!isInitializing.value) persisted.value = { ...persisted.value, hidden: Object.keys(visibility).filter(k => visibility[k] === false) }
}, { deep: true })

watch(() => props.collectionName, init, { immediate: true })
// a new filter from the page (a lookup link to the same collection): replaces the filter, keeps sort and fields
watch(() => [props.initialFilter, props.initialMatchCase] as const, () => {
  if (isInitializing.value) return
  query.value = { ...query.value, filterGroup: emptyGroup(), ...initialFilterState() }
  pagination.value.pageIndex = 1
  void fetchDocuments()
})
// "Show deleted" and "Drafts" change the list: back to its first page
watch([showDeleted, showDrafts], () => {
  if (isInitializing.value) return
  pagination.value.pageIndex = 1
  void fetchDocuments()
})

defineExpose({ refresh: init })
</script>

<template>
  <div class="mongocamp-collection-data flex flex-col gap-4">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <UInput
        v-model="filterText"
        icon="i-lucide-search"
        :placeholder="t('nuxtUiMongocamp.collectionData.filterPlaceholder')"
        :size="ui.controlSize"
        class="flex-1 max-w-xs"
        :disabled="filterableColumns.length === 0"
        @input="onFilterInput"
      />
      <div
        data-mongocamp-part="toolbar"
        class="flex flex-wrap items-center gap-2"
      >
        <span class="text-sm text-muted shrink-0">
          {{ t('nuxtUiMongocamp.collectionData.documentsCount', { count: total }) }}
        </span>
        <UTooltip
          v-if="writable && isBucketCollection(collectionName)"
          :text="t('nuxtUiMongocamp.collectionData.uploadFileTooltip')"
        >
          <UButton
            icon="i-lucide-upload"
            v-bind="{ ...ui.iconButton, color: 'primary' }"
            :loading="uploading"
            :aria-label="t('nuxtUiMongocamp.collectionData.uploadFileTooltip')"
            @click="openFilePicker"
          />
        </UTooltip>
        <UTooltip
          v-else-if="writable"
          :text="t('nuxtUiMongocamp.collectionData.insertDocumentTooltip')"
        >
          <UButton
            icon="i-lucide-plus"
            v-bind="{ ...ui.iconButton, color: 'primary' }"
            :aria-label="t('nuxtUiMongocamp.collectionData.insertDocumentTooltip')"
            @click="openInsert"
          />
        </UTooltip>
        <input
          ref="fileInputRef"
          type="file"
          class="hidden"
          @change="handleFileSelected"
        >
        <MongocampImport
          v-if="writable && !isBucketCollection(collectionName)"
          :collection-name="collectionName"
          @imported="onImported"
        />
        <UTooltip
          v-if="!hideRefresh"
          :text="t('nuxtUiMongocamp.collectionData.reloadTooltip')"
        >
          <UButton
            icon="i-lucide-refresh-cw"
            v-bind="ui.toolbarButton"
            :loading="loading"
            :aria-label="t('nuxtUiMongocamp.collectionData.reloadTooltip')"
            @click="init"
          />
        </UTooltip>
        <slot name="toolbar" />
        <div
          class="inline-flex rounded-md border border-default p-0.5"
          role="group"
          :aria-label="t('nuxtUiMongocamp.collectionData.viewModeLabel')"
        >
          <UButton
            v-for="m in (['table', 'json'] as const)"
            :key="m"
            :label="m === 'table' ? t('nuxtUiMongocamp.collectionData.viewTable') : t('nuxtUiMongocamp.collectionData.viewJson')"
            :icon="m === 'table' ? 'i-lucide-table' : 'i-lucide-braces'"
            size="xs"
            color="neutral"
            :variant="viewMode === m ? 'subtle' : 'ghost'"
            :aria-pressed="viewMode === m"
            @click="viewMode = m"
          />
        </div>
        <UDropdownMenu :items="columnMenuItems">
          <UButton
            icon="i-lucide-columns-3"
            :label="buttonLabels ? t('nuxtUiMongocamp.collectionData.labelColumns') : undefined"
            v-bind="ui.iconButton"
            :disabled="dataColumnKeys.length === 0"
            :aria-label="t('nuxtUiMongocamp.collectionData.columnsTooltip')"
          />
        </UDropdownMenu>
        <UButton
          v-if="aggregatePath && !isBucketCollection(collectionName)"
          icon="i-lucide-sigma"
          :label="buttonLabels ? t('nuxtUiMongocamp.collectionData.labelAggregate') : undefined"
          v-bind="ui.iconButton"
          :disabled="aggregateLinkTooLong || listOnlyMode"
          :title="searchHint"
          :to="{ path: `${aggregatePath}/${collectionName}/aggregate`, query: chartFilter ? { filter: chartFilter, ...(query.matchCase ? { matchCase: 'true' } : {}) } : {} }"
          :aria-label="t('nuxtUiMongocamp.collectionData.aggregateTooltip')"
          data-test="aggregate-link"
        />
        <UButton
          v-if="hasViews"
          icon="i-lucide-scan-eye"
          v-bind="ui.iconButton"
          :aria-label="t('nuxtUiMongocamp.collectionView.menuItem')"
          :title="t('nuxtUiMongocamp.collectionView.menuItem')"
          data-test="views-button"
          @click="viewsOpen = true"
        />
        <UButton
          v-if="!isBucketCollection(collectionName)"
          icon="i-lucide-chart-column"
          :label="buttonLabels ? t('nuxtUiMongocamp.collectionData.labelChart') : undefined"
          v-bind="ui.iconButton"
          :disabled="chartFields.length === 0 || documents.length === 0 || listOnlyMode"
          :title="searchHint"
          :aria-label="t('nuxtUiMongocamp.collectionData.chartTooltip')"
          @click="openChart"
        />
        <UDropdownMenu :items="exportMenuItems">
          <UButton
            icon="i-lucide-download"
            :label="buttonLabels ? t('nuxtUiMongocamp.collectionData.labelExport') : undefined"
            v-bind="ui.iconButton"
            :disabled="documents.length === 0"
            :aria-label="t('nuxtUiMongocamp.collectionData.exportTooltip')"
          />
        </UDropdownMenu>
        <USelect
          v-model="pagination.pageSize"
          :items="pageSizeOptions"
          :size="ui.controlSize"
          class="w-20"
          :aria-label="t('nuxtUiMongocamp.collectionData.pageSizeLabel')"
          @update:model-value="onPageSizeChange"
        />
        <UPagination
          v-model:page="pagination.pageIndex"
          :total="total"
          :items-per-page="pagination.pageSize"
          @update:page="fetchDocuments"
        />
      </div>
    </div>
    <p
      v-if="rowCap !== null"
      class="text-xs text-muted"
      data-test="row-cap-note"
    >
      {{ t('nuxtUiMongocamp.collectionData.serverRowCap', { count: rowCap }) }}
    </p>
    <MongocampQueryBar
      ref="queryBar"
      v-model="query"
      :fields="filterFields"
      :columns="dataColumnKeys"
      :collection="collectionName"
      :load-distinct="loadDistinctSuggestions"
      :refs="offeredExpandFields"
      :search="searchable"
      @apply="onQueryApply"
    />

    <USwitch
      v-if="canShowDrafts"
      v-model="showDrafts"
      :label="t('nuxtUiMongocamp.collectionData.showDrafts')"
      :description="t('nuxtUiMongocamp.collectionData.showDraftsHint')"
      :size="ui.controlSize"
      data-test="show-drafts"
    />

    <USwitch
      v-if="canShowDeleted"
      v-model="showDeleted"
      :label="t('nuxtUiMongocamp.collectionData.showDeleted')"
      :size="ui.controlSize"
      data-test="show-deleted"
    />

    <MongocampActAs v-if="writable" />

    <p
      v-if="hidesSensitiveFields"
      class="text-sm text-muted"
      data-test="sensitive-fields-note"
    >
      {{ t('nuxtUiMongocamp.collectionData.sensitiveFieldsNote') }}
    </p>

    <MongocampErrorAlert
      :error="loadError"
      :filter-rejected="filterRejected"
      @retry="fetchDocuments"
      @clear-filters="clearAllFilters"
    />

    <MongocampBulkDelete
      :selected="bulkIds"
      :selected-count="bulkCount"
      :page-count="selectablePageCount"
      :total="listOnlyMode ? undefined : total"
      :all-matching="matching !== null"
      :counting="counting"
      :note="bulkNote"
      :confirm-name="matching ? collectionName : undefined"
      :description="softDeletes ? t('nuxtUiMongocamp.collectionData.softDeleteManyDescription') : undefined"
      :deleting="bulkDeleting"
      :error="bulkError"
      @open="bulkError = ''"
      @clear="clearBulkSelection"
      @select-all="collectMatching"
      @confirm="handleBulkDelete"
    >
      <template #actions>
        <UButton
          v-if="compareRows.length === 2"
          icon="i-lucide-git-compare"
          v-bind="{ ...ui.secondaryAction, size: ui.controlSize }"
          :label="t('nuxtUiMongocamp.bulk.compareSelected')"
          data-testid="compare-selected"
          @click="openCompare"
        />
        <UButton
          v-if="editableFields.length > 0"
          icon="i-lucide-pencil"
          v-bind="{ ...ui.secondaryAction, size: ui.controlSize }"
          :label="t('nuxtUiMongocamp.bulk.editSelected')"
          @click="openBulkEdit"
        />
      </template>
    </MongocampBulkDelete>
    <MongocampBulkEdit
      v-model:open="bulkEditOpen"
      :selected="bulkCount"
      :fields="editableFields"
      :saving="bulkEditing"
      :error="bulkEditError"
      @apply="handleBulkEdit"
    />

    <pre
      v-if="viewMode === 'json'"
      class="max-h-[70vh] overflow-auto rounded-md bg-elevated p-3 text-xs whitespace-pre-wrap break-all"
      data-test="page-json"
    >{{ pageJson }}</pre>

    <UTable
      v-else
      v-model:sorting="sorting"
      v-model:row-selection="rowSelection"
      :row-selection-options="{ enableRowSelection: (row: { original: Row }) => !isDeletedRow(row.original) }"
      data-mongocamp-part="table"
      :column-visibility="effectiveVisibility"
      :get-row-id="rowId"
      :sorting-options="{ manualSorting: true }"
      :data="documents"
      :columns="tableColumns"
      :loading="loading"
    >
      <template #empty>
        <!-- an empty page after a failed load is not "no documents": the error alert above says what happened -->
        <MongocampEmptyState
          v-if="!loadError"
          :title="t('nuxtUiMongocamp.empty.documents')"
        />
      </template>
    </UTable>
    <!-- the pager above scrolls out of sight on a long page: a second one under the rows -->
    <div
      v-if="viewMode === 'table' && total > pagination.pageSize && documents.length > 10"
      class="flex justify-center"
      data-test="footer-pager"
    >
      <UPagination
        v-model:page="pagination.pageIndex"
        :total="total"
        :items-per-page="pagination.pageSize"
        @update:page="fetchDocuments"
      />
    </div>

    <MongocampExportAll
      v-model:open="exportAllOpen"
      :collection="collectionName"
      :filter="buildLuceneFilter(filterText)"
      :match-case="query.matchCase"
      :sort="sortingToMongoSort(sorting)"
      :projection="activeProjection"
      :total="total"
      :with-deleted="listsDeleted"
      :expand="expandedFields"
    />

    <UModal
      v-if="hasViews"
      v-model:open="viewsOpen"
      :title="t('nuxtUiMongocamp.collectionView.dialogTitle', { collection: collectionName })"
      :ui="{ content: ui.modal.xl }"
    >
      <template #body>
        <MongocampCollectionView :collection-name="collectionName" />
      </template>
    </UModal>

    <UModal
      v-model:open="chartOpen"
      :title="t('nuxtUiMongocamp.collectionData.chartTitle')"
      :ui="{ content: ui.modal.lg }"
    >
      <template #body>
        <div
          class="flex flex-col gap-3"
          data-test="chart-dialog"
        >
          <p class="text-sm text-muted">
            {{ chartFilter ? t('nuxtUiMongocamp.collectionData.chartScopeFiltered', { count: total }, total) : t('nuxtUiMongocamp.collectionData.chartScopeAll', { count: total }, total) }}
          </p>
          <UFormField :label="t('nuxtUiMongocamp.collectionData.chartField')">
            <USelect
              v-model="chartField"
              :items="chartItems"
              class="w-full"
              :aria-label="t('nuxtUiMongocamp.collectionData.chartField')"
            />
          </UFormField>
          <MongocampCollectionCharts
            v-if="chartOpen && chartField"
            :collection-name="collectionName"
            :field="chartField"
            :filter="chartFilter"
            :match-case="query.matchCase"
          />
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="compareOpen"
      :title="t('nuxtUiMongocamp.documentCompare.title')"
      :ui="{ content: ui.modal.xl }"
    >
      <template #body>
        <p
          v-if="compareState === 'loading'"
          class="text-sm text-muted"
          role="status"
          data-test="compare-loading"
        >
          {{ t('nuxtUiMongocamp.collectionData.compareLoading') }}
        </p>
        <template v-else-if="compareRows.length === 2">
          <p
            v-if="compareState === 'untyped'"
            class="mb-2 text-sm text-warning"
            data-test="compare-untyped"
          >
            {{ t('nuxtUiMongocamp.collectionData.compareUntyped') }}
          </p>
          <MongocampDocumentCompare
            :left="typedPair?.[0] ?? compareRows[0]"
            :right="typedPair?.[1] ?? compareRows[1]"
            :left-label="idOf(compareRows[0]!._id) ?? ''"
            :right-label="idOf(compareRows[1]!._id) ?? ''"
          />
        </template>
      </template>
    </UModal>

    <USlideover
      v-model:open="viewOpen"
      :title="viewTitle || t('nuxtUiMongocamp.collectionData.viewDocumentTitle')"
      :ui="{ content: ui.modal.md }"
    >
      <template #body>
        <USwitch
          v-if="!viewTitle && offeredExpandFields.length > 0"
          v-model="viewWithReferences"
          class="mb-3"
          :label="t('nuxtUiMongocamp.collectionData.showReferences')"
          :size="ui.controlSize"
          data-test="view-references"
        />
        <div
          v-if="viewReference"
          class="mb-3 flex flex-wrap gap-2"
          data-test="reference-actions"
        >
          <UButton
            v-bind="ui.secondaryAction"
            icon="i-lucide-list-filter"
            :label="t('nuxtUiMongocamp.collectionData.onlyThisReferenceShort', { collection: collectionName })"
            data-test="reference-only"
            @click="filterByReference(viewReference.field, viewReference.id)"
          />
          <UButton
            v-if="referencedLink"
            v-bind="ui.secondaryAction"
            icon="i-lucide-external-link"
            :to="referencedLink"
            :label="t('nuxtUiMongocamp.collectionData.openInCollection', { collection: viewReference.collection })"
            data-test="reference-open"
          />
        </div>
        <div
          v-if="referencingLinks.length > 0"
          class="mb-3 flex flex-wrap items-center gap-2"
          data-test="referenced-by"
        >
          <span class="text-sm text-muted">{{ t('nuxtUiMongocamp.collectionData.referencedBy') }}</span>
          <UButton
            v-for="link in referencingLinks"
            :key="link.key"
            v-bind="ui.secondaryAction"
            icon="i-lucide-arrow-up-right"
            :to="link.to"
            :label="link.label"
          />
        </div>
        <MongocampDocumentView :document="viewDoc" />
      </template>
    </USlideover>

    <UModal
      v-model:open="detailOpen"
      :title="t('nuxtUiMongocamp.collectionData.detailsTitle')"
    >
      <template #body>
        <pre class="text-xs overflow-auto max-h-[60vh] whitespace-pre-wrap break-all">{{ detailContent }}</pre>
      </template>
    </UModal>

    <UModal
      :open="isEditModalOpen"
      :title="editMode === 'insert' ? t('nuxtUiMongocamp.collectionData.insertDocumentTitle') : t('nuxtUiMongocamp.collectionData.editDocumentTitle')"
      :ui="{ footer: ui.modal.footer }"
      @update:open="onEditOpenUpdate"
    >
      <template #body>
        <FUAutoForm
          v-if="editSamples.length > 0"
          :id="editFormId"
          v-model="editFormData"
          dirty-behavior="compare"
          show-reset
          :reset-label="t('nuxtUiMongocamp.collectionData.resetForm')"
          reset-class="ms-2"
          :data="editSamples"
          :overrides="editOverrides"
          :submit-label="editMode === 'insert' ? t('nuxtUiMongocamp.collectionData.insert') : t('nuxtUiMongocamp.common.save')"
          :submit-icon="editMode === 'insert' ? 'i-lucide-plus' : 'i-lucide-save'"
          @data-saved="handleSave"
        />
        <textarea
          v-else
          v-model="editJson"
          class="w-full h-80 font-mono text-xs p-2 border rounded bg-muted border-default focus:outline-none resize-y"
          spellcheck="false"
        />
        <div
          v-if="discardConfirmOpen"
          role="alertdialog"
          :aria-label="t('nuxtUiMongocamp.collectionData.discardChanges')"
          class="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning p-3"
          data-test="edit-discard-confirm"
        >
          <span class="text-sm">{{ t('nuxtUiMongocamp.collectionData.discardChanges') }}</span>
          <div class="flex gap-2">
            <UButton
              :label="t('nuxtUiMongocamp.collectionData.keepEditing')"
              v-bind="ui.dialogCancel"
              data-test="edit-discard-keep"
              @click="keepEditing"
            />
            <UButton
              :label="t('nuxtUiMongocamp.collectionData.discard')"
              v-bind="ui.dangerAction"
              data-test="edit-discard"
              @click="discardEdit"
            />
          </div>
        </div>
        <p
          v-if="serverOwnedFields.length > 0"
          class="mt-2 text-xs text-muted"
          data-test="server-owned-note"
        >
          {{ t('nuxtUiMongocamp.collectionData.serverOwnedNote', { fields: serverOwnedFields.join(', ') }) }}
        </p>
        <p
          v-if="editError"
          class="mt-2 text-sm text-error-500"
        >
          {{ editError }}
        </p>
      </template>
      <template
        v-if="editSamples.length === 0"
        #footer
      >
        <UButton
          :label="t('nuxtUiMongocamp.common.cancel')"
          v-bind="ui.dialogCancel"
          @click="onEditOpenUpdate(false)"
        />
        <UButton
          :label="editMode === 'insert' ? t('nuxtUiMongocamp.collectionData.insert') : t('nuxtUiMongocamp.common.save')"
          :icon="editMode === 'insert' ? 'i-lucide-plus' : 'i-lucide-save'"
          @click="handleSave"
        />
      </template>
    </UModal>

    <MongocampFilePreview
      v-if="fileRefs.length > 0"
      v-model:open="filePreviewOpen"
      :bucket-name="filePreviewBucket"
      :file="filePreviewFile"
    />

    <MongocampDocumentHistory
      v-if="audited"
      v-model:open="historyOpen"
      :collection="collectionName"
      :document-id="historyDocId"
      :can-restore="writable"
      @restored="onVersionRestored"
    />

    <MongocampVersionConflict
      v-if="versionConflict"
      v-model:open="isConflictOpen"
      :stored="versionConflict.current"
      :merged="conflictMerged"
      :conflicts="versionConflict.rebase.conflicts"
      :saving="conflictSaving"
      :error="conflictError"
      @apply="applyVersionConflict"
      @discard="discardVersionConflict"
    />

    <UModal
      v-if="hasDrafts"
      v-model:open="draftConfirmOpen"
      :title="draftConfirm ? t(`nuxtUiMongocamp.collectionData.draftConfirm.${draftConfirm.action}.title`) : ''"
      :ui="{ footer: ui.modal.footer }"
    >
      <template #body>
        <p data-test="draft-confirm">
          {{ draftConfirm ? t(`nuxtUiMongocamp.collectionData.draftConfirm.${draftConfirm.action}.description`) : '' }}
        </p>
      </template>
      <template #footer>
        <UButton
          :label="t('nuxtUiMongocamp.common.cancel')"
          v-bind="ui.dialogCancel"
          @click="draftConfirm = null"
        />
        <UButton
          :label="draftConfirm ? t(`nuxtUiMongocamp.collectionData.draftConfirm.${draftConfirm.action}.confirm`) : ''"
          v-bind="ui.dangerAction"
          data-test="draft-confirm-button"
          @click="draftConfirm && performDraftAction(draftConfirm.action, draftConfirm.row)"
        />
      </template>
    </UModal>

    <UModal
      v-model:open="isDeleteModalOpen"
      :title="t('nuxtUiMongocamp.collectionData.deleteDocumentTitle')"
      :ui="{ footer: ui.modal.footer }"
    >
      <template #body>
        <p>{{ softDeletes ? t('nuxtUiMongocamp.collectionData.confirmSoftDeleteDocument') : t('nuxtUiMongocamp.collectionData.confirmDeleteDocument') }}</p>
        <p
          v-if="deleteError"
          class="mt-2 text-sm text-error-500"
        >
          {{ deleteError }}
        </p>
      </template>
      <template #footer>
        <UButton
          :label="t('nuxtUiMongocamp.common.cancel')"
          v-bind="ui.dialogCancel"
          @click="isDeleteModalOpen = false"
        />
        <UButton
          :label="t('nuxtUiMongocamp.common.delete')"
          v-bind="ui.dangerAction"
          icon="i-lucide-trash-2"
          @click="handleDelete"
        />
      </template>
    </UModal>
  </div>
</template>
