<script setup lang="ts">
import { computed, h, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from '#imports'
import { useMongocampDeclaration } from '../composables/useMongocampDeclaration'
import { useMongocampViews } from '../composables/useMongocampViews'
import type { ViewResult } from '../composables/useMongocampViews'
import { useMongocampUi } from '../composables/useMongocampUi'
import { useMongocampError } from '../composables/useMongocampError'
import { formatCell, resultColumns } from '../utils/aggregationResult'
import { downloadTextFile, rowsToCsv } from '../utils/exportRows'
import { parseViewParams } from '../utils/viewParams'
import { formatIssues } from '../utils/serverError'
import MongocampAggregationChart from './MongocampAggregationChart.vue'
import MongocampEmptyState from './MongocampEmptyState.vue'
import MongocampErrorAlert from './MongocampErrorAlert.vue'

// Runs a declared view (server 2.10): a named, read-only aggregation of a declared collection whose pipeline stays on the
// server. The user picks a view, writes its parameters as one JSON object (the declaration does not answer their schema;
// the server checks them and names refused fields) and pages through the result — table or chart, page export.
const props = withDefaults(defineProps<{
  collectionName: string
  /** The view chosen first; else the first declared one. */
  view?: string
  pageSizes?: number[]
}>(), {
  view: undefined,
  pageSizes: () => [10, 20, 50, 100],
})

const { t } = useI18n()
const ui = useMongocampUi()
const { runView } = useMongocampViews()
const { describeServerError } = useMongocampError()
const { declaration, status, load } = useMongocampDeclaration(() => props.collectionName)
void load()

// shown as the editor's placeholder (a literal brace cannot live in a locale string)
const PARAMS_EXAMPLE = '{ "status": "open" }'

const views = computed(() => declaration.value?.views ?? [])
const viewItems = computed(() => views.value.map(view => ({ label: view.hasParams ? `${view.name} (…)` : view.name, value: view.name })))
const selectedName = ref<string>('')
const selected = computed(() => views.value.find(view => view.name === selectedName.value))

watch(views, (list) => {
  if (list.some(view => view.name === selectedName.value)) return
  selectedName.value = list.find(view => view.name === props.view)?.name ?? list[0]?.name ?? ''
}, { immediate: true })

const paramsText = ref('')
const paramsError = ref('')
const rowsPerPage = ref(props.pageSizes[1] ?? props.pageSizes[0] ?? 20)
const page = ref(1)
const result = ref<ViewResult | null>(null)
const runError = ref<unknown>(null)
const running = ref(false)
const resultView = ref<'table' | 'chart'>('table')
let controller: AbortController | undefined
// the parameters of the shown result: paging repeats them, an edit in the box applies with the next Run
let ranParams: Record<string, unknown> = {}

// another view (or collection) starts empty
watch([selectedName, () => props.collectionName], () => {
  controller?.abort()
  paramsText.value = ''
  paramsError.value = ''
  result.value = null
  runError.value = null
  running.value = false
  page.value = 1
  resultView.value = 'table'
})

async function execute(pageNumber: number, params: Record<string, unknown>) {
  const name = selected.value?.name
  if (!name) return
  controller?.abort()
  const current = new AbortController()
  controller = current
  running.value = true
  runError.value = null
  try {
    const outcome = await runView(props.collectionName, name, params, { page: pageNumber, rowsPerPage: rowsPerPage.value, signal: current.signal })
    if (controller !== current) return
    ranParams = params
    result.value = outcome
    page.value = outcome.page
  }
  catch (error) {
    if (controller !== current) return
    result.value = null
    // parameters the view's schema refuses (400 code 4010, `issues`): named under the parameter box
    const described = await describeServerError(error)
    if (controller !== current) return
    if (described.kind === 'invalid' && described.issues) {
      const { text, more } = formatIssues(described.issues)
      paramsError.value = t('nuxtUiMongocamp.collectionView.params.refused', { fields: more > 0 ? t('nuxtUiMongocamp.errors.invalidFieldsMore', { fields: text, more }) : text })
    }
    else {
      runError.value = error
    }
  }
  finally {
    if (controller === current) running.value = false
  }
}

function run() {
  paramsError.value = ''
  let params: Record<string, unknown> = {}
  if (selected.value?.hasParams) {
    const parsed = parseViewParams(paramsText.value)
    if (!parsed.ok) {
      paramsError.value = t(`nuxtUiMongocamp.collectionView.params.${parsed.reason}`)
      return
    }
    params = parsed.params
  }
  void execute(1, params)
}

function onPageChange(next: number) {
  void execute(next, ranParams)
}

function onPageSizeChange(size: number) {
  rowsPerPage.value = size
  void execute(1, ranParams)
}

onBeforeUnmount(() => controller?.abort())

const columnKeys = computed(() => resultColumns(result.value?.rows ?? []))
const tableColumns = computed(() => columnKeys.value.map(key => ({
  id: key,
  header: key,
  // keys can contain dots, which an accessorKey would read as a path
  accessorFn: (row: Record<string, unknown>) => row[key],
  cell: ({ getValue }: { getValue: () => unknown }) => {
    const { text, full } = formatCell(getValue())
    return h('span', { title: full === text ? undefined : full, class: 'font-mono text-xs' }, text)
  },
})))

function exportPage(format: 'json' | 'csv') {
  const rows = result.value?.rows ?? []
  const base = `${props.collectionName}-${selected.value?.name ?? 'view'}`
  if (format === 'json') downloadTextFile(`${base}.json`, JSON.stringify(rows, null, 2), 'application/json')
  else downloadTextFile(`${base}.csv`, rowsToCsv(rows, columnKeys.value), 'text/csv')
}

const exportMenuItems = computed(() => [
  { label: t('nuxtUiMongocamp.aggregation.exportJson'), icon: 'i-lucide-file-json', onSelect: () => exportPage('json') },
  { label: t('nuxtUiMongocamp.aggregation.exportCsv'), icon: 'i-lucide-file-spreadsheet', onSelect: () => exportPage('csv') },
])
</script>

<template>
  <div class="mongocamp-collection-view flex flex-col gap-3">
    <MongocampEmptyState
      v-if="status !== 'loading' && views.length === 0"
      data-mongocamp-part="empty"
      icon="i-lucide-scan-eye"
      :title="t('nuxtUiMongocamp.collectionView.noViews')"
    />

    <template v-else-if="views.length > 0">
      <div
        class="flex flex-wrap items-end gap-2"
        data-mongocamp-part="toolbar"
      >
        <UFormField
          :label="t('nuxtUiMongocamp.collectionView.view')"
          :size="ui.controlSize"
        >
          <USelect
            v-model="selectedName"
            :items="viewItems"
            class="min-w-48"
            data-test="view-select"
          />
        </UFormField>
        <UButton
          icon="i-lucide-play"
          :label="t('nuxtUiMongocamp.collectionView.run')"
          :size="ui.controlSize"
          :loading="running"
          data-test="view-run"
          @click="run"
        />
      </div>
      <p
        v-if="selected?.description"
        class="text-sm text-muted"
        data-test="view-description"
      >
        {{ selected.description }}
      </p>

      <UFormField
        v-if="selected?.hasParams"
        :label="t('nuxtUiMongocamp.collectionView.paramsLabel')"
        :help="t('nuxtUiMongocamp.collectionView.paramsHelp')"
        :error="paramsError || undefined"
        :size="ui.controlSize"
      >
        <UTextarea
          v-model="paramsText"
          :rows="4"
          autoresize
          class="w-full font-mono"
          :placeholder="PARAMS_EXAMPLE"
          data-test="view-params"
        />
      </UFormField>

      <MongocampErrorAlert
        :error="runError"
        :title="t('nuxtUiMongocamp.collectionView.failedTitle')"
        @retry="execute(page, ranParams)"
      />

      <template v-if="result">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span
            class="text-sm text-dimmed tabular-nums"
            data-test="view-count"
          >
            {{ t('nuxtUiMongocamp.aggregation.resultsCount', { count: result.total }, result.total) }}
          </span>
          <div class="flex flex-wrap items-center gap-2">
            <UFieldGroup :size="ui.controlSize">
              <UButton
                icon="i-lucide-table"
                color="neutral"
                :variant="resultView === 'table' ? 'subtle' : 'ghost'"
                :label="t('nuxtUiMongocamp.aggregationChart.viewTable')"
                @click="resultView = 'table'"
              />
              <UButton
                icon="i-lucide-chart-column"
                color="neutral"
                :variant="resultView === 'chart' ? 'subtle' : 'ghost'"
                :label="t('nuxtUiMongocamp.aggregationChart.viewChart')"
                :disabled="result.rows.length === 0"
                data-test="view-chart"
                @click="resultView = 'chart'"
              />
            </UFieldGroup>
            <UDropdownMenu :items="exportMenuItems">
              <UButton
                icon="i-lucide-download"
                v-bind="ui.iconButton"
                :disabled="result.rows.length === 0"
                :aria-label="t('nuxtUiMongocamp.aggregation.exportTooltip')"
              />
            </UDropdownMenu>
            <USelect
              :model-value="rowsPerPage"
              :items="pageSizes"
              :size="ui.controlSize"
              class="w-20"
              :aria-label="t('nuxtUiMongocamp.aggregation.pageSize')"
              @update:model-value="onPageSizeChange"
            />
            <UPagination
              :page="page"
              :total="result.total"
              :items-per-page="rowsPerPage"
              @update:page="onPageChange"
            />
          </div>
        </div>

        <MongocampAggregationChart
          v-if="resultView === 'chart'"
          :rows="result.rows"
        />
        <UTable
          v-else
          data-mongocamp-part="table"
          :data="result.rows"
          :columns="tableColumns"
          :loading="running"
        >
          <template #empty>
            <MongocampEmptyState :title="t('nuxtUiMongocamp.aggregation.noResults')" />
          </template>
        </UTable>
      </template>
    </template>
  </div>
</template>
