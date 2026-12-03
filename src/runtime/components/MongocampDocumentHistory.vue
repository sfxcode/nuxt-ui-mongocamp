<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n, useToast } from '#imports'
import { useMongocampUi } from '../composables/useMongocampUi'
import { useMongocampHistory } from '../composables/useMongocampHistory'
import { useMongocampError } from '../composables/useMongocampError'
import { useMongocampDeclaration } from '../composables/useMongocampDeclaration'
import type { HistoryRow } from '../utils/auditEntry'
import MongocampHistoryEntries from './MongocampHistoryEntries.vue'

// Who changed one document of an audited collection (server 2.3), when, and what: a drawer with the newest records first
// and "Load older". Nothing is asked before it opens; a request for another document (or a closed drawer) is aborted.
const props = withDefaults(defineProps<{
  collection: string
  documentId: string
  /** Records per request. */
  pageSize?: number
  /**
   * Server 2.11: offer restoring a version from a record (the parent knows the write grant). After a restore the list
   * reloads and `restored` is emitted with the document id.
   */
  canRestore?: boolean
}>(), {
  pageSize: 20,
  canRestore: false,
})

const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ restored: [documentId: string] }>()

const { t } = useI18n()
const ui = useMongocampUi()
const { documentHistory, restoreVersion } = useMongocampHistory()
const { describeServerError } = useMongocampError()
const toast = useToast()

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

// ---- restore a version (server 2.11): confirmed here, written by the server through validation and the rules ----
const pendingRestore = ref<{ row: HistoryRow, state: 'after' | 'before' } | null>(null)
const restoreOpen = computed({
  get: () => pendingRestore.value !== null,
  set: (value: boolean) => {
    if (!value && !restoringId.value) pendingRestore.value = null
  },
})
const restoringId = ref<string | undefined>(undefined)
// a drafts collection (server 2.11): the restore of a published document is an edit — it waits in the working copy
const { declaration, load: loadDeclaration } = useMongocampDeclaration(() => props.collection)
const intoWorkingCopy = computed(() => Boolean(declaration.value?.drafts))
const restoreError = ref('')

function askRestore(request: { row: HistoryRow, state: 'after' | 'before' }) {
  restoreError.value = ''
  pendingRestore.value = request
}

async function confirmRestore() {
  const request = pendingRestore.value
  if (!request || restoringId.value) return
  restoringId.value = request.row.id
  restoreError.value = ''
  try {
    await restoreVersion(props.collection, props.documentId, request.row.id, request.state)
    pendingRestore.value = null
    toast.add({ title: t('nuxtUiMongocamp.history.restoredTitle'), ...(intoWorkingCopy.value ? { description: t('nuxtUiMongocamp.history.restoredDraftHint') } : {}), color: 'success' })
    emit('restored', props.documentId)
    await load(false)
  }
  catch (e) {
    restoreError.value = (await describeServerError(e)).message
  }
  finally {
    restoringId.value = undefined
  }
}

watch([open, () => props.collection, () => props.documentId], ([isOpen]) => {
  reset()
  if (isOpen && props.documentId) void load(false)
  if (isOpen && props.canRestore) void loadDeclaration()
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
        <MongocampHistoryEntries
          :rows="rows"
          :can-restore="canRestore"
          :restoring-id="restoringId"
          @restore="askRestore"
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
      <UModal
        v-if="canRestore"
        v-model:open="restoreOpen"
        :title="t('nuxtUiMongocamp.history.restoreTitle')"
        :ui="{ footer: ui.modal.footer }"
      >
        <template #body>
          <p data-test="history-restore-confirm">
            {{ pendingRestore?.state === 'before' ? t('nuxtUiMongocamp.history.restoreBeforeDescription') : t('nuxtUiMongocamp.history.restoreAfterDescription') }}
            <template v-if="intoWorkingCopy">
              {{ t('nuxtUiMongocamp.history.restoreDraftNote') }}
            </template>
          </p>
          <p
            v-if="restoreError"
            class="mt-2 text-sm text-error"
            data-test="history-restore-error"
          >
            {{ restoreError }}
          </p>
        </template>
        <template #footer>
          <UButton
            :label="t('nuxtUiMongocamp.common.cancel')"
            v-bind="ui.dialogCancel"
            :disabled="!!restoringId"
            @click="restoreOpen = false"
          />
          <UButton
            :label="t('nuxtUiMongocamp.history.restoreConfirm')"
            icon="i-lucide-history"
            v-bind="{ ...ui.secondaryAction, color: 'primary' }"
            :loading="!!restoringId"
            data-test="history-restore-confirm-button"
            @click="confirmRestore"
          />
        </template>
      </UModal>
    </template>
  </USlideover>
</template>
