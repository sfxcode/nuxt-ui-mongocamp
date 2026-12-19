<script setup lang="ts">
import { computed, h, ref, resolveComponent } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import { useI18n, useToast } from '#imports'
import { useMongocampAdminGate } from '../composables/useMongocampAdminGate'
import { useMongocampMaintenance } from '../composables/useMongocampMaintenance'
import { useMongocampError } from '../composables/useMongocampError'
import { useMongocampUi } from '../composables/useMongocampUi'
import { formatCount } from '../utils/serverInfo'
import { runnableCount } from '../utils/maintenance'
import type { BackupRow, MigrationRow, MigrationState } from '../utils/maintenance'
import MongocampEmptyState from './MongocampEmptyState.vue'
import MongocampErrorAlert from './MongocampErrorAlert.vue'

// Backups and migrations of the server (2.11), for administrators: the stored backups with **Back up now**, and the
// migrations with their state and **Run pending**. Restoring a backup is a server command, not offered here.
const props = withDefaults(defineProps<{
  hideHeading?: boolean
  hideRefresh?: boolean
}>(), {
  hideHeading: false,
  hideRefresh: false,
})

const emit = defineEmits<{
  // a backup was written or migrations ran, and the lists were reloaded
  changed: []
}>()

const { t, locale } = useI18n()
const ui = useMongocampUi()
const toast = useToast()
const { blocked, message } = useMongocampAdminGate()
const { listBackups, runBackup, listMigrations, runMigrations } = useMongocampMaintenance()
const { describeServerError } = useMongocampError()
const UBadge = resolveComponent('UBadge')
const UTooltip = resolveComponent('UTooltip')

const backups = ref<BackupRow[]>([])
const migrations = ref<MigrationRow[]>([])
const loading = ref(false)
const backupsError = ref<unknown>(null)
const migrationsError = ref<unknown>(null)
const backingUp = ref(false)
const migrating = ref(false)
const confirmRunOpen = ref(false)

const pending = computed(() => runnableCount(migrations.value))

async function refresh() {
  if (blocked.value) return
  loading.value = true
  const [backupList, migrationList] = await Promise.allSettled([listBackups(), listMigrations()])
  backupsError.value = backupList.status === 'rejected' ? backupList.reason : null
  migrationsError.value = migrationList.status === 'rejected' ? migrationList.reason : null
  if (backupList.status === 'fulfilled') backups.value = backupList.value
  if (migrationList.status === 'fulfilled') migrations.value = migrationList.value
  loading.value = false
}

async function backUpNow() {
  if (backingUp.value) return
  backingUp.value = true
  try {
    const outcome = await runBackup()
    if ('refused' in outcome) {
      toast.add({ title: t('nuxtUiMongocamp.maintenance.backupRunning'), color: 'info' })
      return
    }
    toast.add({ title: t('nuxtUiMongocamp.maintenance.backupDone'), color: 'success' })
    await refresh()
    emit('changed')
  }
  catch (e) {
    toast.add({ title: t('nuxtUiMongocamp.maintenance.backupFailed'), description: (await describeServerError(e)).message, color: 'error' })
  }
  finally {
    backingUp.value = false
  }
}

async function runPending() {
  confirmRunOpen.value = false
  if (migrating.value) return
  migrating.value = true
  try {
    const applied = await runMigrations()
    toast.add({ title: t('nuxtUiMongocamp.maintenance.migrationsDone', { count: applied.length }, applied.length), color: 'success' })
  }
  catch (e) {
    toast.add({ title: t('nuxtUiMongocamp.maintenance.migrationsFailed'), description: (await describeServerError(e)).message, color: 'error' })
  }
  finally {
    migrating.value = false
    await refresh()
    emit('changed')
  }
}

const time = (date: Date | null) => (date ? date.toLocaleString(locale.value) : '—')
const STATE_COLORS: Record<MigrationState, 'success' | 'warning' | 'error' | 'info' | 'neutral'> = {
  applied: 'success',
  pending: 'warning',
  failed: 'error',
  changed: 'info',
  other: 'neutral',
}

const backupColumns = computed<TableColumn<BackupRow>[]>(() => [
  { id: 'createdAt', header: t('nuxtUiMongocamp.maintenance.columnCreated'), cell: ({ row }) => h('span', { class: 'tabular-nums' }, time(row.original.createdAt)) },
  {
    id: 'collections',
    header: t('nuxtUiMongocamp.maintenance.columnCollections'),
    cell: ({ row }) => h(UTooltip, { text: row.original.names.join(', ') }, () => h('span', { class: 'tabular-nums' }, formatCount(row.original.collections))),
  },
  { id: 'documents', header: t('nuxtUiMongocamp.maintenance.columnDocuments'), cell: ({ row }) => h('span', { class: 'tabular-nums' }, formatCount(row.original.documents)) },
  { id: 'database', header: t('nuxtUiMongocamp.maintenance.columnDatabase'), cell: ({ row }) => h('span', row.original.database) },
  { id: 'id', header: t('nuxtUiMongocamp.maintenance.columnId'), cell: ({ row }) => h('span', { class: 'font-mono text-xs' }, row.original.id) },
])

