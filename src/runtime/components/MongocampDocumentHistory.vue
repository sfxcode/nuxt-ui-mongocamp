<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from '#imports'
import { useMongocampUi } from '../composables/useMongocampUi'
import { useMongocampHistory } from '../composables/useMongocampHistory'
import type { HistoryRow } from '../utils/auditEntry'
import MongocampHistoryEntries from './MongocampHistoryEntries.vue'

// Who changed one document of an audited collection (server 2.3), when, and what: a drawer with the newest records first
// and "Load older". Nothing is asked before it opens; a request for another document (or a closed drawer) is aborted.
const props = withDefaults(defineProps<{
  collection: string
  documentId: string
  /** Records per request. */
  pageSize?: number
}>(), {
  pageSize: 20,
})

const open = defineModel<boolean>('open', { default: false })

const { t } = useI18n()
const ui = useMongocampUi()
const { documentHistory } = useMongocampHistory()

const rows = ref<HistoryRow[]>([])
const total = ref(0)
const audited = ref(true)
const loading = ref(false)
const error = ref<unknown>(null)
let page = 0
let run: AbortController | undefined

const hasMore = computed(() => rows.value.length < total.value)

async function load(next: boolean) {
  run?.abort()
  const controller = new AbortController()
  run = controller
  loading.value = true
  error.value = null
  const wanted = next ? page + 1 : 1
  try {
    const result = await documentHistory(props.collection, props.documentId, { page: wanted, rowsPerPage: props.pageSize, signal: controller.signal })
    if (run !== controller) return
    rows.value = next ? [...rows.value, ...result.rows] : result.rows
    total.value = result.total
    audited.value = result.audited
    page = wanted
  }
  catch (e) {
    if (run === controller) error.value = e
  }
  finally {
    if (run === controller) loading.value = false
  }
}

function reset() {
  run?.abort()
  run = undefined
  rows.value = []
  total.value = 0
  audited.value = true
  error.value = null
  loading.value = false
  page = 0
}

watch([open, () => props.collection, () => props.documentId], ([isOpen]) => {
  reset()
  if (isOpen && props.documentId) void load(false)
}, { immediate: true })
</script>

<template>
  <USlideover
    v-model:open="open"
    :title="t('nuxtUiMongocamp.history.documentTitle')"
    :description="documentId"
    :ui="{ content: 'mongocamp-document-history ' + ui.modal.md }"
  >
    <template #body>
      <MongocampErrorAlert
        v-if="error"
        :error="error"
        :title="t('nuxtUiMongocamp.history.loadFailed')"
        data-mongocamp-part="error"
        @retry="load(false)"
      />
      <USkeleton
        v-else-if="loading && rows.length === 0"
        class="h-24 w-full"
      />
      <MongocampEmptyState
        v-else-if="rows.length === 0"
        icon="i-lucide-history"
        :title="audited ? t('nuxtUiMongocamp.history.empty') : t('nuxtUiMongocamp.history.notAudited')"
        data-mongocamp-part="empty"
      />
      <template v-else>
        <MongocampHistoryEntries :rows="rows" />
        <div
          v-if="hasMore"
          class="mt-3 flex justify-center"
        >
          <UButton
            :label="t('nuxtUiMongocamp.history.loadOlder')"
            icon="i-lucide-chevrons-down"
            v-bind="ui.secondaryAction"
            :loading="loading"
            data-test="history-load-older"
            @click="load(true)"
          />
        </div>
      </template>
    </template>
  </USlideover>
</template>
