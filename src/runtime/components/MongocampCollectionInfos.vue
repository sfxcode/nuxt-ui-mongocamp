<script setup lang="ts">
import { computed, h, ref, resolveComponent, watch } from 'vue'
import { useI18n, useMongocampClientApi, useMongocampPaths, useMongocampSchema, useToast } from '#imports'
import type { TableColumn } from '@nuxt/ui'
import type { CollectionStatus } from '@sfxcode/nuxt-mongocamp-server'
import type { ColumnDefinition } from '../composables/useMongocampSchema'
import MongocampIndexes from './MongocampIndexes.vue'
import MongocampCollectionHistory from './MongocampCollectionHistory.vue'
import { useMongocampAggregation } from '../composables/useMongocampAggregation'
import type { DescribedAggregationError } from '../composables/useMongocampAggregation'
import useMongocampAdmin from '../composables/useMongocampAdmin'
import { analyzeSamples } from '../utils/analyzeSamples'
import { shortenLabel } from '../utils/chartData'
import { downloadTextFile } from '../utils/exportRows'
import type { FieldStatistic, SampleAnalysis, ValueKind } from '../utils/analyzeSamples'
import { FULL_ANALYSIS_MAX_DOCUMENTS, statisticsFromSchemaAnalysis } from '../utils/schemaAnalysis'
import { useMongocampUi } from '../composables/useMongocampUi'
import { useMongocampDeclaration } from '../composables/useMongocampDeclaration'
import type { AccessRuleSummary, DeclaredIndex } from '../utils/declaration'
import { ACCESS_OPERATIONS } from '../utils/declaration'

const props = withDefaults(defineProps<{
  collectionName: string
  sampleSize?: number
  /** Hides the card of a declared collection (server 2.3: validation and behaviours); nothing is asked then. */
  hideDeclaration?: boolean
  /** Hides the history card of an audited collection (server 2.3). */
  hideHistory?: boolean
}>(), {
  sampleSize: 500,
  hideDeclaration: false,
  hideHistory: false,
})

const { t } = useI18n()
const ui = useMongocampUi()
const { collectionApi, documentApi } = useMongocampClientApi()
const { schemaFromSamples, schemaToTsInterface } = useMongocampSchema()
const { sampleDocuments, describeAggregationError } = useMongocampAggregation()
const { getJsonSchema, getSchemaAnalysis, getSuggestedValidator } = useMongocampAdmin()

const UBadge = resolveComponent('UBadge')
const UIcon = resolveComponent('UIcon')

const info = ref<CollectionStatus | null>(null)
// the field whose distribution is drawn; nothing is asked until one is chosen
const chartField = ref('')
const columnDefinitions = ref<ColumnDefinition[]>([])
const loading = ref(false)
// a collection that does not exist (any more) answers 404 (server 2.0); shown instead of an empty page
const loadError = ref<unknown>(null)

// Server 2.3: what the declaration of the collection switches on — a card only for a declared collection (404 ⇒ none)
const { declaration, load: loadDeclaration } = useMongocampDeclaration(() => props.collectionName)

async function fetchInfo() {
  if (!props.collectionName) return
  loading.value = true
  loadError.value = null
  if (!props.hideDeclaration || !props.hideHistory) void loadDeclaration()
  try {
    info.value = await collectionApi.getCollectionInformation({ collectionName: props.collectionName })
    const samples = await documentApi.listDocuments({
      collectionName: props.collectionName,
      rowsPerPage: props.sampleSize,
      page: 1,
      // the server's default, asked for by name: ids, dates and date-looking text keep their types for the inference
      extendedJson: 'relaxed',
      // only the rows are used; the count is on the cards already
      count: 'none',
    })
    columnDefinitions.value = schemaFromSamples(samples as Array<Record<string, unknown>>)
  }
  catch (e: unknown) {
    info.value = null
    loadError.value = e
  }
  finally {
    loading.value = false
  }
}

watch(() => props.collectionName, () => (chartField.value = ''))
watch(() => [props.collectionName, props.sampleSize], fetchInfo, { immediate: true })

const VALIDATION_COLORS = { off: 'neutral', warn: 'warning', error: 'error' } as const
const paths = useMongocampPaths()

// server 2.4: the declared indexes as `field ↑, other ↓` (text fields marked), for the card
// keys, then unique / sparse / the behaviour that asked for it (server 2.6: `origin`, `partialFilterFrom`)
function declaredIndexLabel(index: DeclaredIndex): string {
  const parts = [indexKeysText(index.keys)]
  if (index.unique) parts.push('unique')
  if (index.sparse) parts.push('sparse')
  if (index.origin !== 'declaration') parts.push(index.origin)
  if (index.partialFilterFrom) parts.push(`partial: ${index.partialFilterFrom}`)
  return parts.join(' · ')
}

