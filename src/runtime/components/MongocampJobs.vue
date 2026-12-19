<script setup lang='ts'>
import { computed, h, onMounted, reactive, ref, resolveComponent, watch } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import type { Column } from '@tanstack/vue-table'
import type { JobConfig, JobInformation } from '@sfxcode/nuxt-mongocamp-server'
import { useI18n, useMongocampError, useMongocampJobs, useToast } from '#imports'
import { useMongocampAutoRefresh } from '../composables/useMongocampAutoRefresh'
import { useMongocampAdminGate } from '../composables/useMongocampAdminGate'
import { actionsColumn } from '../utils/actionsColumn'
import { createListPagination } from '../utils/listPagination'
import { useMongocampUi } from '../composables/useMongocampUi'
import MongocampJobQueue from './MongocampJobQueue.vue'

const props = withDefaults(defineProps<{
  // reload the list every N seconds (at least 1; 0 = off). Pauses while the tab is hidden and slows down after failures.
  autoRefresh?: number
  // hide the component's own heading, e.g. when the page around it already shows a title
  hideHeading?: boolean
  // hide the component's own reload button, e.g. when the page calls the exposed `refresh()` from its own header
  hideRefresh?: boolean
  // server 3.0: leave out the Queue section (one-off jobs with retries, `MongocampJobQueue`)
  hideQueue?: boolean
}>(), {
  autoRefresh: 0,
  hideHeading: false,
})

const emit = defineEmits<{
  // a write went through and the list was reloaded
  changed: []
}>()

const { t } = useI18n()
const ui = useMongocampUi()
const { describeServerError } = useMongocampError()
const { listJobs, listPossibleJobs, registerJob, updateJob, executeJob, deleteJob } = useMongocampJobs()
const toast = useToast()

const jobs = ref<JobInformation[]>([])
const loading = ref(false)
const sorting = ref<{ id: string, desc: boolean }[]>([])
const { pagination, options: paginationOptions, page, paged, pageSize } = createListPagination(() => jobs.value.length)
const isAddModalOpen = ref(false)
const isEditModalOpen = ref(false)
const isDeleteModalOpen = ref(false)
const errorMessage = ref('')
const executingJobs = ref<Set<string>>(new Set())

function jobKey(group: string, name: string): string {
  return `${group}/${name}`
}

const loadError = ref<unknown>(null)

async function fetchJobs() {
  loading.value = true
  loadError.value = null
  try {
    jobs.value = await listJobs()
  }
  catch (e: unknown) {
    loadError.value = e
    jobs.value = []
  }
  finally {
    loading.value = false
  }
}

// a background reload keeps the list on screen when it fails — only an explicit load empties it
async function reloadQuietly() {
  try {
    jobs.value = await listJobs()
    loadError.value = null
  }
  catch (e: unknown) {
    loadError.value = e
    throw e
  }
}

const { blocked, message } = useMongocampAdminGate()
const auto = useMongocampAutoRefresh(reloadQuietly, { intervalMs: () => props.autoRefresh * 1000 })
function syncAutoRefresh() {
  auto.stop()
  if (!blocked.value && props.autoRefresh > 0) auto.start()
}
onMounted(syncAutoRefresh)
watch(() => props.autoRefresh, syncAutoRefresh)

const emptyJobConfig = (): JobConfig => ({ name: '', group: '', className: '', description: '', cronExpression: '', priority: 5 })

const newJob = ref<JobConfig>(emptyJobConfig())

const editJobOriginal = ref({ group: '', name: '' })
const editJobClassName = ref('')
const editJob = ref<Omit<JobConfig, 'className'>>({ name: '', group: '', description: '', cronExpression: '', priority: 5 })

function extractSelectValue(raw: unknown): string {
  if (typeof raw === 'object' && raw !== null) {
    const obj = raw as { value?: string, label?: string }
    return obj.value ?? obj.label ?? ''
  }
  return String(raw ?? '')
}