const migrationColumns = computed<TableColumn<MigrationRow>[]>(() => [
  { id: 'id', header: t('nuxtUiMongocamp.maintenance.columnId'), cell: ({ row }) => h('span', { class: 'font-mono text-xs' }, row.original.id) },
  { id: 'description', header: t('nuxtUiMongocamp.maintenance.columnDescription'), cell: ({ row }) => h('span', row.original.description) },
  {
    id: 'checksum',
    header: t('nuxtUiMongocamp.maintenance.columnChecksum'),
    cell: ({ row }) => h('span', { 'class': 'font-mono text-xs text-muted', 'data-test': 'migration-checksum' }, row.original.checksum ?? '—'),
  },
  {
    id: 'state',
    header: t('nuxtUiMongocamp.maintenance.columnState'),
    cell: ({ row }) => h(UBadge, {
      'label': t(`nuxtUiMongocamp.maintenance.state.${row.original.state}`),
      'color': STATE_COLORS[row.original.state],
      ...ui.value.badge,
      'size': 'sm',
      'title': row.original.error,
      'data-test': 'migration-state',
    }),
  },
  {
    id: 'ran',
    header: t('nuxtUiMongocamp.maintenance.columnRan'),
    cell: ({ row }) => h('span', { class: 'tabular-nums text-muted' }, row.original.startedAt
      ? `${time(row.original.startedAt)}${row.original.durationMs !== undefined ? ` · ${formatCount(row.original.durationMs)} ms` : ''}`
      : '—'),
  },
])

if (!blocked.value) void refresh()

defineExpose({ refresh })
</script>

<template>
  <MongocampEmptyState
    v-if="blocked"
    class="mongocamp-maintenance"
    icon="i-lucide-shield-alert"
    :title="message"
    data-test="admin-only"
  />
  <div
    v-else
    class="mongocamp-maintenance flex flex-col gap-6"
  >
    <div class="flex items-center justify-between gap-4">
      <h2
        v-if="!hideHeading"
        data-mongocamp-part="heading"
        class="text-xl font-semibold"
      >
        {{ t('nuxtUiMongocamp.maintenance.heading') }}
      </h2>
      <div
        data-mongocamp-part="toolbar"
        class="ml-auto flex flex-wrap items-center justify-end gap-2"
      >
        <UTooltip
          v-if="!props.hideRefresh"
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

    <section
      class="flex flex-col gap-3"
      data-test="backups"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="font-semibold">
          {{ t('nuxtUiMongocamp.maintenance.backups') }}
        </h3>
        <UButton
          icon="i-lucide-database-backup"
          :label="t('nuxtUiMongocamp.maintenance.backUpNow')"
          :loading="backingUp"
          data-test="back-up-now"
          @click="backUpNow"
        />
      </div>
      <p class="text-sm text-muted">
        {{ t('nuxtUiMongocamp.maintenance.backupsHint') }}
      </p>
      <MongocampErrorAlert
        :error="backupsError"
        @retry="refresh"
      />
      <UTable
        data-mongocamp-part="table"
        :data="backups"
        :columns="backupColumns"
        :loading="loading"
      >
        <template #empty>
          <MongocampEmptyState
            v-if="!backupsError"
            data-mongocamp-part="empty"
            icon="i-lucide-archive"
            :title="t('nuxtUiMongocamp.maintenance.noBackups')"
          />
        </template>
      </UTable>
    </section>

    <section
      class="flex flex-col gap-3"
      data-test="migrations"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="font-semibold">
          {{ t('nuxtUiMongocamp.maintenance.migrations') }}
        </h3>
        <UButton
          icon="i-lucide-play"
          :label="t('nuxtUiMongocamp.maintenance.runPending', { count: pending }, pending)"
          :disabled="pending === 0"
          :loading="migrating"
          data-test="run-migrations"
          @click="confirmRunOpen = true"
        />
      </div>
      <MongocampErrorAlert
        :error="migrationsError"
        @retry="refresh"
      />
      <UTable
        data-mongocamp-part="table"
        :data="migrations"
        :columns="migrationColumns"
        :loading="loading"
      >
        <template #empty>
          <MongocampEmptyState
            v-if="!migrationsError"
            data-mongocamp-part="empty"
            icon="i-lucide-list-checks"
            :title="t('nuxtUiMongocamp.maintenance.noMigrations')"
          />
        </template>
      </UTable>
    </section>

    <UModal
      v-model:open="confirmRunOpen"
      :title="t('nuxtUiMongocamp.maintenance.runTitle')"
      :ui="{ footer: ui.modal.footer }"
    >
      <template #body>
        <p data-test="run-migrations-confirm">
          {{ t('nuxtUiMongocamp.maintenance.runDescription', { count: pending }, pending) }}
        </p>
      </template>
      <template #footer>
        <UButton
          :label="t('nuxtUiMongocamp.common.cancel')"
          v-bind="ui.dialogCancel"
          @click="confirmRunOpen = false"
        />
        <UButton
          icon="i-lucide-play"
          :label="t('nuxtUiMongocamp.maintenance.runConfirm')"
          v-bind="{ ...ui.secondaryAction, color: 'primary' }"
          data-test="run-migrations-confirm-button"
          @click="runPending"
        />
      </template>
    </UModal>
  </div>
</template>