function indexKeysText(keys: Array<{ field: string, direction: 1 | -1 | 'text' }>): string {
  return keys.map(key => `${key.field} ${key.direction === 'text' ? 'text' : key.direction === 1 ? '↑' : '↓'}`).join(', ')
}

function ruleText(rule: AccessRuleSummary): string {
  const d = (key: string, params?: Record<string, unknown>) => t(`nuxtUiMongocamp.collectionInfos.declaration.${key}`, params ?? {})
  if (rule.kind === 'roles') return d('ruleRoles', { roles: (rule.roles ?? []).join(', ') })
  return d(`rule.${rule.kind}`)
}

interface DeclarationRow {
  key: string
  label: string
  detail: string
}

// one row per behaviour that is on, with the fields it writes and its options
const declarationRows = computed<DeclarationRow[]>(() => {
  const declared = declaration.value
  if (!declared) return []
  const rows: DeclarationRow[] = []
  const d = (key: string, params?: Record<string, unknown>) => t(`nuxtUiMongocamp.collectionInfos.declaration.${key}`, params ?? {})
  if (declared.timestamps) {
    const { createdAt, updatedAt, createdBy, updatedBy, preserveOnInsert, preserveOnUpdate } = declared.timestamps
    // server 2.7/2.8: what an administrator's write may keep of these fields
    const detail = [
      [createdAt, updatedAt, createdBy, updatedBy].filter(Boolean).join(', '),
      preserveOnInsert ? d('timestampsInsertKeeps') : '',
      preserveOnUpdate ? d('timestampsUpdateKeeps', { fields: [updatedAt, updatedBy].filter(Boolean).join(', ') }) : '',
    ]
    rows.push({ key: 'timestamps', label: d('timestamps'), detail: detail.filter(Boolean).join(' · ') })
  }
  if (declared.owner) {
    const base = d('ownerDetail', { field: declared.owner.field, read: d(`ownerRead.${declared.owner.read}`) })
    rows.push({ key: 'owner', label: d('owner'), detail: declared.owner.preserveOnInsert ? `${base} · ${d('ownerInsertKeeps')}` : base })
  }
  if (declared.softDelete) {
    const { field, purgeAfterDays } = declared.softDelete
    rows.push({ key: 'softDelete', label: d('softDelete'), detail: purgeAfterDays ? d('softDeletePurge', { field, days: purgeAfterDays }) : d('softDeleteDetail', { field }) })
  }
  if (declared.versioned) {
    const { mode, field, required } = declared.versioned
    const base = d(mode === 'timestamp' ? 'versionedTimestamp' : 'versionedCounter', { field })
    rows.push({ key: 'versioned', label: d('versioned'), detail: required ? `${base} · ${d('versionedRequired')}` : base })
  }
  if (declared.audit) {
    rows.push({ key: 'audit', label: d('audit'), detail: d('auditDetail', { days: declared.audit.retentionDays }) })
  }
  // server 2.10: full-text search over weighted fields
  if (declared.search) {
    const fields = Object.entries(declared.search.fields).map(([field, weight]) => `${field} (${weight})`).join(', ')
    rows.push({ key: 'search', label: d('search'), detail: d('searchDetail', { fields, language: declared.search.language }) })
  }
  // server 2.10: tenants
  if (declared.tenant) {
    const { field, adminBypass } = declared.tenant
    rows.push({ key: 'tenant', label: d('tenant'), detail: `${d('tenantDetail', { field })} · ${d(adminBypass ? 'adminBypass' : 'adminNoBypass')}` })
  }
  // server 2.10: access rules, one per operation (a function on the server is only "a rule of the server")
  if (declared.access) {
    const { rules, adminBypass } = declared.access
    const detail = ACCESS_OPERATIONS.map(operation => `${d(`accessOperation.${operation}`)}: ${ruleText(rules[operation])}`).join(' · ')
    rows.push({ key: 'access', label: d('access'), detail: `${detail} · ${d(adminBypass ? 'adminBypass' : 'adminNoBypass')}` })
  }
  // server 2.11: drafts — edits wait for publishing; the working copies need the write grant and the readers rule
  if (declared.drafts) {
    rows.push({ key: 'drafts', label: d('drafts'), detail: d('draftsDetail', { readers: ruleText(declared.drafts.readers) }) })
  }
  // server 3.0: an embedding vector of some fields, kept in sync by the server (needs the queue)
  if (declared.embedding) {
    const { from, field, dimensions, readable } = declared.embedding
    const parts = [d('embeddingDetail', { from: from.join(', '), field }), ...(dimensions ? [d('embeddingDimensions', { dimensions })] : []), d(readable ? 'embeddingReadable' : 'embeddingHidden')]
    rows.push({ key: 'embedding', label: d('embedding'), detail: parts.join(' · ') })
  }
  return rows
})

