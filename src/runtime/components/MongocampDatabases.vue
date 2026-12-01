<script setup lang='ts'>
import { computed, h, ref, resolveComponent } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import type { Column } from '@tanstack/vue-table'
import { useI18n, useMongocampSystem } from '#imports'
import { formatBytes } from '../utils/formatBytes'
import { shortenLabel } from '../utils/chartData'
import { useMongocampAdminGate } from '../composables/useMongocampAdminGate'
import { useMongocampUi } from '../composables/useMongocampUi'

interface DatabaseRow {
  name: string
  sizeKb: number
  empty: boolean
  collectionCount: number
}

defineProps<{
  // hide the component's own heading, e.g. when the page around it already shows a title
  hideHeading?: boolean
  // hide the component's own reload button, e.g. when the page calls the exposed `refresh()` from its own header
  hideRefresh?: boolean
}>()

const { t } = useI18n()
const ui = useMongocampUi()
const { getDatabaseInfos, listCollectionsByDatabase } = useMongocampSystem()

const databases = ref<DatabaseRow[]>([])
const chartRows = computed(() => [...databases.value].sort((a, b) => b.sizeKb - a.sizeKb).map(d => ({ name: shortenLabel(d.name), size: d.sizeKb * 1024 })))
const loading = ref(false)
const sorting = ref<{ id: string, desc: boolean }[]>([])
const loadError = ref<unknown>(null)

const { blocked, message } = useMongocampAdminGate()
async function fetchDatabases() {
  loading.value = true
  loadError.value = null
  try {
    const infos = await getDatabaseInfos()
    const rows = await Promise.all(
      infos.map(async (info) => {
        const collections = await listCollectionsByDatabase(info.name)
        return {
          name: info.name,
          sizeKb: Math.round(info.sizeOnDisk / 1024),
          empty: info.empty,
          collectionCount: collections.length,
        }
      }),
    )
    databases.value = rows
  }
  catch (e) {
    loadError.value = e
    databases.value = []
  }
  finally {
    loading.value = false
  }
}

const UBadge = resolveComponent('UBadge')
const UButton = resolveComponent('UButton')

function sortHeader(column: Column<DatabaseRow>, label: string) {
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

const columns = computed<TableColumn<DatabaseRow>[]>(() => [
  {
    accessorKey: 'name',
    header: ({ column }) => sortHeader(column, t('nuxtUiMongocamp.databases.columnDatabase')),
  },
  {
    accessorKey: 'sizeKb',
    header: ({ column }) => sortHeader(column, t('nuxtUiMongocamp.databases.columnSize')),
  },
  {
    accessorKey: 'collectionCount',
    header: t('nuxtUiMongocamp.databases.columnCollections'),
    cell: ({ row }) => h(UBadge, { label: String(row.original.collectionCount), color: 'primary', variant: ui.value.badge.variant }),
  },
  {
    accessorKey: 'empty',
    header: t('nuxtUiMongocamp.databases.columnEmpty'),
    cell: ({ row }) =>
      row.original.empty
        ? h(UBadge, { label: t('nuxtUiMongocamp.databases.emptyBadge'), color: 'neutral', variant: ui.value.badge.variant })
        : h('span', { class: 'text-dimmed' }, '—'),
  },
])

if (!blocked.value) fetchDatabases()

defineExpose({ refresh: fetchDatabases })
</script>

<template>
  <MongocampEmptyState
    v-if="blocked"
    class="mongocamp-databases"
    icon="i-lucide-shield-alert"
    :title="message"
    data-test="admin-only"
  />
  <div
    v-else
    class="mongocamp-databases flex flex-col gap-4"
  >
    <div
      data-mongocamp-part="toolbar"
      class="flex items-center justify-between gap-4"
    >
      <h2
        v-if="!hideHeading"
        data-mongocamp-part="heading"
        class="text-xl font-semibold"
      >
        {{ t('nuxtUiMongocamp.databases.heading') }}
      </h2>
      <UTooltip
        v-if="!hideRefresh"
        class="ml-auto"
        :text="t('nuxtUiMongocamp.common.refresh')"
      >
        <UButton
          icon="i-lucide-refresh-cw"
          v-bind="ui.toolbarButton"
          :loading="loading"
          :aria-label="t('nuxtUiMongocamp.common.refresh')"
          @click="fetchDatabases"
        />
      </UTooltip>
      <slot name="toolbar" />
    </div>

    <MongocampErrorAlert
      :error="loadError"
      :title="t('nuxtUiMongocamp.databases.loadFailedTitle')"
      @retry="fetchDatabases"
    />

    <details
      v-if="chartRows.length > 1"
      class="text-sm"
      data-testid="databases-chart"
    >
      <summary class="cursor-pointer text-dimmed">
        {{ t('nuxtUiMongocamp.databases.chartSummary') }}
      </summary>
      <MongocampChart
        class="mt-2"
        :data="chartRows"
        index="name"
        :categories="[{ key: 'size', label: t('nuxtUiMongocamp.databases.chartSize') }]"
        :format="formatBytes"
        :chart-label="t('nuxtUiMongocamp.databases.chartSize')"
        :chart-description="t('nuxtUiMongocamp.databases.chartDescription', { count: chartRows.length })"
      />
    </details>

    <UTable
      v-model:sorting="sorting"
      data-mongocamp-part="table"
      :data="databases"
      :columns="columns"
      :loading="loading"
    >
      <template #empty>
        <MongocampEmptyState
          v-if="!loadError"
          :title="t('nuxtUiMongocamp.empty.databases')"
        />
      </template>
    </UTable>
  </div>
</template>
