<script setup lang="ts">
import { computed, h, onBeforeUnmount, ref, resolveComponent, watch } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import { useI18n, useToast } from '#imports'
import { useMongocampAdminGate } from '../composables/useMongocampAdminGate'
import { useMongocampAutoRefresh } from '../composables/useMongocampAutoRefresh'
import { useMongocampError } from '../composables/useMongocampError'
import { useMongocampQueue } from '../composables/useMongocampQueue'
import { useMongocampUi } from '../composables/useMongocampUi'
import { actionsColumn } from '../utils/actionsColumn'
import { QUEUE_STATES, queueActions, queueStateColor, type QueueRow, type QueueState } from '../utils/queue'
import { formatCount } from '../utils/serverInfo'
import MongocampEmptyState from './MongocampEmptyState.vue'
import MongocampErrorAlert from './MongocampErrorAlert.vue'

// The job queue of server 3.0, for administrators: one-off jobs with their state, attempts and last error. A job that used
// up its attempts stays `failed` (dead letter) until it is retried or deleted here. Done jobs are removed by the server
// after QUEUE_KEEP_DONE (7 days).
const props = withDefaults(defineProps<{
  hideHeading?: boolean
  hideRefresh?: boolean
  // seconds between background reloads (0 = off)
  autoRefresh?: number
  pageSize?: number
}>(), {
  hideHeading: false,
  hideRefresh: false,
  autoRefresh: 0,
  pageSize: 25,
})

const emit = defineEmits<{
  // a job was retried or deleted, and the list was reloaded
  changed: []
}>()

const { t, locale } = useI18n()
const ui = useMongocampUi()
const toast = useToast()
const { blocked, message } = useMongocampAdminGate()
const { list, retry, remove } = useMongocampQueue()
const { describeServerError } = useMongocampError()
const UBadge = resolveComponent('UBadge')
const UButton = resolveComponent('UButton')
const UTooltip = resolveComponent('UTooltip')

// Reka's select refuses an empty item value, so "all states" is a sentinel
const ALL = '__all__'
const stateFilter = ref<string>(ALL)
const nameFilter = ref('')
const page = ref(1)
const rows = ref<QueueRow[]>([])
const total = ref(0)
const loading = ref(false)
const loadError = ref<unknown>(null)
const busy = ref<string | null>(null)
const detail = ref<QueueRow | null>(null)
const toDelete = ref<QueueRow | null>(null)

const stateItems = computed(() => [
  { value: ALL, label: t('nuxtUiMongocamp.queue.allStates') },
  ...QUEUE_STATES.map(state => ({ value: state, label: t(`nuxtUiMongocamp.queue.state.${state}`) })),
])

let controller: AbortController | undefined

async function load(quiet = false) {
  if (blocked.value) return
  controller?.abort()
  const current = new AbortController()
  controller = current
  if (!quiet) loading.value = true
  try {
    const result = await list({
      state: stateFilter.value === ALL ? undefined : stateFilter.value as QueueState,
      name: nameFilter.value,
      page: page.value,
      rowsPerPage: props.pageSize,
      signal: current.signal,
    })
    if (current !== controller) return
    rows.value = result.rows
    total.value = result.total
    loadError.value = null
  }
  catch (e) {
    if (current !== controller) return
    // a background reload keeps the rows on screen
    if (quiet) throw e
    loadError.value = e
  }
  finally {
    if (current === controller) loading.value = false
  }
}

const refresh = () => load()

let nameTimer: ReturnType<typeof setTimeout> | undefined
watch(nameFilter, () => {
  clearTimeout(nameTimer)
  nameTimer = setTimeout(() => {
    page.value = 1
    void load()
  }, 300)
})
watch(stateFilter, () => {
  page.value = 1
  void load()
})
watch(page, () => void load())
onBeforeUnmount(() => {
  clearTimeout(nameTimer)
  controller?.abort()
})

const auto = useMongocampAutoRefresh(() => load(true), { intervalMs: () => props.autoRefresh * 1000 })
function syncAutoRefresh() {
  auto.stop()
  if (!blocked.value && props.autoRefresh > 0) auto.start()
}
watch(() => props.autoRefresh, syncAutoRefresh)
syncAutoRefresh()

async function doRetry(row: QueueRow) {
  if (busy.value) return
  busy.value = row.id
  try {
    const outcome = await retry(row.id)
    toast.add({ title: t(outcome === 'retried' ? 'nuxtUiMongocamp.queue.retried' : 'nuxtUiMongocamp.queue.gone', { name: row.name }), color: outcome === 'retried' ? 'success' : 'info' })
    await load()
    emit('changed')
  }
  catch (e) {
    toast.add({ title: t('nuxtUiMongocamp.queue.retryFailed'), description: (await describeServerError(e)).message, color: 'error' })
  }
  finally {
    busy.value = null
  }
}

