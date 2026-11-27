<script setup lang="ts">
import { computed, h, ref, resolveComponent, watch } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import { useI18n, useMongocampRoles, useMongocampSystem } from '#imports'
import type { ServerCluster, ServerPlugins } from '../composables/useMongocampSystem'
import { grantStatusHint, MASKED_VALUE } from '../utils/configRows'
import type { ConfigRow } from '../utils/configRows'
import { useMongocampUi } from '../composables/useMongocampUi'

const PAGE_SIZE = 10

const props = withDefaults(defineProps<{
  /** Hide the "Server settings" heading. */
  hideHeading?: boolean
  /** Hide the refresh button. */
  hideRefresh?: boolean
  /** Hide the plugins card (the plugins request is skipped too). */
  hidePlugins?: boolean
  /** Hide the cluster card (the cluster request is skipped too). */
  hideCluster?: boolean
  /** Hide the whole configuration section — search, note and table (the configuration request is skipped too). */
  hideConfigurations?: boolean
  /** Hide the configuration search box. */
  hideSearch?: boolean
  /** Hide the note that secret values are masked. */
  hideMaskedNote?: boolean
  /** Hide the hint that the server answers a missing grant with 401 (`AUTH_GRANT_DENIED_STATUS`). */
  hideGrantHint?: boolean
}>(), {
  hideHeading: false,
  hideRefresh: false,
  hidePlugins: false,
  hideCluster: false,
  hideConfigurations: false,
  hideSearch: false,
  hideMaskedNote: false,
  hideGrantHint: false,
})

const { t } = useI18n()
const ui = useMongocampUi()
const { getSettings, listConfigurations, getCluster } = useMongocampSystem()
const { isAdmin } = useMongocampRoles()

// Read-only on purpose: there is no way to change a setting or stop the server from here, and secret values
// arrive already masked (see utils/configRows.ts) — nothing here can show or search them.
const configurations = ref<ConfigRow[]>([])
const plugins = ref<ServerPlugins | null>(null)
const cluster = ref<ServerCluster | null>(null)
const loading = ref(false)
const loadError = ref<unknown>(null)
const search = ref('')
const showGrantHint = computed(() => grantStatusHint(configurations.value))
const page = ref(1)

async function fetchSettings() {
  if (!isAdmin.value) return
  loading.value = true
  loadError.value = null
  try {
    const [loadedPlugins, rows, loadedCluster] = await Promise.all([
      props.hidePlugins ? Promise.resolve(null) : getSettings(),
      props.hideConfigurations ? Promise.resolve([] as ConfigRow[]) : listConfigurations(),
      // optional context: a failing cluster endpoint must not take the settings page down
      props.hideCluster ? Promise.resolve(null) : getCluster().catch(() => null),
    ])
    plugins.value = loadedPlugins
    cluster.value = loadedCluster
    configurations.value = rows
  }
  catch (e: unknown) {
    loadError.value = e
    plugins.value = null
    cluster.value = null
    configurations.value = []
  }
  finally {
    loading.value = false
  }
}

const filteredRows = computed(() => {
  const needle = search.value.trim().toLowerCase()
  if (!needle) return configurations.value
  return configurations.value.filter(row =>
    [row.key, row.value, row.comment, row.configType].some(text => text.toLowerCase().includes(needle)),
  )
})

const pageRows = computed(() => filteredRows.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE))

// a new search or a reload may leave the current page past the end
watch(() => filteredRows.value.length, () => {
  page.value = 1
})

const UBadge = resolveComponent('UBadge')

const columns = computed<TableColumn<ConfigRow>[]>(() => [
  {
    accessorKey: 'key',
    header: t('nuxtUiMongocamp.settings.columnKey'),
    cell: ({ row }) => h('div', { class: 'flex flex-col' }, [
      h('span', { class: 'font-mono text-xs' }, row.original.key),
      row.original.comment ? h('span', { class: 'text-xs text-dimmed' }, row.original.comment) : null,
    ]),
  },
  {
    accessorKey: 'value',
    header: t('nuxtUiMongocamp.settings.columnValue'),
    cell: ({ row }) => row.original.masked
      ? h(UBadge, { label: MASKED_VALUE, color: 'neutral', variant: ui.value.badge.variant, title: t('nuxtUiMongocamp.settings.maskedHint') })
      : h('span', { class: 'font-mono text-xs break-all' }, row.original.value),
  },
  { accessorKey: 'configType', header: t('nuxtUiMongocamp.settings.columnType') },
  {
    accessorKey: 'needsRestart',
    header: t('nuxtUiMongocamp.settings.columnRestart'),
    cell: ({ row }) => row.original.needsRestart
      ? h(UBadge, { label: t('nuxtUiMongocamp.settings.restartNeeded'), color: 'warning', variant: ui.value.badge.variant })
      : h('span', { class: 'text-dimmed' }, '—'),
  },
])

const pluginGroups = computed(() => [
  { key: 'routes', label: t('nuxtUiMongocamp.settings.routesPlugins'), items: plugins.value?.routesPlugins ?? [] },
  { key: 'file', label: t('nuxtUiMongocamp.settings.filePlugins'), items: plugins.value?.filePlugins ?? [] },
  { key: 'ignored', label: t('nuxtUiMongocamp.settings.ignoredPlugins'), items: plugins.value?.ignoredPlugins ?? [] },
])