const addJobSchema = reactive([
  {
    $formkit: 'nuxtUIInput',
    name: 'name',
    label: t('nuxtUiMongocamp.jobs.name'),
    validation: 'required',
  },
  {
    $formkit: 'nuxtUIInput',
    name: 'group',
    label: t('nuxtUiMongocamp.jobs.group'),
    validation: 'required',
  },
  {
    $formkit: 'nuxtUISelectMenu',
    name: 'className',
    label: t('nuxtUiMongocamp.jobs.jobClass'),
    options: [] as string[],
    validation: 'required',
  },
  {
    $formkit: 'nuxtUIInput',
    name: 'description',
    label: t('nuxtUiMongocamp.jobs.description'),
  },
  {
    $formkit: 'nuxtUIInput',
    name: 'cronExpression',
    label: t('nuxtUiMongocamp.jobs.cronExpression'),
    help: t('nuxtUiMongocamp.jobs.cronExpressionHelp'),
    validation: 'required',
  },
  {
    $formkit: 'nuxtUIInputNumber',
    name: 'priority',
    label: t('nuxtUiMongocamp.jobs.priority'),
  },
])

const editJobSchema = reactive([
  {
    $formkit: 'nuxtUIInput',
    name: 'name',
    label: t('nuxtUiMongocamp.jobs.name'),
    validation: 'required',
  },
  {
    $formkit: 'nuxtUIInput',
    name: 'group',
    label: t('nuxtUiMongocamp.jobs.group'),
    validation: 'required',
  },
  {
    $formkit: 'nuxtUIInput',
    name: 'description',
    label: t('nuxtUiMongocamp.jobs.description'),
  },
  {
    $formkit: 'nuxtUIInput',
    name: 'cronExpression',
    label: t('nuxtUiMongocamp.jobs.cronExpression'),
    help: t('nuxtUiMongocamp.jobs.cronExpressionHelp'),
    validation: 'required',
  },
  {
    $formkit: 'nuxtUIInputNumber',
    name: 'priority',
    label: t('nuxtUiMongocamp.jobs.priority'),
  },
])

async function openAdd() {
  errorMessage.value = ''
  addJobSchema[2]!.options = await listPossibleJobs()
  newJob.value = emptyJobConfig()
  isAddModalOpen.value = true
}

async function handleAddJob() {
  errorMessage.value = ''
  try {
    const className = extractSelectValue(newJob.value.className)
    await registerJob({ ...newJob.value, className })
    isAddModalOpen.value = false
    await fetchJobs()
    emit('changed')
  }
  catch (e) {
    errorMessage.value = e instanceof Error ? e.message : t('nuxtUiMongocamp.jobs.errorAdd')
  }
}

function openEdit(job: JobInformation) {
  errorMessage.value = ''
  editJobOriginal.value = { group: job.group, name: job.name }
  editJobClassName.value = job.jobClassName
  editJob.value = {
    name: job.name,
    group: job.group,
    description: job.description ?? '',
    cronExpression: job.cronExpression,
    priority: job.priority,
  }
  isEditModalOpen.value = true
}

async function handleEditJob() {
  errorMessage.value = ''
  try {
    const jobConfig: JobConfig = { ...editJob.value, className: editJobClassName.value }
    await updateJob(editJobOriginal.value.group, editJobOriginal.value.name, jobConfig)
    isEditModalOpen.value = false
    await fetchJobs()
    emit('changed')
  }
  catch (e) {
    errorMessage.value = e instanceof Error ? e.message : t('nuxtUiMongocamp.jobs.errorEdit')
  }
}

const jobToDelete = ref({ group: '', name: '' })

const deleteError = ref('')
const deleting = ref(false)

function confirmDelete(group: string, name: string) {
  jobToDelete.value = { group, name }
  deleteError.value = ''
  isDeleteModalOpen.value = true
}

// A refused delete must not close the modal: it stays open with the reason so the user can try again or cancel.
async function handleDeleteJob() {
  deleting.value = true
  deleteError.value = ''
  try {
    await deleteJob(jobToDelete.value.group, jobToDelete.value.name)
    isDeleteModalOpen.value = false
    await fetchJobs()
    emit('changed')
  }
  catch (e: unknown) {
    deleteError.value = (await describeServerError(e, 'nuxtUiMongocamp.jobs.errorDelete')).message
  }
  finally {
    deleting.value = false
  }
}