async function confirmDelete() {
  const row = toDelete.value
  if (!row || busy.value) return
  busy.value = row.id
  try {
    const outcome = await remove(row.id)
    const titles = { removed: 'nuxtUiMongocamp.queue.deleted', gone: 'nuxtUiMongocamp.queue.gone', running: 'nuxtUiMongocamp.queue.stillRunning' } as const
    toast.add({ title: t(titles[outcome], { name: row.name }), color: outcome === 'removed' ? 'success' : 'info' })
    toDelete.value = null
    await load()
    emit('changed')
  }
  catch (e) {
    toast.add({ title: t('nuxtUiMongocamp.queue.deleteFailed'), description: (await describeServerError(e)).message, color: 'error' })
  }
  finally {
    busy.value = null
  }
}

const time = (ms: number) => (ms ? new Date(ms).toLocaleString(locale.value) : '—')

function iconButton(icon: string, label: string, onClick: () => void, options: { color?: string, loading?: boolean, test: string }) {
  return h(UTooltip, { text: label }, () => h(UButton, {
    icon,
    ...ui.value.iconButton,
    ...(options.color ? { color: options.color } : {}),
    'aria-label': label,
    'loading': options.loading,
    'disabled': busy.value !== null && !options.loading,
    'data-test': options.test,
    onClick,
  }))
}

const columns = computed<TableColumn<QueueRow>[]>(() => [
  {
    id: 'name',
    header: t('nuxtUiMongocamp.queue.columnName'),
    cell: ({ row }) => h('div', { class: 'flex flex-col' }, [
      h('span', { class: 'font-medium' }, row.original.name),
      row.original.key ? h('span', { class: 'text-xs text-muted font-mono' }, row.original.key) : null,
    ]),
  },
  {
    id: 'state',
    header: t('nuxtUiMongocamp.queue.columnState'),
    cell: ({ row }) => h(UBadge, {
      'label': t(`nuxtUiMongocamp.queue.state.${row.original.state}`, row.original.state),
      'color': queueStateColor(row.original.state),
      ...ui.value.badge,
      'data-test': 'queue-state',
    }),
  },
  {
    id: 'attempts',
    header: t('nuxtUiMongocamp.queue.columnAttempts'),
    cell: ({ row }) => h('span', { class: 'tabular-nums' }, `${formatCount(row.original.attempts)} / ${formatCount(row.original.maxAttempts)}`),
  },
  {
    id: 'time',
    header: t('nuxtUiMongocamp.queue.columnTime'),
    cell: ({ row }) => h('span', { class: 'tabular-nums text-muted' }, row.original.finishedAt
      ? t('nuxtUiMongocamp.queue.finishedAt', { time: time(row.original.finishedAt) })
      : t('nuxtUiMongocamp.queue.runAt', { time: time(row.original.runAt) })),
  },
  {
    id: 'lastError',
    header: t('nuxtUiMongocamp.queue.columnLastError'),
    cell: ({ row }) => row.original.lastError
      // a done job keeps the error of an earlier attempt: red only while it is the reason the job failed
      ? h('span', { 'class': ['block max-w-xs truncate', row.original.state === 'failed' ? 'text-error' : 'text-muted'], 'title': row.original.lastError, 'data-test': 'queue-last-error' }, row.original.lastError)
      : h('span', { class: 'text-muted' }, '—'),
  },
  {
    ...actionsColumn(t('nuxtUiMongocamp.common.actions')),
    cell: ({ row }) => {
      const actions = queueActions(row.original)
      return h('div', { 'class': 'flex justify-end gap-1', 'data-mongocamp-part': 'row-actions' }, [
        iconButton('i-lucide-info', t('nuxtUiMongocamp.queue.details'), () => (detail.value = row.original), { test: 'queue-details' }),
        actions.retry ? iconButton('i-lucide-rotate-ccw', t('nuxtUiMongocamp.queue.retry'), () => void doRetry(row.original), { color: 'warning', loading: busy.value === row.original.id, test: 'queue-retry' }) : null,
        actions.remove ? iconButton('i-lucide-trash-2', t('nuxtUiMongocamp.queue.delete'), () => (toDelete.value = row.original), { color: 'error', test: 'queue-delete' }) : null,
      ])
    },
  },
])

const deleteOpen = computed({
  get: () => toDelete.value !== null,
  set: (open: boolean) => {
    if (!open && !busy.value) toDelete.value = null
  },
})
const detailOpen = computed({
  get: () => detail.value !== null,
  set: (open: boolean) => {
    if (!open) detail.value = null
  },
})

if (!blocked.value) void load()

defineExpose({ refresh })
</script>