const TYPE_COLORS: Record<string, string> = {
  'string': 'neutral',
  'number': 'warning',
  'integer': 'warning',
  'date-time': 'info',
  'boolean': 'success',
  'object': 'secondary',
  'array': 'primary',
}

interface SchemaRow {
  field: string
  type: string
  required: boolean
}

const schemaRows = computed<SchemaRow[]>(() =>
  columnDefinitions.value.map(col => ({
    field: col.columnKey,
    type: col.columnType,
    required: col.required,
  })),
)

const schemaTitle = computed(() => props.collectionName)

const tsInterface = computed(() => schemaToTsInterface(columnDefinitions.value, props.collectionName))

const toast = useToast()

async function copySchemaAsTs() {
  await navigator.clipboard.writeText(tsInterface.value)
  toast.add({ title: t('nuxtUiMongocamp.collectionInfos.copiedTitle'), description: t('nuxtUiMongocamp.collectionInfos.copiedDescription'), color: 'success' })
}

// Two server views of the collection's shape, each fetched only when its viewer is first opened and shown verbatim:
// the inferred JSON schema, and (server 2.3) a suggested MongoDB `$jsonSchema` validator made of a sample of the
// documents — usable as the validator of the collection or of a declared collection.
type SchemaView = 'schema' | 'validator'
const isSchemaOpen = ref(false)
const schemaView = ref<SchemaView>('schema')
const schemaTexts = ref<Record<SchemaView, string>>({ schema: '', validator: '' })
const validatorInfo = ref<{ count: number, sample: number, warnings: string[] } | null>(null)
const schemaLoading = ref(false)
const schemaError = ref<unknown>(null)
let schemaRun = 0
const schemaJson = computed(() => schemaTexts.value[schemaView.value])

async function loadJsonSchema() {
  const run = ++schemaRun
  const view = schemaView.value
  schemaLoading.value = true
  schemaError.value = null
  try {
    if (view === 'validator') {
      const suggested = await getSuggestedValidator(props.collectionName)
      if (run !== schemaRun) return
      validatorInfo.value = { count: suggested.count, sample: suggested.sample, warnings: suggested.warnings ?? [] }
      schemaTexts.value = { ...schemaTexts.value, validator: JSON.stringify(suggested.validator, null, 2) }
    }
    else {
      const schema: unknown = await getJsonSchema(props.collectionName)
      if (run !== schemaRun) return
      schemaTexts.value = { ...schemaTexts.value, schema: JSON.stringify(schema, null, 2) }
    }
  }
  catch (e: unknown) {
    if (run !== schemaRun) return
    schemaError.value = e
  }
  finally {
    if (run === schemaRun) schemaLoading.value = false
  }
}

function openSchemaView(view: SchemaView) {
  schemaView.value = view
  schemaError.value = null
  isSchemaOpen.value = true
  if (!schemaTexts.value[view]) loadJsonSchema()
}

function openJsonSchema() {
  openSchemaView('schema')
}

async function copyJsonSchema() {
  await navigator.clipboard.writeText(schemaJson.value)
  toast.add({ title: t('nuxtUiMongocamp.collectionInfos.copiedTitle'), description: t('nuxtUiMongocamp.collectionInfos.schemaCopiedDescription'), color: 'success' })
}

function downloadJsonSchema() {
  const suffix = schemaView.value === 'validator' ? 'validator' : 'schema'
  downloadTextFile(`${props.collectionName}.${suffix}.json`, schemaJson.value, 'application/json')
}

// the schema and the validator belong to one collection
watch(() => props.collectionName, () => {
  schemaRun++
  schemaTexts.value = { schema: '', validator: '' }
  validatorInfo.value = null
  schemaError.value = null
  schemaLoading.value = false
  isSchemaOpen.value = false
})

const schemaTableColumns = computed<TableColumn<SchemaRow>[]>(() => [
  {
    accessorKey: 'field',
    header: t('nuxtUiMongocamp.collectionInfos.columnField'),
  },
  {
    accessorKey: 'type',
    header: t('nuxtUiMongocamp.collectionInfos.columnType'),
    cell: ({ row }) =>
      h(UBadge, {
        label: row.original.type,
        color: TYPE_COLORS[row.original.type] ?? 'neutral',
        variant: ui.value.badge.variant,
      }),
  },
  {
    accessorKey: 'required',
    header: t('nuxtUiMongocamp.collectionInfos.columnInAllSamples'),
    cell: ({ row }) =>
      row.original.required
        ? h(UIcon, { name: 'i-lucide-check', class: 'size-4 text-success' })
        : h('span', { class: 'text-dimmed' }, '—'),
  },
])