async function handleExecuteJob(group: string, name: string) {
  const key = jobKey(group, name)
  executingJobs.value.add(key)
  try {
    await executeJob(group, name)
    toast.add({ title: t('nuxtUiMongocamp.jobs.executedTitle'), description: t('nuxtUiMongocamp.jobs.executedDescription', { name }), color: 'success' })
  }
  catch (e) {
    toast.add({ title: t('nuxtUiMongocamp.jobs.executionFailedTitle'), description: e instanceof Error ? e.message : t('nuxtUiMongocamp.jobs.executionFailedDescription', { name }), color: 'error' })
  }
  finally {
    executingJobs.value.delete(key)
  }
}

function formatFireTime(date?: Date | null): string {
  if (!date) return '—'
  return new Date(date).toLocaleString()
}

const UButton = resolveComponent('UButton')
const UTooltip = resolveComponent('UTooltip')

function withTooltip(text: string, node: ReturnType<typeof h>) {
  return h(UTooltip, { text }, { default: () => node })
}

function sortHeader(column: Column<JobInformation>, label: string) {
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

const columns = computed<TableColumn<JobInformation>[]>(() => [
  {
    accessorKey: 'name',
    header: ({ column }) => sortHeader(column, t('nuxtUiMongocamp.jobs.columnName')),
  },
  {
    accessorKey: 'group',
    header: ({ column }) => sortHeader(column, t('nuxtUiMongocamp.jobs.columnGroup')),
  },
  {
    accessorKey: 'cronExpression',
    header: t('nuxtUiMongocamp.jobs.columnCron'),
    cell: ({ row }) => h('span', { class: 'font-mono text-xs' }, row.original.cronExpression),
  },
  {
    accessorKey: 'nextScheduledFireTime',
    header: t('nuxtUiMongocamp.jobs.columnNextFireTime'),
    cell: ({ row }) => h('span', formatFireTime(row.original.nextScheduledFireTime)),
  },
  {
    accessorKey: 'priority',
    header: ({ column }) => sortHeader(column, t('nuxtUiMongocamp.jobs.columnPriority')),
  },
  {
    ...actionsColumn(t('nuxtUiMongocamp.common.actions')),
    cell: ({ row }) => {
      const key = jobKey(row.original.group, row.original.name)
      return h('div', { 'class': 'flex gap-1 justify-end', 'data-mongocamp-part': 'row-actions' }, [
        withTooltip(t('nuxtUiMongocamp.jobs.executeNowTooltip'), h(UButton, {
          'icon': 'i-lucide-play',
          ...ui.value.iconButton,
          'aria-label': t('nuxtUiMongocamp.jobs.executeNowTooltip'),
          'loading': executingJobs.value.has(key),
          'onClick': () => handleExecuteJob(row.original.group, row.original.name),
        })),
        withTooltip(t('nuxtUiMongocamp.jobs.editJobTooltip'), h(UButton, {
          'icon': 'i-lucide-pencil',
          ...ui.value.iconButton,
          'aria-label': t('nuxtUiMongocamp.jobs.editJobTooltip'),
          'onClick': () => openEdit(row.original),
        })),
        withTooltip(t('nuxtUiMongocamp.jobs.deleteJobTooltip'), h(UButton, {
          'icon': 'i-lucide-trash-2',
          ...ui.value.iconButton,
          'color': 'error',
          'aria-label': t('nuxtUiMongocamp.jobs.deleteJobTooltip'),
          'onClick': () => confirmDelete(row.original.group, row.original.name),
        })),
      ])
    },
  },
])

if (!blocked.value) fetchJobs()

// refresh() reloads the queue too
const queue = ref<InstanceType<typeof MongocampJobQueue> | null>(null)
async function refresh() {
  await Promise.all([fetchJobs(), queue.value?.refresh()])
}

defineExpose({ refresh })
</script>

<template>
  <MongocampEmptyState
    v-if="blocked"
    class="mongocamp-jobs"
    icon="i-lucide-shield-alert"
    :title="message"
    data-test="admin-only"
  />
  <div
    v-else
    class="mongocamp-jobs flex flex-col gap-4"
  >
    <div class="flex items-center justify-between gap-4">
      <h2
        v-if="!hideHeading"
        data-mongocamp-part="heading"
        class="text-xl font-semibold"
      >
        {{ t('nuxtUiMongocamp.jobs.heading') }}
      </h2>
      <div
        data-mongocamp-part="toolbar"
        class="ml-auto flex flex-wrap items-center justify-end gap-2"
      >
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
        <UButton
          icon="i-lucide-plus"
          :label="t('nuxtUiMongocamp.jobs.addJob')"
          @click="openAdd"
        />
      </div>
    </div>

    <MongocampErrorAlert
      :error="loadError"
      @retry="fetchJobs"
    />

    <UTable
      v-model:sorting="sorting"
      v-model:pagination="pagination"
      data-mongocamp-part="table"
      :pagination-options="paginationOptions"
      :data="jobs"
      :columns="columns"
      :loading="loading"
    >
      <template #empty>
        <MongocampEmptyState
          v-if="!loadError"
          :title="t('nuxtUiMongocamp.empty.jobs')"
        />
      </template>
    </UTable>
    <div
      v-if="paged"
      class="flex justify-end"
    >
      <UPagination
        v-model:page="page"
        :total="jobs.length"
        :items-per-page="pageSize"
      />
    </div>

    <MongocampJobQueue
      v-if="!hideQueue"
      ref="queue"
      class="mt-4"
      :auto-refresh="autoRefresh"
      @changed="emit('changed')"
    />

    <!-- Add Job Modal -->
    <UModal
      v-model:open="isAddModalOpen"
      :title="t('nuxtUiMongocamp.jobs.addJob')"
    >
      <template #body>
        <FUDataEdit
          :data="newJob"
          :schema="addJobSchema"
          :submit-label="t('nuxtUiMongocamp.jobs.addJob')"
          submit-icon="i-lucide-plus"
          @data-saved="handleAddJob"
        />
        <p
          v-if="errorMessage"
          class="mt-2 text-sm text-error-500"
        >
          {{ errorMessage }}
        </p>
      </template>
    </UModal>

    <!-- Edit Job Modal -->
    <UModal
      v-model:open="isEditModalOpen"
      :title="t('nuxtUiMongocamp.jobs.editJobTitle', { name: editJobOriginal.name })"
    >
      <template #body>
        <FUDataEdit
          :data="editJob"
          :schema="editJobSchema"
          :submit-label="t('nuxtUiMongocamp.common.saveChanges')"
          submit-icon="i-lucide-save"
          @data-saved="handleEditJob"
        />
        <p
          v-if="errorMessage"
          class="mt-2 text-sm text-error-500"
        >
          {{ errorMessage }}
        </p>
      </template>
    </UModal>

    <!-- Delete Confirmation Modal -->
    <UModal
      v-model:open="isDeleteModalOpen"
      :title="t('nuxtUiMongocamp.jobs.deleteJobTitle')"
      :ui="{ footer: ui.modal.footer }"
    >
      <template #body>
        <p>{{ t('nuxtUiMongocamp.jobs.confirmDelete', { name: jobToDelete.name }) }}</p>
        <UAlert
          v-if="deleteError"
          class="mt-3"
          color="error"
          :variant="ui.alert.variant"
          icon="i-lucide-circle-alert"
          :description="deleteError"
        />
      </template>
      <template #footer>
        <UButton
          :label="t('nuxtUiMongocamp.common.cancel')"
          v-bind="ui.dialogCancel"
          :disabled="deleting"
          @click="isDeleteModalOpen = false"
        />
        <UButton
          :label="t('nuxtUiMongocamp.common.delete')"
          v-bind="ui.dangerAction"
          icon="i-lucide-trash-2"
          :loading="deleting"
          @click="handleDeleteJob"
        />
      </template>
    </UModal>
  </div>
</template>
