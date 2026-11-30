<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from '#imports'
import { useMongocampUi } from '../composables/useMongocampUi'
import { useMongocampHistory } from '../composables/useMongocampHistory'
import type { HistoryRow } from '../utils/auditEntry'
import MongocampHistoryEntries from './MongocampHistoryEntries.vue'
import MongocampDocumentHistory from './MongocampDocumentHistory.vue'

// The recent writes of an audited collection (server 2.3), for administrators of the collection: collapsed until opened
// (nothing is asked before), newest first, an optional "since" day, "Load older". A refusal (403: no administrate grant)
// is a note, not an error banner. A record's document opens that document's own history.
const props = withDefaults(defineProps<{
  collection: string
  pageSize?: number
}>(), {
  pageSize: 20,
})

const { t } = useI18n()
const ui = useMongocampUi()
const { collectionHistory } = useMongocampHistory()

const expanded = ref(false)
const since = ref('')
const rows = ref<HistoryRow[]>([])
const total = ref(0)
const loading = ref(false)
const forbidden = ref(false)
const error = ref<unknown>(null)
let page = 0
let run: AbortController | undefined

const hasMore = computed(() => rows.value.length < total.value)
// a day from the date input, as the start of that day in UTC (the server reads `since` as an instant)
const sinceInstant = computed(() => (/^\d{4}-\d{2}-\d{2}$/.test(since.value) ? `${since.value}T00:00:00.000Z` : undefined))

async function load(next: boolean) {
  run?.abort()
  const controller = new AbortController()
  run = controller
  loading.value = true
  error.value = null
  forbidden.value = false
  const wanted = next ? page + 1 : 1
  try {
    const result = await collectionHistory(props.collection, { page: wanted, rowsPerPage: props.pageSize, since: sinceInstant.value, signal: controller.signal })
    if (run !== controller) return
    rows.value = next ? [...rows.value, ...result.rows] : result.rows
    total.value = result.total
    page = wanted
  }
  catch (e) {
    if (run !== controller) return
    if ((e as { response?: { status?: number } } | null)?.response?.status === 403) forbidden.value = true
    else error.value = e
  }
  finally {
    if (run === controller) loading.value = false
  }
}

function expand() {
  expanded.value = true
  void load(false)
}

watch(() => props.collection, () => {
  run?.abort()
  expanded.value = false
  since.value = ''
  rows.value = []
  total.value = 0
  page = 0
})
watch(sinceInstant, () => {
  if (expanded.value) void load(false)
})

const drawerOpen = ref(false)
const drawerDocumentId = ref('')

function openDocument(documentId: string) {
  drawerDocumentId.value = documentId
  drawerOpen.value = true
}
</script>

<template>
  <UCard class="mongocamp-collection-history">
    <template #header>
      <div
        class="flex flex-wrap items-center gap-2"
        data-mongocamp-part="heading"
      >
        <UIcon
          name="i-lucide-history"
          class="size-4 text-(--ui-primary)"
        />
        <span class="font-semibold">{{ t('nuxtUiMongocamp.history.collectionTitle') }}</span>
        <div
          v-if="expanded"
          class="ms-auto flex items-center gap-2"
          data-mongocamp-part="toolbar"
        >
          <UFormField
            :label="t('nuxtUiMongocamp.history.since')"
            orientation="horizontal"
          >
            <UInput
              v-model="since"
              type="date"
              :size="ui.controlSize"
              data-test="history-since"
            />
          </UFormField>
        </div>
        <UButton
          v-else
          :label="t('nuxtUiMongocamp.history.open')"
          icon="i-lucide-chevron-down"
          v-bind="ui.secondaryAction"
          class="ms-auto"
          data-test="history-open"
          @click="expand"
        />
      </div>
    </template>
    <template v-if="expanded">
      <p
        v-if="forbidden"
        class="text-sm text-muted"
        data-test="history-forbidden"
      >
        {{ t('nuxtUiMongocamp.history.forbidden') }}
      </p>
      <MongocampErrorAlert
        v-else-if="error"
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
        :title="t('nuxtUiMongocamp.history.empty')"
        data-mongocamp-part="empty"
      />
      <template v-else>
        <MongocampHistoryEntries
          :rows="rows"
          show-document
          @select-document="openDocument"
        />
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
    <MongocampDocumentHistory
      v-model:open="drawerOpen"
      :collection="collection"
      :document-id="drawerDocumentId"
    />
  </UCard>
</template>
