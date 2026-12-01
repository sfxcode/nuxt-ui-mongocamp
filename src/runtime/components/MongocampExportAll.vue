<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n, useMongocampError } from '#imports'
import { useMongocampExportAll } from '../composables/useMongocampExportAll'
import type { ExportResult } from '../composables/useMongocampExportAll'
import { formatBytes } from '../utils/formatBytes'
import type { ExportFormat } from '../utils/exportDocuments'
import { useMongocampUi } from '../composables/useMongocampUi'
import { useMongocampLimits } from '../composables/useMongocampLimits'
import { caseInsensitiveFlag } from '../utils/caseInsensitive'

// Exports every document of a collection — or every one a filter matches — as JSON, NDJSON or CSV, not only the page on
// screen. The server streams the file (no document cap). A dialog without trigger: the parent owns `v-model:open`. It shows
// the bytes received and can be cancelled (then nothing is downloaded); a file the server cut short says so.
const props = defineProps<{
  collection: string
  // Lucene filter, sort and fields of the list the user is looking at
  filter?: string
  // match the case of the filter's wildcards (default: ignore case — `filterCaseInsensitive` is sent, server 2.0)
  matchCase?: boolean
  sort?: string[]
  projection?: string[]
  // how many documents match, when the parent knows (shown before the export starts)
  total?: number
  // server 2.3, a soft-delete collection: the deleted documents are part of the list, so of the export too
  withDeleted?: boolean
  // server 2.4: the references the list expands; JSON and NDJSON can carry them (CSV cannot)
  expand?: string[]
}>()

const isOpen = defineModel<boolean>('open', { default: false })

const { t } = useI18n()
const ui = useMongocampUi()
const { describeServerError } = useMongocampError()
const { exportCollection } = useMongocampExportAll()

type Step = 'form' | 'running' | 'done'
const step = ref<Step>('form')
const format = ref<ExportFormat>('json')
// canonical keeps every number type on a re-import (Int32 stays Int32); relaxed files are smaller and easier to read
const exactTypes = ref(false)
// server 2.4: on by default when the list expands references — the file then shows what the table shows
const expandReferences = ref(true)
const progress = ref({ bytes: 0, lines: 0 })
const result = ref<ExportResult | null>(null)
const cancelled = ref(false)
const errorText = ref('')
let controller: AbortController | undefined

// server 2.6: EXPORT_MAX_DOCUMENTS is known before the export — say so when it cuts what matches
const { limits, load: loadLimits } = useMongocampLimits()
const exportLimit = computed(() => {
  const max = limits.value.exportMaxDocuments
  return max !== undefined && (props.total === undefined || props.total > max) ? max : undefined
})

watch(isOpen, (open) => {
  if (!open) {
    controller?.abort()
    return
  }
  void loadLimits()
  step.value = 'form'
  result.value = null
  cancelled.value = false
  errorText.value = ''
})

const formatItems = computed(() => [
  { label: t('nuxtUiMongocamp.exportAll.formatJson'), value: 'json' },
  { label: t('nuxtUiMongocamp.exportAll.formatNdjson'), value: 'ndjson' },
  { label: t('nuxtUiMongocamp.exportAll.formatCsv'), value: 'csv' },
])
const received = computed(() => formatBytes(progress.value.bytes))

async function start() {
  errorText.value = ''
  cancelled.value = false
  result.value = null
  step.value = 'running'
  progress.value = { bytes: 0, lines: 0 }
  const run = new AbortController()
  controller = run
  try {
    result.value = await exportCollection({
      collection: props.collection,
      format: format.value,
      extendedJson: exactTypes.value ? 'canonical' : 'relaxed',
      filter: props.filter,
      filterCaseInsensitive: caseInsensitiveFlag(props.filter, props.matchCase),
      sort: props.sort?.length ? props.sort : undefined,
      projection: props.projection?.length ? props.projection : undefined,
      expected: props.total,
      withDeleted: props.withDeleted,
      expand: expandReferences.value && format.value !== 'csv' ? props.expand : undefined,
      signal: run.signal,
      onProgress: (p) => {
        progress.value = p
      },
    })
    step.value = 'done'
  }
  catch (e: unknown) {
    if (!isOpen.value) return
    if ((e as { name?: string } | null)?.name === 'AbortError') cancelled.value = true
    else errorText.value = (await describeServerError(e, 'nuxtUiMongocamp.exportAll.failed')).message
    step.value = 'done'
  }
  finally {
    if (controller === run) controller = undefined
  }
}

function cancel() {
  controller?.abort()
}
</script>

