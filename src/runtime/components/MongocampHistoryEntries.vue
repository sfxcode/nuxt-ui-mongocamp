<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from '#imports'
import { useMongocampUi } from '../composables/useMongocampUi'
import { changedPaths } from '../utils/auditEntry'
import type { HistoryRow } from '../utils/auditEntry'
import MongocampDocumentCompare from './MongocampDocumentCompare.vue'

// Audit records (server 2.3), newest first: operation, user, time, the changed fields; a record opens into a compare of the
// document before and after the write. Presentational — `MongocampDocumentHistory` and `MongocampCollectionHistory` load
// the records.
const props = withDefaults(defineProps<{
  rows: HistoryRow[]
  /** Shows each record's document id (a collection's history); `select-document` is emitted when it is clicked. */
  showDocument?: boolean
  /**
   * Server 2.11: offers **Restore this version** (the state after the write) and **Restore the state before** per opened
   * record; `restore` is emitted — the parent confirms and writes (write grant).
   */
  canRestore?: boolean
  /** The record being restored (its buttons show a spinner). */
  restoringId?: string
}>(), {
  showDocument: false,
  canRestore: false,
  restoringId: undefined,
})

const emit = defineEmits<{ selectDocument: [documentId: string], restore: [request: { row: HistoryRow, state: 'after' | 'before' }] }>()

const { t, locale } = useI18n()
const ui = useMongocampUi()

const OPERATION_COLORS = {
  insert: 'success',
  replace: 'info',
  update: 'info',
  delete: 'error',
  softDelete: 'warning',
  restore: 'primary',
  publish: 'success',
  unpublish: 'warning',
  discardDraft: 'neutral',
  other: 'neutral',
} as const

const open = ref<Set<string>>(new Set())
// per record: the compare shows only the changed fields until the user asks for all
const onlyDifferences = ref<Record<string, boolean>>({})

function setOnlyDifferences(id: string, value: boolean) {
  onlyDifferences.value = { ...onlyDifferences.value, [id]: value }
}

function toggle(id: string) {
  const next = new Set(open.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  open.value = next
}

// server 2.11: a restore names the record it came from — shown by its time when it is in the list, and opened on click
function restoredFromText(id: string): string {
  const source = props.rows.find(row => row.id === id)
  return source ? time(source.at) : id
}

function showRecord(id: string) {
  if (!props.rows.some(row => row.id === id)) return
  open.value = new Set(open.value).add(id)
  document.getElementById(`history-entry-${id}`)?.scrollIntoView({ block: 'nearest' })
}

function time(at: Date | null): string {
  return at ? at.toLocaleString(locale.value) : t('nuxtUiMongocamp.history.unknownTime')
}

function changeText(row: HistoryRow): string {
  if (row.summary) return t('nuxtUiMongocamp.history.summary')
  const paths = changedPaths(row)
  return paths.length > 0 ? paths.join(', ') : ''
}
</script>

<template>
  <ol
    class="mongocamp-history-entries flex flex-col divide-y divide-default"
    data-mongocamp-part="table"
  >
    <li
      v-for="row in rows"
      :id="`history-entry-${row.id}`"
      :key="row.id"
      class="py-2"
      data-test="history-entry"
    >
      <div class="flex flex-wrap items-center gap-2">
        <UBadge
          :label="t(`nuxtUiMongocamp.history.operations.${row.operation}`)"
          :color="OPERATION_COLORS[row.operation]"
          :variant="ui.badge.variant"
          size="sm"
          data-test="history-operation"
        />
        <span class="text-sm font-medium">{{ row.user || t('nuxtUiMongocamp.history.unknownUser') }}</span>
        <span
          v-if="row.actedBy"
          class="text-sm text-muted"
          data-test="history-acted-by"
        >{{ t('nuxtUiMongocamp.history.actedBy', { admin: row.actedBy }) }}</span>
        <time
          class="text-sm text-muted tabular-nums"
          :datetime="row.at?.toISOString()"
        >{{ time(row.at) }}</time>
        <UButton
          v-if="showDocument && row.documentId"
          :label="row.documentId"
          v-bind="ui.compactButton"
          class="font-mono"
          data-test="history-document"
          @click="emit('selectDocument', row.documentId)"
        />
        <UButton
          v-if="row.restoredFrom"
          :label="t('nuxtUiMongocamp.history.restoredFrom', { record: restoredFromText(row.restoredFrom) })"
          v-bind="ui.compactButton"
          icon="i-lucide-corner-down-right"
          data-test="history-restored-from"
          @click="showRecord(row.restoredFrom)"
        />
        <UButton
          v-if="row.before || row.after || row.summary"
          :icon="open.has(row.id) ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
          :label="open.has(row.id) ? t('nuxtUiMongocamp.history.hideChanges') : t('nuxtUiMongocamp.history.showChanges')"
          v-bind="ui.compactButton"
          class="ms-auto"
          :aria-expanded="open.has(row.id)"
          data-test="history-toggle"
          @click="toggle(row.id)"
        />
      </div>
      <p
        v-if="changeText(row)"
        class="mt-1 text-xs text-muted break-all"
      >
        {{ changeText(row) }}
      </p>
      <div
        v-if="open.has(row.id)"
        class="mt-2"
        data-test="history-details"
      >
        <pre
          v-if="row.summary"
          class="text-xs overflow-auto bg-muted rounded p-2"
        >{{ JSON.stringify(row.summary, null, 2) }}</pre>
        <MongocampDocumentCompare
          v-else
          :left="row.before ?? {}"
          :right="row.after ?? {}"
          :left-label="t('nuxtUiMongocamp.history.before')"
          :right-label="t('nuxtUiMongocamp.history.after')"
          :only-differences="onlyDifferences[row.id] ?? true"
          @update:only-differences="setOnlyDifferences(row.id, $event)"
        />
        <div
          v-if="canRestore && row.documentId && !row.summary && (row.after || row.before)"
          class="mt-2 flex flex-wrap justify-end gap-2"
        >
          <UButton
            v-if="row.before"
            :label="t('nuxtUiMongocamp.history.restoreBefore')"
            icon="i-lucide-undo-2"
            v-bind="ui.secondaryAction"
            :loading="restoringId === row.id"
            data-test="history-restore-before"
            @click="emit('restore', { row, state: 'before' })"
          />
          <UButton
            v-if="row.after"
            :label="t('nuxtUiMongocamp.history.restoreAfter')"
            icon="i-lucide-history"
            v-bind="ui.secondaryAction"
            :loading="restoringId === row.id"
            data-test="history-restore-after"
            @click="emit('restore', { row, state: 'after' })"
          />
        </div>
      </div>
    </li>
  </ol>
</template>