// ---- field statistics ---------------------------------------------------------------------------
// Computed here from a random sample (an aggregation with `$sample`), on demand. The server's own
// schema-analysis endpoint is deliberately not used: it returns an accumulation of every earlier
// analysis across collections.

const STATS_SAMPLE_SIZES = [100, 500, 1000]
const KIND_COLORS: Record<ValueKind, string> = {
  string: 'neutral',
  number: 'warning',
  boolean: 'success',
  date: 'info',
  object: 'secondary',
  array: 'primary',
  null: 'neutral',
}

const statsSampleSize = ref(500)
// 'sample': the client-side statistics over a `$sample`; 'server': the server's own analysis of every document
const statsMode = ref<'sample' | 'server'>('sample')
const statsLoading = ref(false)
const statsError = ref<DescribedAggregationError | null>(null)
const statsAnalysis = ref<SampleAnalysis | null>(null)
let statsRun = 0

async function analyzeFields() {
  const run = ++statsRun
  statsLoading.value = true
  statsError.value = null
  statsMode.value = 'sample'
  try {
    const { rows } = await sampleDocuments(props.collectionName, statsSampleSize.value)
    if (run !== statsRun) return
    statsAnalysis.value = analyzeSamples(rows)
  }
  catch (error) {
    const described = await describeAggregationError(error)
    if (run !== statsRun) return
    statsAnalysis.value = null
    statsError.value = described
  }
  finally {
    if (run === statsRun) statsLoading.value = false
  }
}

// "Analyze all documents": the server's own analysis, explicit because it scans the whole collection (about 10 000
// documents per second) — refused above FULL_ANALYSIS_MAX_DOCUMENTS, where a sample is the sensible choice.
const canAnalyzeAll = computed(() => (info.value?.count ?? 0) > 0 && (info.value?.count ?? 0) <= FULL_ANALYSIS_MAX_DOCUMENTS)

async function analyzeAllDocuments() {
  const run = ++statsRun
  statsLoading.value = true
  statsError.value = null
  statsMode.value = 'server'
  try {
    const analysis = await getSchemaAnalysis(props.collectionName, info.value?.count ?? 0)
    if (run !== statsRun) return
    statsAnalysis.value = statisticsFromSchemaAnalysis(analysis)
  }
  catch (error) {
    const timedOut = (error as { name?: string } | null)?.name === 'TimeoutError'
    const described: DescribedAggregationError = timedOut
      ? { kind: 'retryable', message: t('nuxtUiMongocamp.collectionInfos.statsServerTimeout') }
      : await describeAggregationError(error)
    if (run !== statsRun) return
    statsAnalysis.value = null
    statsError.value = described
  }
  finally {
    if (run === statsRun) statsLoading.value = false
  }
}

function retryStats() {
  return statsMode.value === 'server' ? analyzeAllDocuments() : analyzeFields()
}

// statistics belong to one collection
watch(() => props.collectionName, () => {
  statsRun++
  statsMode.value = 'sample'
  statsAnalysis.value = null
  statsError.value = null
  statsLoading.value = false
})