<template>
  <UModal
    v-model:open="isOpen"
    :title="t('nuxtUiMongocamp.exportAll.title')"
    :ui="{ content: 'mongocamp-export-all', footer: ui.modal.footer }"
  >
    <template #body>
      <div
        v-if="step === 'form'"
        class="flex flex-col gap-4"
      >
        <p class="text-sm text-dimmed">
          {{ t('nuxtUiMongocamp.exportAll.intro') }}
        </p>
        <p
          class="text-sm"
          data-test="export-scope"
        >
          {{ filter ? t('nuxtUiMongocamp.exportAll.scopeFiltered', { collection }) : t('nuxtUiMongocamp.exportAll.scopeAll', { collection }) }}
          <template v-if="total !== undefined">
            ({{ t('nuxtUiMongocamp.exportAll.count', { count: total }, total) }})
          </template>
        </p>
        <p
          v-if="exportLimit !== undefined"
          class="text-sm text-warning"
          data-test="export-limit"
        >
          {{ t('nuxtUiMongocamp.exportAll.limitNote', { max: exportLimit }) }}
        </p>
        <UFormField :label="t('nuxtUiMongocamp.exportAll.formatLabel')">
          <USelect
            v-model="format"
            :items="formatItems"
            class="w-full"
            :aria-label="t('nuxtUiMongocamp.exportAll.formatLabel')"
          />
        </UFormField>
        <UCheckbox
          v-if="format !== 'csv'"
          v-model="exactTypes"
          data-testid="export-exact-types"
          :label="t('nuxtUiMongocamp.exportAll.exactTypes')"
          :description="t('nuxtUiMongocamp.exportAll.exactTypesHint')"
        />
        <template v-if="expand?.length">
          <UCheckbox
            v-if="format !== 'csv'"
            v-model="expandReferences"
            data-test="export-expand"
            :label="t('nuxtUiMongocamp.exportAll.expand', { fields: expand.join(', ') })"
            :description="t('nuxtUiMongocamp.exportAll.expandHint')"
          />
          <p
            v-else
            class="text-xs text-muted"
            data-test="export-expand-csv"
          >
            {{ t('nuxtUiMongocamp.exportAll.expandCsv') }}
          </p>
        </template>
        <p class="text-xs text-dimmed">
          {{ t('nuxtUiMongocamp.exportAll.streamNote') }}
        </p>
      </div>

      <div
        v-else-if="step === 'running'"
        class="flex flex-col gap-2"
        role="status"
        data-test="export-progress"
      >
        <UProgress />
        <span class="text-sm text-dimmed">{{ t('nuxtUiMongocamp.exportAll.receiving', { size: received }) }}</span>
      </div>

      <div
        v-else
        class="flex flex-col gap-3"
        data-test="export-result"
      >
        <p
          v-if="cancelled"
          class="text-sm"
        >
          {{ t('nuxtUiMongocamp.exportAll.cancelled') }}
        </p>
        <p
          v-else-if="errorText"
          class="text-sm text-error"
          role="alert"
        >
          {{ errorText }}
        </p>
        <template v-else-if="result">
          <UAlert
            v-if="result.incomplete"
            color="warning"
            :variant="ui.alert.variant"
            icon="i-lucide-circle-alert"
            :title="t('nuxtUiMongocamp.exportAll.incomplete', { file: result.filename })"
            data-test="export-incomplete"
          />
          <UAlert
            v-else-if="result.capped"
            color="warning"
            :variant="ui.alert.variant"
            icon="i-lucide-circle-alert"
            :title="total !== undefined ? t('nuxtUiMongocamp.exportAll.capped', { count: result.documents ?? 0, total, file: result.filename }) : t('nuxtUiMongocamp.exportAll.cappedAtLimit', { count: result.documents ?? 0, file: result.filename })"
            :description="t('nuxtUiMongocamp.exportAll.cappedHint')"
            data-test="export-capped"
          />
          <UAlert
            v-else
            color="success"
            :variant="ui.alert.variant"
            icon="i-lucide-circle-check"
            :title="result.documents === undefined ? t('nuxtUiMongocamp.exportAll.doneSize', { size: formatBytes(result.bytes), file: result.filename }) : t('nuxtUiMongocamp.exportAll.done', { count: result.documents, file: result.filename }, result.documents)"
          />
        </template>
      </div>
    </template>

    <template #footer>
      <UButton
        v-if="step === 'running'"
        :label="t('nuxtUiMongocamp.exportAll.stop')"
        color="neutral"
        variant="soft"
        @click="cancel"
      />
      <template v-else-if="step === 'done'">
        <UButton
          :label="t('nuxtUiMongocamp.exportAll.close')"
          v-bind="ui.dialogCancel"
          @click="isOpen = false"
        />
      </template>
      <template v-else>
        <UButton
          :label="t('nuxtUiMongocamp.common.cancel')"
          v-bind="ui.dialogCancel"
          @click="isOpen = false"
        />
        <UButton
          :label="t('nuxtUiMongocamp.exportAll.start')"
          icon="i-lucide-download"
          @click="start"
        />
      </template>
    </template>
  </UModal>
</template>