fetchSettings()

// Same page contract as the list components: a page can put the reload in its own header
defineExpose({ refresh: fetchSettings })
</script>

<template>
  <div class="mongocamp-settings flex flex-col gap-4">
    <div
      v-if="!hideHeading || (isAdmin && !hideRefresh) || $slots.toolbar"
      data-mongocamp-part="toolbar"
      class="flex items-center justify-between gap-4"
    >
      <h2
        v-if="!hideHeading"
        data-mongocamp-part="heading"
        class="text-xl font-semibold"
      >
        {{ t('nuxtUiMongocamp.settings.heading') }}
      </h2>
      <UTooltip
        v-if="isAdmin && !hideRefresh"
        class="ml-auto"
        :text="t('nuxtUiMongocamp.common.refresh')"
      >
        <UButton
          icon="i-lucide-refresh-cw"
          v-bind="ui.toolbarButton"
          :loading="loading"
          :aria-label="t('nuxtUiMongocamp.common.refresh')"
          @click="fetchSettings"
        />
      </UTooltip>
      <slot name="toolbar" />
    </div>

    <UAlert
      v-if="!isAdmin"
      color="neutral"
      :variant="ui.alert.variant"
      icon="i-lucide-lock"
      :description="t('nuxtUiMongocamp.settings.adminOnly')"
    />

    <template v-else>
      <MongocampErrorAlert
        :error="loadError"
        :title="t('nuxtUiMongocamp.settings.loadFailedTitle')"
        @retry="fetchSettings"
      />

      <UCard v-if="plugins && !hidePlugins">
        <template #header>
          <span class="font-semibold">{{ t('nuxtUiMongocamp.settings.pluginsHeading') }}</span>
        </template>
        <div class="grid gap-4 sm:grid-cols-3">
          <section
            v-for="group in pluginGroups"
            :key="group.key"
            class="flex flex-col gap-1"
          >
            <h3 class="text-sm font-semibold">
              {{ group.label }}
            </h3>
            <div
              v-if="group.items.length"
              class="flex flex-wrap gap-1"
            >
              <UBadge
                v-for="item in group.items"
                :key="item"
                :label="item"
                color="neutral"
                :variant="ui.badge.variant"
                size="sm"
              />
            </div>
            <p
              v-else
              class="text-sm text-dimmed"
            >
              {{ t('nuxtUiMongocamp.settings.noPlugins') }}
            </p>
          </section>
        </div>
      </UCard>

      <UCard v-if="cluster && !hideCluster">
        <template #header>
          <span class="font-semibold">{{ t('nuxtUiMongocamp.settings.clusterHeading') }}</span>
        </template>
        <ul class="flex flex-col gap-2">
          <li
            v-for="member in cluster.members"
            :key="member.name"
            class="flex flex-wrap items-center gap-2"
          >
            <span class="font-mono text-xs">{{ member.name }}</span>
            <UBadge
              v-if="member.coordinator"
              :label="t('nuxtUiMongocamp.settings.clusterCoordinator')"
              color="primary"
              :variant="ui.badge.variant"
              size="sm"
            />
            <UBadge
              v-if="member.siteMaster"
              :label="t('nuxtUiMongocamp.settings.clusterSiteMaster')"
              color="neutral"
              :variant="ui.badge.variant"
              size="sm"
            />
          </li>
        </ul>
      </UCard>

      <div
        v-if="!hideConfigurations && (!hideSearch || !hideMaskedNote)"
        class="flex flex-wrap items-center justify-between gap-2"
      >
        <UInput
          v-if="!hideSearch"
          v-model="search"
          icon="i-lucide-search"
          :placeholder="t('nuxtUiMongocamp.settings.searchPlaceholder')"
          :size="ui.controlSize"
          class="w-full max-w-xs"
        />
        <p
          v-if="!hideMaskedNote"
          class="text-xs text-dimmed"
        >
          {{ t('nuxtUiMongocamp.settings.maskedNote') }}
        </p>
      </div>

      <UAlert
        v-if="!hideConfigurations && !hideGrantHint && showGrantHint"
        color="info"
        :variant="ui.alert.variant"
        icon="i-lucide-info"
        :title="t('nuxtUiMongocamp.settings.grantHintTitle')"
        :description="t('nuxtUiMongocamp.settings.grantHint')"
        data-test="grant-hint"
      />

      <!-- Long values make it scroll sideways: focusable and named so a keyboard can scroll it too -->
      <UTable
        v-if="!hideConfigurations"
        data-mongocamp-part="table"
        :data="pageRows"
        :columns="columns"
        :loading="loading"
        tabindex="0"
        role="region"
        :aria-label="t('nuxtUiMongocamp.settings.configurationsLabel')"
      >
        <template #empty>
          <MongocampEmptyState :title="t('nuxtUiMongocamp.settings.empty')" />
        </template>
      </UTable>

      <div
        v-if="!hideConfigurations && filteredRows.length > PAGE_SIZE"
        class="flex justify-end"
      >
        <UPagination
          v-model:page="page"
          :total="filteredRows.length"
          :items-per-page="PAGE_SIZE"
        />
      </div>
    </template>
  </div>
</template>