function percent(share: number): string {
  if (share >= 1) return '100%'
  return share > 0 && share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`
}

// the share of documents that have each field, sparsest first (the ones that are always there say little); at most 20
const PRESENCE_MAX_FIELDS = 20
const presenceChart = computed(() => [...(statsAnalysis.value?.fields ?? [])]
  .sort((a, b) => a.share - b.share || a.path.localeCompare(b.path))
  .slice(0, PRESENCE_MAX_FIELDS)
  .map(f => ({ path: shortenLabel(f.path, 32), share: Math.round(f.share * 100) })))

const statsColumns = computed<TableColumn<FieldStatistic>[]>(() => [
  {
    accessorKey: 'path',
    header: t('nuxtUiMongocamp.collectionInfos.columnField'),
  },
  {
    id: 'types',
    header: t('nuxtUiMongocamp.collectionInfos.columnType'),
    cell: ({ row }) => h('div', { class: 'flex flex-wrap gap-1' }, row.original.types.map(({ type, count }) =>
      h(UBadge, {
        label: row.original.types.length > 1 ? `${type} ${percent(count / row.original.present)}` : type,
        color: KIND_COLORS[type] ?? 'neutral',
        variant: ui.value.badge.variant,
        size: 'sm',
      }),
    )),
  },
  {
    id: 'present',
    header: t('nuxtUiMongocamp.collectionInfos.statsColumnPresent'),
    cell: ({ row }) => h('span', { title: t(statsMode.value === 'server' ? 'nuxtUiMongocamp.collectionInfos.statsPresentTitleAll' : 'nuxtUiMongocamp.collectionInfos.statsPresentTitle', { present: row.original.present, sampled: statsAnalysis.value?.sampled ?? 0 }) }, percent(row.original.share)),
  },
  {
    id: 'values',
    header: t('nuxtUiMongocamp.collectionInfos.statsColumnValues'),
    cell: ({ row }) => row.original.topValues
      ? h('span', { class: 'text-xs' }, row.original.topValues.map(v => `${v.value} (${v.count})`).join(', '))
      : h('span', { class: 'text-dimmed' }, '—'),
  },
])

// fields that can be charted: scalars (arrays and objects have no distribution chart)
const chartFieldItems = computed(() => columnDefinitions.value
  .filter(c => c.columnType !== 'object' && c.columnType !== 'array')
  .map(c => ({ label: c.columnKey, value: c.columnKey })))

// the index panel is its own component; after an index was created or dropped only the numbers above are refreshed
async function refreshInfo() {
  info.value = await collectionApi.getCollectionInformation({ collectionName: props.collectionName })
}

// Same page contract as the list components, so a page can put the reload in its own header. The index panel
// mounts again after the load (it waits for `loading`), so it is asked again too.
defineExpose({ refresh: fetchInfo })
</script>

<template>
  <div class="mongocamp-collection-infos flex flex-col gap-4">
    <MongocampErrorAlert
      v-if="!loading"
      :error="loadError"
      :title="t('nuxtUiMongocamp.collectionInfos.loadFailedTitle', { name: collectionName })"
      @retry="fetchInfo"
    />
    <USkeleton
      v-if="loading"
      class="h-32 w-full"
    />
    <div
      v-else-if="info"
      class="grid grid-cols-2 gap-3 sm:grid-cols-3"
    >
      <UCard>
        <div class="text-sm text-muted">
          {{ t('nuxtUiMongocamp.collectionInfos.documents') }}
        </div>
        <div class="tabular-nums text-2xl font-semibold">
          {{ info.count }}
        </div>
      </UCard>
      <UCard>
        <div class="text-sm text-muted">
          {{ t('nuxtUiMongocamp.collectionInfos.dataSize') }}
        </div>
        <div class="tabular-nums text-2xl font-semibold">
          {{ Math.round(info.size / 1024) }} KB
        </div>
      </UCard>
      <UCard>
        <div class="text-sm text-muted">
          {{ t('nuxtUiMongocamp.collectionInfos.storageSize') }}
        </div>
        <div class="tabular-nums text-2xl font-semibold">
          {{ Math.round(info.storageSize / 1024) }} KB
        </div>
      </UCard>
      <UCard>
        <div class="text-sm text-muted">
          {{ t('nuxtUiMongocamp.collectionInfos.avgDocSize') }}
        </div>
        <div class="tabular-nums text-2xl font-semibold">
          {{ Math.round(info.avgObjSize) }} B
        </div>
      </UCard>
      <UCard>
        <div class="text-sm text-muted">
          {{ t('nuxtUiMongocamp.collectionInfos.indexes') }}
        </div>
        <div class="tabular-nums text-2xl font-semibold">
          {{ info.nindexes }}
        </div>
      </UCard>
      <UCard>
        <div class="text-sm text-muted">
          {{ t('nuxtUiMongocamp.collectionInfos.indexSize') }}
        </div>
        <div class="tabular-nums text-2xl font-semibold">
          {{ Math.round(info.totalIndexSize / 1024) }} KB
        </div>
      </UCard>
    </div>
    <UCard
      v-if="!loading && !hideDeclaration && declaration"
      data-test="declaration-card"
    >
      <template #header>
        <div class="flex flex-wrap items-center gap-2">
          <UIcon
            name="i-lucide-file-badge"
            class="size-4 text-(--ui-primary)"
          />
          <span class="font-semibold">{{ t('nuxtUiMongocamp.collectionInfos.declaration.title') }}</span>
          <UBadge
            :label="t('nuxtUiMongocamp.collectionInfos.declaration.validation', { mode: t(`nuxtUiMongocamp.collectionInfos.declaration.validationModes.${declaration.validation}`) })"
            :variant="ui.badge.variant"
            :color="VALIDATION_COLORS[declaration.validation]"
            size="sm"
            data-test="declaration-validation"
          />
        </div>
      </template>
      <p
        v-if="declarationRows.length === 0"
        class="text-sm text-muted"
      >
        {{ t('nuxtUiMongocamp.collectionInfos.declaration.noBehaviours') }}
      </p>
      <dl
        v-else
        class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm"
      >
        <template
          v-for="row in declarationRows"
          :key="row.key"
        >
          <dt
            class="font-medium"
            :data-test="`behaviour-${row.key}`"
          >
            {{ row.label }}
          </dt>
          <dd class="text-muted">
            {{ row.detail }}
          </dd>
        </template>
      </dl>
      <div
        v-if="declaration.indexes.length > 0"
        class="mt-3 flex flex-wrap items-center gap-1"
        data-test="declaration-indexes"
      >
        <span class="text-sm text-muted me-1">{{ t('nuxtUiMongocamp.collectionInfos.declaration.indexes') }}</span>
        <UBadge
          v-for="index in declaration.indexes"
          :key="index.name"
          :label="declaredIndexLabel(index)"
          :title="index.name"
          :variant="ui.badge.variant"
          color="neutral"
          size="sm"
          class="font-mono"
        />
      </div>
      <div
        v-if="declaration.refs.length > 0"
        class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
        data-test="declaration-refs"
      >
        <span class="text-muted">{{ t('nuxtUiMongocamp.collectionInfos.declaration.refs') }}</span>
        <span
          v-for="reference in declaration.refs"
          :key="reference.field"
          class="font-mono"
        >
          {{ reference.field }} →
          <ULink
            :to="`${paths.collections}/${encodeURIComponent(reference.collection)}`"
            class="text-primary"
          >{{ reference.collection }}</ULink>
        </span>
      </div>
      <div
        v-if="declaration.fileRefs.length > 0"
        class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
        data-test="declaration-file-refs"
      >
        <span class="text-muted">{{ t('nuxtUiMongocamp.collectionInfos.declaration.fileRefs') }}</span>
        <span
          v-for="reference in declaration.fileRefs"
          :key="reference.field"
          class="font-mono"
        >
          {{ reference.field }}{{ reference.many ? '[]' : '' }} →
          <ULink
            :to="`${paths.buckets}/${encodeURIComponent(reference.bucket)}`"
            class="text-primary"
          >{{ reference.bucket }}</ULink>
        </span>
      </div>
      <div
        v-if="declaration.views.length > 0"
        class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
        data-test="declaration-views"
      >
        <span class="text-muted">{{ t('nuxtUiMongocamp.collectionInfos.declaration.views') }}</span>
        <span
          v-for="view in declaration.views"
          :key="view.name"
          class="font-mono"
          :title="view.description"
        >{{ view.name }}{{ view.hasParams ? '(…)' : '' }}</span>
      </div>
      <div
        v-if="declaration.referencedBy.length > 0"
        class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
        data-test="declaration-referenced-by"
      >
        <span class="text-muted">{{ t('nuxtUiMongocamp.collectionInfos.declaration.referencedBy') }}</span>
        <span
          v-for="reference in declaration.referencedBy"
          :key="`${reference.collection}:${reference.field}`"
          class="font-mono"
        >
          <ULink
            :to="`${paths.collections}/${encodeURIComponent(reference.collection)}`"
            class="text-primary"
          >{{ reference.collection }}</ULink>.{{ reference.field }}
        </span>
      </div>
      <div
        v-for="group in [
          { key: 'systemFields', fields: declaration.systemFields },
          { key: 'protectedFields', fields: declaration.protectedFields },
        ].filter(g => g.fields.length > 0)"
        :key="group.key"
        class="mt-3 flex flex-wrap items-center gap-1"
        :data-test="`declaration-${group.key}`"
      >
        <span class="text-sm text-muted me-1">{{ t(`nuxtUiMongocamp.collectionInfos.declaration.${group.key}`) }}</span>
        <UBadge
          v-for="field in group.fields"
          :key="field"
          :label="field"
          :variant="ui.badge.variant"
          color="neutral"
          size="sm"
          class="font-mono"
        />
      </div>
    </UCard>
    <MongocampCollectionHistory
      v-if="!loading && !hideHistory && declaration?.audit"
      :collection="collectionName"
    />
    <MongocampIndexes
      v-if="!loading"
      :collection-name="collectionName"
      :fields="columnDefinitions.map(c => c.columnKey)"
      @changed="refreshInfo"
    />

    <UCard v-if="schemaRows.length">
      <template #header>
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <UIcon
              name="i-lucide-braces"
              class="size-4 text-(--ui-primary)"
            />
            <span class="font-semibold">{{ schemaTitle }}</span>
            <UBadge
              :label="t('nuxtUiMongocamp.collectionInfos.fieldsCount', { count: schemaRows.length })"
              :variant="ui.badge.variant"
              color="neutral"
              size="sm"
            />
          </div>
          <div class="flex items-center gap-1">
            <UButton
              icon="i-lucide-file-json"
              :label="t('nuxtUiMongocamp.collectionInfos.jsonSchema')"
              v-bind="ui.iconButton"
              @click="openJsonSchema"
            />
            <UButton
              icon="i-lucide-shield-check"
              :label="t('nuxtUiMongocamp.collectionInfos.suggestValidator')"
              v-bind="ui.iconButton"
              data-test="suggest-validator"
              @click="openSchemaView('validator')"
            />
            <UButton
              icon="i-lucide-copy"
              :label="t('nuxtUiMongocamp.collectionInfos.copyAsTs')"
              v-bind="ui.iconButton"
              @click="copySchemaAsTs"
            />
          </div>
        </div>
      </template>
      <UTable
        data-mongocamp-part="table"
        :data="schemaRows"
        :columns="schemaTableColumns"
      />
    </UCard>

    <UCard v-if="chartFieldItems.length > 0">
      <template #header>
        <div class="flex items-center gap-2">
          <UIcon
            name="i-lucide-chart-column"
            class="size-4 text-(--ui-primary)"
          />
          <span class="font-semibold">{{ t('nuxtUiMongocamp.collectionInfos.chartsTitle') }}</span>
        </div>
      </template>
      <div class="flex flex-col gap-4">
        <USelect
          v-model="chartField"
          :items="chartFieldItems"
          :placeholder="t('nuxtUiMongocamp.collectionInfos.chartsPick')"
          class="w-72"
          :aria-label="t('nuxtUiMongocamp.collectionInfos.chartsField')"
        />
        <MongocampCollectionCharts
          v-if="chartField"
          :collection-name="collectionName"
          :field="chartField"
        />
      </div>
    </UCard>

    <UCard v-if="info && !loading">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <UIcon
              name="i-lucide-chart-no-axes-column"
              class="size-4 text-(--ui-primary)"
            />
            <span class="font-semibold">{{ t('nuxtUiMongocamp.collectionInfos.statsTitle') }}</span>
            <UBadge
              v-if="statsAnalysis"
              :label="statsMode === 'server' ? t('nuxtUiMongocamp.collectionInfos.statsAnalysed', { count: statsAnalysis.sampled }) : t('nuxtUiMongocamp.collectionInfos.statsSampled', { sampled: statsAnalysis.sampled, total: info.count })"
              :variant="ui.badge.variant"
              color="neutral"
              size="sm"
            />
          </div>
          <div class="flex items-center gap-2">
            <USelect
              v-model="statsSampleSize"
              :items="STATS_SAMPLE_SIZES"
              :size="ui.controlSize"
              class="w-24"
              :aria-label="t('nuxtUiMongocamp.collectionInfos.statsSampleSize')"
            />
            <UButton
              icon="i-lucide-activity"
              :label="t('nuxtUiMongocamp.collectionInfos.statsAnalyze')"
              v-bind="{ ...ui.secondaryAction, size: ui.controlSize }"
              :loading="statsLoading && statsMode === 'sample'"
              :disabled="statsLoading"
              @click="analyzeFields"
            />
            <UButton
              icon="i-lucide-scan-search"
              :label="t('nuxtUiMongocamp.collectionInfos.statsAnalyzeAll')"
              :title="canAnalyzeAll || (info.count ?? 0) === 0 ? t('nuxtUiMongocamp.collectionInfos.statsAnalyzeAllHint') : t('nuxtUiMongocamp.collectionInfos.statsAnalyzeAllTooLarge', { max: FULL_ANALYSIS_MAX_DOCUMENTS })"
              color="neutral"
              variant="outline"
              size="sm"
              :loading="statsLoading && statsMode === 'server'"
              :disabled="!canAnalyzeAll || statsLoading"
              @click="analyzeAllDocuments"
            />
          </div>
        </div>
      </template>

      <p
        v-if="!statsAnalysis && !statsError && !statsLoading"
        class="text-sm text-dimmed"
      >
        {{ t('nuxtUiMongocamp.collectionInfos.statsHint') }}
      </p>
      <UAlert
        v-if="statsError"
        color="error"
        :variant="ui.alert.variant"
        icon="i-lucide-circle-alert"
        :title="t('nuxtUiMongocamp.collectionInfos.statsFailed')"
        :description="statsError.message"
      >
        <template #actions>
          <UButton
            v-if="statsError.kind === 'unauthorized'"
            :label="t('nuxtUiMongocamp.errors.loginAgain')"
            to="/"
            v-bind="{ ...ui.alertAction, color: 'error' }"
            icon="i-lucide-log-in"
          />
          <UButton
            v-else
            :label="t('nuxtUiMongocamp.common.retry')"
            v-bind="{ ...ui.alertAction, color: 'error' }"
            icon="i-lucide-refresh-cw"
            @click="retryStats"
          />
        </template>
      </UAlert>
      <template v-if="statsAnalysis">
        <p class="mb-2 text-xs text-dimmed">
          {{ statsMode === 'server' ? t('nuxtUiMongocamp.collectionInfos.statsNoteAll', { count: statsAnalysis.sampled }) : t('nuxtUiMongocamp.collectionInfos.statsNote') }}
          <template v-if="statsAnalysis.truncated">
            {{ t('nuxtUiMongocamp.collectionInfos.statsTruncated', { count: statsAnalysis.fields.length }) }}
          </template>
        </p>
        <UTable
          data-mongocamp-part="table"
          :data="statsAnalysis.fields"
          :columns="statsColumns"
        >
          <template #empty>
            <MongocampEmptyState :title="t('nuxtUiMongocamp.collectionInfos.statsEmpty')" />
          </template>
        </UTable>
        <details
          v-if="presenceChart.length > 1"
          class="mt-3 text-sm"
          data-testid="presence-chart"
        >
          <summary class="cursor-pointer text-dimmed">
            {{ t('nuxtUiMongocamp.collectionInfos.presenceSummary') }}
          </summary>
          <MongocampChart
            class="mt-2"
            :data="presenceChart"
            index="path"
            :categories="[{ key: 'share', label: t('nuxtUiMongocamp.collectionInfos.presenceLabel') }]"
            :format="(v: number) => `${v}%`"
            :chart-label="t('nuxtUiMongocamp.collectionInfos.presenceLabel')"
            :chart-description="t('nuxtUiMongocamp.collectionInfos.presenceDescription', { count: presenceChart.length })"
          />
        </details>
      </template>
    </UCard>

    <UModal
      v-model:open="isSchemaOpen"
      :title="schemaView === 'validator' ? t('nuxtUiMongocamp.collectionInfos.validatorTitle', { name: collectionName }) : t('nuxtUiMongocamp.collectionInfos.jsonSchemaTitle', { name: collectionName })"
      :ui="{ content: ui.modal.lg, footer: ui.modal.footer }"
    >
      <template #body>
        <MongocampErrorAlert
          :error="schemaError"
          :title="schemaView === 'validator' ? t('nuxtUiMongocamp.collectionInfos.validatorFailedTitle') : t('nuxtUiMongocamp.collectionInfos.jsonSchemaFailedTitle')"
          @retry="loadJsonSchema"
        />
        <div
          v-if="schemaView === 'validator' && validatorInfo && !schemaLoading && schemaJson"
          class="mb-3 space-y-2 text-sm text-muted"
          data-test="validator-info"
        >
          <p>{{ t('nuxtUiMongocamp.collectionInfos.validatorSample', { sample: validatorInfo.sample, count: validatorInfo.count }) }}</p>
          <ul
            v-if="validatorInfo.warnings.length > 0"
            class="list-disc ps-5"
          >
            <li
              v-for="warning in validatorInfo.warnings"
              :key="warning"
            >
              {{ warning }}
            </li>
          </ul>
        </div>
        <div
          v-if="schemaLoading"
          class="flex justify-center py-8"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-6 animate-spin text-dimmed"
          />
        </div>
        <pre
          v-else-if="schemaJson"
          class="max-h-[60vh] overflow-auto rounded-md bg-elevated p-3 text-xs"
          tabindex="0"
          :aria-label="schemaView === 'validator' ? t('nuxtUiMongocamp.collectionInfos.suggestValidator') : t('nuxtUiMongocamp.collectionInfos.jsonSchema')"
        >{{ schemaJson }}</pre>
      </template>
      <template #footer>
        <UButton
          icon="i-lucide-copy"
          :label="t('nuxtUiMongocamp.common.copy')"
          v-bind="ui.toolbarButton"
          :disabled="!schemaJson"
          @click="copyJsonSchema"
        />
        <UButton
          icon="i-lucide-download"
          :label="t('nuxtUiMongocamp.collectionInfos.downloadSchema')"
          :disabled="!schemaJson"
          @click="downloadJsonSchema"
        />
      </template>
    </UModal>
  </div>
</template>

<style scoped>
</style>