<template>
  <MongocampEmptyState
    v-if="blocked"
    class="mongocamp-job-queue"
    icon="i-lucide-shield-alert"
    :title="message"
    data-test="admin-only"
  />
  <section
    v-else
    class="mongocamp-job-queue flex flex-col gap-3"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3
        v-if="!hideHeading"
        data-mongocamp-part="heading"
        class="font-semibold"
      >
        {{ t('nuxtUiMongocamp.queue.heading') }}
        <span
          v-if="total"
          class="text-muted font-normal tabular-nums"
        >({{ formatCount(total) }})</span>
      </h3>
      <div
        data-mongocamp-part="toolbar"
        class="ml-auto flex flex-wrap items-center gap-2"
      >
        <UInput
          v-model="nameFilter"
          icon="i-lucide-search"
          :size="ui.controlSize"
          :placeholder="t('nuxtUiMongocamp.queue.namePlaceholder')"
          :aria-label="t('nuxtUiMongocamp.queue.namePlaceholder')"
          class="w-44"
        />
        <USelect
          v-model="stateFilter"
          :items="stateItems"
          :size="ui.controlSize"
          :aria-label="t('nuxtUiMongocamp.queue.columnState')"
          class="w-40"
          data-test="queue-state-filter"
        />
        <UTooltip
          v-if="!hideRefresh"
          :text="t('nuxtUiMongocamp.common.refresh')"
        >
          <UButton
            icon="i-lucide-refresh-cw"
            v-bind="ui.toolbarButton"
            :loading="loading"
            :aria-label="t('nuxtUiMongocamp.common.refresh')"
            @click="refresh"
          />
        </UTooltip>
        <slot name="toolbar" />
      </div>
    </div>
    <p class="text-sm text-muted">
      {{ t('nuxtUiMongocamp.queue.hint') }}
    </p>
    <MongocampErrorAlert
      :error="loadError"
      @retry="refresh"
    />
    <UTable
      data-mongocamp-part="table"
      :data="rows"
      :columns="columns"
      :loading="loading"
    >
      <template #empty>
        <MongocampEmptyState
          v-if="!loadError"
          data-mongocamp-part="empty"
          icon="i-lucide-list-checks"
          :title="t('nuxtUiMongocamp.queue.empty')"
        />
      </template>
    </UTable>
    <div
      v-if="total > pageSize"
      class="flex justify-end"
    >
      <UPagination
        v-model:page="page"
        :total="total"
        :items-per-page="pageSize"
      />
    </div>

    <UModal
      v-model:open="deleteOpen"
      :title="t('nuxtUiMongocamp.queue.deleteTitle', { name: toDelete?.name ?? '' })"
      :dismissible="busy === null"
      :ui="{ footer: ui.modal.footer }"
    >
      <template #body>
        <p>{{ t('nuxtUiMongocamp.queue.confirmDelete', { name: toDelete?.name ?? '' }) }}</p>
      </template>
      <template #footer>
        <UButton
          :label="t('nuxtUiMongocamp.common.cancel')"
          v-bind="ui.dialogCancel"
          :disabled="busy !== null"
          @click="deleteOpen = false"
        />
        <UButton
          :label="t('nuxtUiMongocamp.common.delete')"
          v-bind="ui.dangerAction"
          :loading="busy !== null"
          data-test="queue-confirm-delete"
          @click="confirmDelete"
        />
      </template>
    </UModal>

    <USlideover
      v-model:open="detailOpen"
      :title="detail?.name ?? ''"
      :ui="{ content: ui.modal.md }"
    >
      <template #body>
        <div
          v-if="detail"
          class="flex flex-col gap-4 text-sm"
          data-test="queue-detail"
        >
          <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt class="text-muted">
              {{ t('nuxtUiMongocamp.queue.columnId') }}
            </dt>
            <dd class="font-mono text-xs">
              {{ detail.id }}
            </dd>
            <dt class="text-muted">
              {{ t('nuxtUiMongocamp.queue.created') }}
            </dt>
            <dd class="tabular-nums">
              {{ time(detail.createdAt) }}
            </dd>
            <dt class="text-muted">
              {{ t('nuxtUiMongocamp.queue.columnAttempts') }}
            </dt>
            <dd class="tabular-nums">
              {{ detail.attempts }} / {{ detail.maxAttempts }}
            </dd>
          </dl>
          <section
            v-if="detail.lastError"
            class="flex flex-col gap-1"
          >
            <h4 class="font-semibold">
              {{ t('nuxtUiMongocamp.queue.columnLastError') }}
            </h4>
            <pre class="whitespace-pre-wrap break-words rounded bg-muted p-2 text-xs text-error">{{ detail.lastError }}</pre>
          </section>
          <section class="flex flex-col gap-1">
            <h4 class="font-semibold">
              {{ t('nuxtUiMongocamp.queue.payload') }}
            </h4>
            <pre
              v-if="detail.payload"
              class="max-h-96 overflow-auto rounded bg-muted p-2 text-xs"
            >{{ detail.payload }}</pre>
            <p
              v-else
              class="text-muted"
            >
              —
            </p>
          </section>
        </div>
      </template>
    </USlideover>
  </section>
</template>
