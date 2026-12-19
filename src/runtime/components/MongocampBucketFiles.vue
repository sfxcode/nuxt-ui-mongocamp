<script setup lang="ts">
import { computed, h, onBeforeUnmount, ref, resolveComponent, watch } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import type { Column } from '@tanstack/vue-table'
import type { FileInformation } from '@sfxcode/nuxt-mongocamp-server'
import { useI18n, useToast } from '#imports'
import useMongocampCollectionPaging from '../composables/useMongocampCollectionPaging'
import { useMongocampFiles } from '../composables/useMongocampFiles'
import { useMongocampFieldTypes } from '../composables/useMongocampFieldTypes'
import { useMongocampPermissions } from '../composables/useMongocampPermissions'
import { useMongocampLimits } from '../composables/useMongocampLimits'
import MongocampCollectionCharts from './MongocampCollectionCharts.vue'
import { useMongocampQuery } from '../composables/useMongocampQuery'
import { actionsColumn, actionsHeader } from '../utils/actionsColumn'
import { useButtonLabels } from '../utils/responsiveLabels'
import { parseMetadataJson, previewKind } from '../utils/filePreview'
import { useMongocampUi } from '../composables/useMongocampUi'
import { useMongocampPaths } from '../composables/useMongocampPaths'
import { bucketDeclarationOf } from '../utils/bucketInfo'
import { LINK_DURATIONS } from '../utils/fileLinks'
import { stopsAllVariants, variantFailure } from '../utils/imageVariants'
import type { VariantFailure } from '../utils/imageVariants'
import { readServerError } from '../utils/serverError'
import { useMongocampError } from '../composables/useMongocampError'
import MongocampConfirmByName from './MongocampConfirmByName.vue'
import type { BucketDeclarationInfo } from '../utils/bucketInfo'

const props = defineProps<{
  bucketName: string
  // hide the component's own reload button, e.g. when the page calls the exposed `refresh()` from its own header
  hideRefresh?: boolean
  // where a referencing collection's data page lives (falls back to the module option `paths.collections`)
  collectionsPath?: string
  // server 2.11: a preset of the declared bucket's image variants (`variants.presets`) — shows a thumbnail column (and the
  // preview asks it for images). The server does not announce presets, so the app names one it declared.
  thumbnailPreset?: string
  // server 2.11: a preset the preview asks for images (falls back to the original)
  previewPreset?: string
}>()

const emit = defineEmits<{
  // a write went through and the list was reloaded
  changed: []
}>()

const { t } = useI18n()
const ui = useMongocampUi()
const buttonLabels = useButtonLabels()
const { pagination, total } = useMongocampCollectionPaging()
const {
  listFiles,
  deleteFile,
  updateFileInformation,
  downloadFile,
  downloadingFileIds,
  uploadFiles,
  uploading,
  fileActionInFlight,
  getBucketInfo,
  createFileLink,
  revokeFileLinks,
  fetchFileBlob,
} = useMongocampFiles()
const { describeServerError } = useMongocampError()
const toast = useToast()
const paths = useMongocampPaths()

// Server 2.11: a declared bucket (`defineMongocampBucket`) and the file references of declared collections that point here.
// Its allowed types and variants are not answered (plan 38 phase 1) — a refused upload says why (415). Failure = no line.
const bucketDeclaration = ref<BucketDeclarationInfo | null>(null)
async function loadBucketDeclaration(bucket: string) {
  try {
    const info = bucketDeclarationOf(await getBucketInfo(bucket))
    if (bucket === props.bucketName) bucketDeclaration.value = info
  }
  catch {
    if (bucket === props.bucketName) bucketDeclaration.value = null
  }
}
// ---- signed links (server 2.11): a link to one file that works without signing in, until it expires or is revoked ----
const shareFile = ref<FileInformation | null>(null)
const shareOpen = computed({
  get: () => shareFile.value !== null,
  set: (open: boolean) => {
    if (!open) shareFile.value = null
  },
})
const shareDuration = ref<number>(LINK_DURATIONS[1])
const shareDurationItems = computed(() => LINK_DURATIONS.map(seconds => ({ label: t(`nuxtUiMongocamp.bucketFiles.linkDuration.${seconds}`), value: seconds })))
const sharing = ref(false)
const shareError = ref('')
const sharedLink = ref<{ url: string, expiresAt: Date } | null>(null)

function openShare(file: FileInformation) {
  shareError.value = ''
  sharedLink.value = null
  shareFile.value = file
}

async function createShareLink() {
  const file = shareFile.value
  if (!file || sharing.value) return
  sharing.value = true
  shareError.value = ''
  try {
    const link = await createFileLink(props.bucketName, file.id, { expiresIn: shareDuration.value })
    if (shareFile.value === file) sharedLink.value = { url: link.url, expiresAt: link.expiresAt }
  }
  catch (e) {
    shareError.value = (await describeServerError(e)).message
  }
  finally {
    sharing.value = false
  }
}

async function copyShareLink() {
  if (!sharedLink.value) return
  try {
    await navigator.clipboard.writeText(sharedLink.value.url)
    toast.add({ title: t('nuxtUiMongocamp.bucketFiles.linkCopied'), color: 'success' })
  }
  catch {
    // the link stays visible to copy by hand
  }
}

// every link issued before stops working (403) — confirmed by typing the bucket's name
const revokeOpen = ref(false)
async function revokeLinks() {
  await revokeFileLinks(props.bucketName)
  toast.add({ title: t('nuxtUiMongocamp.bucketFiles.linksRevoked'), color: 'success' })
}

// ---- thumbnails (server 2.11 image variants): the images on the page, asked once each with `preset`, as blob URLs ----
const thumbnails = ref<Map<string, string | null>>(new Map())
// why thumbnails are off for the whole bucket (`sharp` missing on the server, or no such preset): the column goes away
const thumbnailsStopped = ref<VariantFailure | null>(null)
const showsThumbnails = computed(() => Boolean(props.thumbnailPreset) && thumbnailsStopped.value === null)
let thumbnailRun = 0

function releaseThumbnails(keep: Set<string> = new Set()) {
  const next = new Map<string, string | null>()
  for (const [id, url] of thumbnails.value) {
    if (keep.has(id)) next.set(id, url)
    else if (url) URL.revokeObjectURL(url)
  }
  thumbnails.value = next
}

async function loadThumbnails(list: FileInformation[]) {
  const preset = props.thumbnailPreset
  const run = ++thumbnailRun
  releaseThumbnails(new Set(list.map(file => file.id)))
  if (!preset || thumbnailsStopped.value) return
  for (const file of list) {
    if (run !== thumbnailRun || thumbnailsStopped.value) return
    if (thumbnails.value.has(file.id) || previewKind(file.filename) !== 'image') continue
    try {
      const blob = await fetchFileBlob(props.bucketName, file.id, { preset })
      if (run !== thumbnailRun) return
      thumbnails.value = new Map(thumbnails.value).set(file.id, URL.createObjectURL(blob))
    }
    catch (e) {
      const failure = variantFailure(await readServerError(e))
      if (run !== thumbnailRun) return
      if (stopsAllVariants(failure)) {
        thumbnailsStopped.value = failure
        releaseThumbnails()
        return
      }
      thumbnails.value = new Map(thumbnails.value).set(file.id, null)
    }
  }
}

watch(() => [props.bucketName, props.thumbnailPreset], () => {
  thumbnailsStopped.value = null
  releaseThumbnails()
})
onBeforeUnmount(() => {
  thumbnailRun++
  releaseThumbnails()
})

const referencingLinks = computed(() => (bucketDeclaration.value?.referencedBy ?? []).map(ref => ({
  key: `${ref.collection}:${ref.field}`,
  label: `${ref.collection}.${ref.field}`,
  to: `${props.collectionsPath ?? paths.collections}/${encodeURIComponent(ref.collection)}/data`,
})))

const fileInputRef = ref<HTMLInputElement | null>(null)

// ---- distribution of the stored files: a collapsed chart over the bucket's `<name>.files` collection --------------------
// Nothing is requested until the section is opened. Hidden when the user may not read that collection (the server's answer
// from `GET /auth/permissions`, the profile's grants until it arrives).
const filesCollection = computed(() => `${props.bucketName}.files`)
const fieldTypes = useMongocampFieldTypes(() => filesCollection.value)
const { canRead, load: loadPermissions } = useMongocampPermissions()
const showDistribution = computed(() => canRead(filesCollection.value))
const distributionOpen = ref(false)
const distributionField = ref('')
const distributionFields = computed(() => fieldTypes.filterFields()
  .filter(f => f.type === 'string' || f.type === 'number' || f.type === 'date-time' || f.type === 'boolean')
  .map(f => f.key))
const distributionItems = computed(() => distributionFields.value.map(key => ({ label: key, value: key })))

// the type of file is the useful first look; the upload date when files carry no content type
function defaultDistributionField(fields: string[]): string {
  return ['contentType', 'metadata.contentType', 'uploadDate'].find(key => fields.includes(key)) ?? fields[0] ?? ''
}

async function onDistributionToggle(event: Event) {
  distributionOpen.value = (event.target as HTMLDetailsElement).open
  if (!distributionOpen.value) return
  await fieldTypes.load()
  if (!distributionFields.value.includes(distributionField.value)) distributionField.value = defaultDistributionField(distributionFields.value)
}

void loadPermissions(filesCollection.value)
watch(filesCollection, (name) => {
  distributionField.value = ''
  void loadPermissions(name)
})

function openFilePicker() {
  fileInputRef.value?.click()
}

const uploadProgress = ref<{ done: number, total: number, current?: string } | null>(null)
const uploadResult = ref<{ uploaded: number, failed: { name: string, message: string }[] } | null>(null)
const dragging = ref(false)
let dragDepth = 0

// server 2.6: the upload limit is known before sending (GRIDFS_UPLOAD_MAX_BYTES); unknown ⇒ the server decides
const { limits, load: loadLimits } = useMongocampLimits()

async function handleFiles(list: File[]) {
  if (!list.length || uploading.value) return
  uploadResult.value = null
  uploadProgress.value = { done: 0, total: list.length }
  try {
    await loadLimits()
    const result = await uploadFiles(props.bucketName, list, {
      maxBytes: limits.value.gridfsUploadMaxBytes,
      onProgress: (done, total, current) => {
        uploadProgress.value = { done, total, current }
      },
    })
    uploadResult.value = { uploaded: result.uploaded.length, failed: result.failed }
    if (result.uploaded.length) {
      await fetchFiles()
      emit('changed')
    }
  }
  finally {
    uploadProgress.value = null
  }
}

function handleFileSelected(event: Event) {
  const input = event.target as HTMLInputElement
  const list = Array.from(input.files ?? [])
  input.value = ''
  return handleFiles(list)
}

function hasFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files')
}

function onDragEnter(event: DragEvent) {
  if (!hasFiles(event)) return
  dragDepth++
  dragging.value = true
}

function onDragLeave() {
  dragDepth = Math.max(0, dragDepth - 1)
  if (!dragDepth) dragging.value = false
}

function onDrop(event: DragEvent) {
  dragDepth = 0
  dragging.value = false
  return handleFiles(Array.from(event.dataTransfer?.files ?? []))
}

const previewOpen = ref(false)
const fileToPreview = ref<FileInformation | undefined>(undefined)

function openPreview(file: FileInformation) {
  fileToPreview.value = file
  previewOpen.value = true
}

const UButton = resolveComponent('UButton')
const UTooltip = resolveComponent('UTooltip')

function withTooltip(text: string, node: ReturnType<typeof h>) {
  return h(UTooltip, { text }, { default: () => node })
}

type SortEntry = { id: string, desc: boolean }

function sortHeader(column: Column<FileInformation>, label: string) {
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

function sortingToMongoSort(s: SortEntry[]): string[] {
  return s.map(col => (col.desc ? `-${col.id}` : col.id))
}

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

function formatBytes(length: number): string {
  if (!length) return '0 B'
  const exponent = Math.min(Math.floor(Math.log(length) / Math.log(1024)), BYTE_UNITS.length - 1)
  const value = length / 1024 ** exponent
  return `${exponent === 0 ? value : value.toFixed(1)} ${BYTE_UNITS[exponent]}`
}

function formatDate(value: Date | string): string {
  try {
    return new Date(value).toLocaleString()
  }
  catch {
    return String(value)
  }
}

const detailOpen = ref(false)
const detailContent = ref('')

function openMetadataDetail(metadata: Record<string, string>) {
  detailContent.value = JSON.stringify(metadata, null, 2)
  detailOpen.value = true
}

function makeMetadataCell() {
  return ({ row }: { row: { original: FileInformation } }) => {
    const metadata = row.original.metadata ?? {}
    const keys = Object.keys(metadata)
    if (keys.length === 0) return h('span', { class: 'text-muted' }, '—')
    const label = keys.length === 1 ? t('nuxtUiMongocamp.bucketFiles.keyCount') : t('nuxtUiMongocamp.bucketFiles.keysCount', { count: keys.length })
    return withTooltip(t('nuxtUiMongocamp.bucketFiles.viewMetadataTooltip'), h(UButton, {
      'icon': 'i-lucide-braces',
      ...ui.value.compactButton,
      label,
      // Starts with the visible text, so voice control ("click 1 key") still finds it
      'aria-label': `${label}: ${t('nuxtUiMongocamp.bucketFiles.viewMetadataTooltip')}`,
      'onClick': () => openMetadataDetail(metadata),
    }))
  }
}

const isRenameModalOpen = ref(false)
const fileToRename = ref<FileInformation | undefined>(undefined)
const renameFilename = ref('')
const renameMetadata = ref('')
const renameSaving = ref(false)

const metadataParse = computed(() => parseMetadataJson(renameMetadata.value))
const metadataError = computed(() => {
  const parsed = metadataParse.value
  if (parsed.ok) return ''
  return parsed.reason === 'invalid-json'
    ? t('nuxtUiMongocamp.bucketFiles.metadataInvalidJson')
    : t('nuxtUiMongocamp.bucketFiles.metadataNotObject')
})
const canSaveRename = computed(() => !!renameFilename.value.trim() && metadataParse.value.ok)

function openRename(file: FileInformation) {
  fileToRename.value = file
  renameFilename.value = file.filename
  renameMetadata.value = Object.keys(file.metadata ?? {}).length ? JSON.stringify(file.metadata, null, 2) : ''
  isRenameModalOpen.value = true
}

async function handleRenameSave() {
  const parsed = metadataParse.value
  if (!fileToRename.value || !parsed.ok || !renameFilename.value.trim()) return
  renameSaving.value = true
  try {
    const success = await updateFileInformation(props.bucketName, fileToRename.value.id, {
      filename: renameFilename.value.trim(),
      metadata: parsed.value,
    })
    if (success) {
      isRenameModalOpen.value = false
      await fetchFiles()
      emit('changed')
    }
  }
  finally {
    renameSaving.value = false
  }
}

const isDeleteModalOpen = ref(false)
const fileToDelete = ref<FileInformation | undefined>(undefined)

function confirmDeleteFile(file: FileInformation) {
  fileToDelete.value = file
  isDeleteModalOpen.value = true
}

async function handleDeleteFile() {
  if (!fileToDelete.value) return
  const success = await deleteFile(props.bucketName, fileToDelete.value.id)
  if (success) {
    isDeleteModalOpen.value = false
    await fetchFiles()
    emit('changed')
  }
}

function makeActionsColumn(): TableColumn<FileInformation> {
  return {
    ...actionsColumn(t('nuxtUiMongocamp.common.actions')),
    cell: ({ row }: { row: { original: FileInformation } }) => {
      const file = row.original
      return h('div', { 'class': 'flex gap-1 justify-end', 'data-mongocamp-part': 'row-actions' }, [
        withTooltip(t('nuxtUiMongocamp.bucketFiles.previewTooltip'), h(UButton, {
          'icon': 'i-lucide-eye',
          ...ui.value.iconButton,
          'aria-label': t('nuxtUiMongocamp.bucketFiles.previewTooltip'),
          'onClick': () => openPreview(file),
        })),
        withTooltip(t('nuxtUiMongocamp.bucketFiles.downloadFileTooltip'), h(UButton, {
          'icon': 'i-lucide-download',
          ...ui.value.iconButton,
          'aria-label': t('nuxtUiMongocamp.bucketFiles.downloadFileTooltip'),
          'loading': downloadingFileIds.value.has(file.id),
          'onClick': () => downloadFile(props.bucketName, file.id),
        })),
        withTooltip(t('nuxtUiMongocamp.bucketFiles.shareTooltip'), h(UButton, {
          'icon': 'i-lucide-link',
          ...ui.value.iconButton,
          'aria-label': t('nuxtUiMongocamp.bucketFiles.shareTooltip'),
          'data-test': 'share-file',
          'onClick': () => openShare(file),
        })),
        withTooltip(t('nuxtUiMongocamp.bucketFiles.renameTooltip'), h(UButton, {
          'icon': 'i-lucide-pencil',
          ...ui.value.iconButton,
          'aria-label': t('nuxtUiMongocamp.bucketFiles.renameTooltip'),
          'loading': fileActionInFlight.value.has(file.id),
          'onClick': () => openRename(file),
        })),
        withTooltip(t('nuxtUiMongocamp.bucketFiles.deleteFileTooltip'), h(UButton, {
          'icon': 'i-lucide-trash-2',
          ...ui.value.iconButton,
          'color': 'error',
          'aria-label': t('nuxtUiMongocamp.bucketFiles.deleteFileTooltip'),
          'loading': fileActionInFlight.value.has(file.id),
          'onClick': () => confirmDeleteFile(file),
        })),
      ])
    },
  }
}

const thumbnailColumn = (): TableColumn<FileInformation> => ({
  id: 'thumbnail',
  header: actionsHeader(t('nuxtUiMongocamp.bucketFiles.columnPreview')),
  cell: ({ row }) => {
    const url = thumbnails.value.get(row.original.id)
    if (url) return h('img', { 'src': url, 'alt': '', 'class': 'size-10 rounded object-cover', 'data-test': 'file-thumbnail' })
    return h('span', { class: 'inline-block size-10' })
  },
})

const columns = computed<TableColumn<FileInformation>[]>(() => [
  ...(showsThumbnails.value ? [thumbnailColumn()] : []),
  {
    accessorKey: 'filename',
    header: ({ column }) => sortHeader(column, t('nuxtUiMongocamp.bucketFiles.columnFilename')),
    cell: ({ row }) => h('span', row.original.filename),
  },
  {
    accessorKey: 'length',
    header: ({ column }) => sortHeader(column, t('nuxtUiMongocamp.bucketFiles.columnSize')),
    cell: ({ row }) => h('span', { class: 'tabular-nums' }, formatBytes(row.original.length)),
  },
  {
    accessorKey: 'uploadDate',
    header: ({ column }) => sortHeader(column, t('nuxtUiMongocamp.bucketFiles.columnUploaded')),
    cell: ({ row }) => h('span', formatDate(row.original.uploadDate)),
  },
  {
    id: 'metadata',
    header: t('nuxtUiMongocamp.bucketFiles.columnMetadata'),
    cell: makeMetadataCell(),
  },
  makeActionsColumn(),
])

const files = ref<FileInformation[]>([])
// server 2.11: the thumbnails follow the page on screen (see `loadThumbnails`)
watch(files, list => void loadThumbnails(list))
const loading = ref(false)
const filterText = ref('')
const sorting = ref<SortEntry[]>([])
const isInitializing = ref(false)
let filterTimer: ReturnType<typeof setTimeout> | undefined

// server 2.6: the file list is searched with Lucene in the body — the name contains the typed text, case-insensitive
const { like } = useMongocampQuery()
function buildFileFilter(term: string): string {
  const trimmed = term.trim()
  return trimmed ? like('filename', trimmed) : ''
}
// server 2.6 `PAGING_MAX_ROWS` caps file lists too: page with the size the server used
const serverRowCap = ref<number | null>(null)

function onFilterInput() {
  clearTimeout(filterTimer)
  filterTimer = setTimeout(() => {
    pagination.value.pageIndex = 1
    fetchFiles()
  }, 300)
}

watch(sorting, () => {
  if (isInitializing.value) return
  pagination.value.pageIndex = 1
  fetchFiles()
})

const loadError = ref<unknown>(null)

async function fetchFiles() {
  loading.value = true
  loadError.value = null
  try {
    const result = await listFiles(props.bucketName, {
      rowsPerPage: pagination.value.pageSize,
      page: pagination.value.pageIndex,
      sort: sorting.value.length ? sortingToMongoSort(sorting.value).join(',') : undefined,
      lucene: buildFileFilter(filterText.value),
      filterCaseInsensitive: true,
    })
    if (result.rowsPerPage !== undefined && result.rowsPerPage < pagination.value.pageSize) {
      serverRowCap.value = result.rowsPerPage
      pagination.value.pageSize = result.rowsPerPage
    }
    total.value = result.total
    files.value = result.files
  }
  catch (e: unknown) {
    loadError.value = e
    files.value = []
    total.value = 0
  }
  finally {
    loading.value = false
  }
}

async function init() {
  isInitializing.value = true
  sorting.value = []
  pagination.value.pageIndex = 1
  filterText.value = ''
  files.value = []
  bucketDeclaration.value = null
  void loadBucketDeclaration(props.bucketName)
  await fetchFiles()
  isInitializing.value = false
}

watch(() => props.bucketName, init, { immediate: true })

defineExpose({ refresh: init })
</script>

<template>
  <div
    class="mongocamp-bucket-files relative flex flex-col gap-4"
    @dragenter.prevent="onDragEnter"
    @dragover.prevent
    @dragleave.prevent="onDragLeave"
    @drop.prevent="onDrop"
  >
    <div
      v-if="dragging"
      class="absolute inset-0 z-10 flex items-center justify-center rounded border-2 border-dashed border-primary bg-default/80 text-sm font-medium pointer-events-none"
      data-testid="drop-overlay"
    >
      {{ t('nuxtUiMongocamp.bucketFiles.dropHere') }}
    </div>
    <div class="flex items-center justify-between gap-4">
      <UInput
        v-model="filterText"
        icon="i-lucide-search"
        :placeholder="t('nuxtUiMongocamp.bucketFiles.filterPlaceholder')"
        :size="ui.controlSize"
        class="flex-1 max-w-xs"
        @input="onFilterInput"
      />
      <div
        data-mongocamp-part="toolbar"
        class="flex flex-wrap items-center gap-2"
      >
        <span class="text-sm text-muted shrink-0">
          {{ t('nuxtUiMongocamp.bucketFiles.filesCount', { count: total }) }}
        </span>
        <UTooltip :text="t('nuxtUiMongocamp.bucketFiles.uploadFileTooltip')">
          <UButton
            icon="i-lucide-upload"
            :label="buttonLabels ? t('nuxtUiMongocamp.bucketFiles.labelUpload') : undefined"
            v-bind="{ ...ui.iconButton, color: 'primary' }"
            :loading="uploading"
            :aria-label="t('nuxtUiMongocamp.bucketFiles.uploadFileTooltip')"
            @click="openFilePicker"
          />
        </UTooltip>
        <input
          ref="fileInputRef"
          type="file"
          multiple
          class="hidden"
          @change="handleFileSelected"
        >
        <UTooltip :text="t('nuxtUiMongocamp.bucketFiles.revokeLinksTooltip')">
          <UButton
            icon="i-lucide-link-2-off"
            :label="buttonLabels ? t('nuxtUiMongocamp.bucketFiles.labelRevokeLinks') : undefined"
            v-bind="ui.iconButton"
            :aria-label="t('nuxtUiMongocamp.bucketFiles.revokeLinksTooltip')"
            data-test="revoke-links"
            @click="revokeOpen = true"
          />
        </UTooltip>
        <UTooltip
          v-if="!hideRefresh"
          :text="t('nuxtUiMongocamp.bucketFiles.reloadTooltip')"
        >
          <UButton
            icon="i-lucide-refresh-cw"
            v-bind="ui.toolbarButton"
            :loading="loading"
            :aria-label="t('nuxtUiMongocamp.bucketFiles.reloadTooltip')"
            @click="init"
          />
        </UTooltip>
        <slot name="toolbar" />
        <UPagination
          v-model:page="pagination.pageIndex"
          :total="total"
          :items-per-page="pagination.pageSize"
          @update:page="fetchFiles"
        />
      </div>
    </div>
    <p
      v-if="serverRowCap !== null"
      class="text-xs text-muted"
      data-test="row-cap-note"
    >
      {{ t('nuxtUiMongocamp.bucket.serverRowCap', { count: serverRowCap }) }}
    </p>
    <div
      v-if="bucketDeclaration && (bucketDeclaration.declared || referencingLinks.length > 0)"
      class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
      data-test="bucket-declaration"
    >
      <UBadge
        v-if="bucketDeclaration.declared"
        :label="t('nuxtUiMongocamp.bucketFiles.declared')"
        :title="t('nuxtUiMongocamp.bucketFiles.declaredHint')"
        v-bind="{ ...ui.badge, color: 'primary' }"
        data-test="bucket-declared"
      />
      <template v-if="referencingLinks.length > 0">
        <span class="text-muted">{{ t('nuxtUiMongocamp.bucketFiles.referencedBy') }}</span>
        <ULink
          v-for="link in referencingLinks"
          :key="link.key"
          :to="link.to"
          class="font-mono text-primary"
          data-test="bucket-referenced-by"
        >
          {{ link.label }}
        </ULink>
      </template>
    </div>
    <UAlert
      v-if="uploadProgress"
      color="neutral"
      :variant="ui.alert.variant"
      icon="i-lucide-upload"
      :title="t('nuxtUiMongocamp.bucketFiles.uploadProgress', { done: uploadProgress.done, total: uploadProgress.total })"
      :description="uploadProgress.current"
    />
    <UAlert
      v-else-if="uploadResult"
      :color="uploadResult.failed.length ? 'warning' : 'success'"
      :variant="ui.alert.variant"
      :icon="uploadResult.failed.length ? 'i-lucide-triangle-alert' : 'i-lucide-circle-check'"
      :title="t('nuxtUiMongocamp.bucketFiles.uploadSummary', { uploaded: uploadResult.uploaded, failed: uploadResult.failed.length })"
      close
      @update:open="uploadResult = null"
    >
      <template
        v-if="uploadResult.failed.length"
        #description
      >
        <ul class="list-disc pl-4 text-xs">
          <li
            v-for="item in uploadResult.failed"
            :key="item.name"
          >
            {{ item.name }}: {{ item.message }}
          </li>
        </ul>
      </template>
    </UAlert>
    <MongocampErrorAlert
      :error="loadError"
      @retry="fetchFiles"
    />

    <UTable
      v-model:sorting="sorting"
      data-mongocamp-part="table"
      :sorting-options="{ manualSorting: true }"
      :data="files"
      :columns="columns"
      :loading="loading"
    >
      <template #empty>
        <MongocampEmptyState
          v-if="!loadError"
          :title="t('nuxtUiMongocamp.empty.files')"
        />
      </template>
    </UTable>

    <UModal
      v-model:open="detailOpen"
      :title="t('nuxtUiMongocamp.bucketFiles.metadataTitle')"
    >
      <template #body>
        <pre class="text-xs overflow-auto max-h-[60vh] whitespace-pre-wrap break-all">{{ detailContent }}</pre>
      </template>
    </UModal>

    <UModal
      v-model:open="isRenameModalOpen"
      :title="t('nuxtUiMongocamp.bucketFiles.renameTitle')"
      :ui="{ footer: ui.modal.footer }"
    >
      <template #body>
        <div class="flex flex-col gap-4">
          <UFormField :label="t('nuxtUiMongocamp.bucketFiles.filename')">
            <UInput
              v-model="renameFilename"
              class="w-full"
            />
          </UFormField>
          <UFormField
            :label="t('nuxtUiMongocamp.bucketFiles.columnMetadata')"
            :help="t('nuxtUiMongocamp.bucketFiles.metadataHelp')"
            :error="metadataError || undefined"
          >
            <UTextarea
              v-model="renameMetadata"
              :rows="8"
              class="w-full font-mono"
              data-testid="metadata-json"
            />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <UButton
          :label="t('nuxtUiMongocamp.common.cancel')"
          v-bind="ui.dialogCancel"
          @click="isRenameModalOpen = false"
        />
        <UButton
          :label="t('nuxtUiMongocamp.common.save')"
          icon="i-lucide-save"
          :disabled="!canSaveRename"
          :loading="renameSaving"
          @click="handleRenameSave"
        />
      </template>
    </UModal>

    <details
      v-if="showDistribution"
      class="text-sm"
      data-test="bucket-distribution"
      @toggle="onDistributionToggle"
    >
      <summary class="cursor-pointer text-muted">
        {{ t('nuxtUiMongocamp.bucketFiles.distribution') }}
      </summary>
      <div class="mt-3 flex flex-col gap-3">
        <UFormField
          v-if="distributionItems.length > 0"
          :label="t('nuxtUiMongocamp.bucketFiles.distributionField')"
        >
          <USelect
            v-model="distributionField"
            :items="distributionItems"
            class="w-full sm:w-64"
            :aria-label="t('nuxtUiMongocamp.bucketFiles.distributionField')"
          />
        </UFormField>
        <p
          v-else-if="fieldTypes.status() === 'ready' || fieldTypes.status() === 'failed'"
          class="text-muted"
          data-test="distribution-empty"
        >
          {{ t('nuxtUiMongocamp.bucketFiles.distributionNone') }}
        </p>
        <MongocampCollectionCharts
          v-if="distributionOpen && distributionField"
          :collection-name="filesCollection"
          :field="distributionField"
        />
      </div>
    </details>

    <MongocampFilePreview
      v-model:open="previewOpen"
      :bucket-name="bucketName"
      :file="fileToPreview"
      :preset="previewPreset"
    />
    <p
      v-if="thumbnailPreset && thumbnailsStopped"
      class="text-xs text-muted"
      data-test="thumbnails-off"
    >
      {{ t(`nuxtUiMongocamp.bucketFiles.thumbnailsOff.${thumbnailsStopped}`) }}
    </p>

    <UModal
      v-model:open="shareOpen"
      :title="shareFile ? t('nuxtUiMongocamp.bucketFiles.shareTitle', { name: shareFile.filename }) : ''"
      :description="t('nuxtUiMongocamp.bucketFiles.shareDescription')"
      :ui="{ content: ui.modal.md }"
    >
      <template #body>
        <div
          class="flex flex-col gap-3"
          data-test="share-dialog"
        >
          <div class="flex flex-wrap items-end gap-2">
            <UFormField
              :label="t('nuxtUiMongocamp.bucketFiles.shareDurationLabel')"
              :size="ui.controlSize"
            >
              <USelect
                v-model="shareDuration"
                :items="shareDurationItems"
                class="min-w-36"
                data-test="share-duration"
              />
            </UFormField>
            <UButton
              icon="i-lucide-link"
              :label="t('nuxtUiMongocamp.bucketFiles.createLink')"
              :size="ui.controlSize"
              :loading="sharing"
              data-test="share-create"
              @click="createShareLink"
            />
          </div>
          <p
            v-if="shareError"
            class="text-sm text-error"
            data-test="share-error"
          >
            {{ shareError }}
          </p>
          <template v-if="sharedLink">
            <UFieldGroup class="w-full">
              <UInput
                :model-value="sharedLink.url"
                readonly
                class="w-full font-mono"
                :size="ui.controlSize"
                data-test="share-url"
              />
              <UButton
                icon="i-lucide-copy"
                v-bind="ui.iconButton"
                :aria-label="t('nuxtUiMongocamp.bucketFiles.copyLink')"
                @click="copyShareLink"
              />
            </UFieldGroup>
            <p
              class="text-xs text-muted"
              data-test="share-expires"
            >
              {{ t('nuxtUiMongocamp.bucketFiles.linkExpires', { time: sharedLink.expiresAt.toLocaleString() }) }}
            </p>
          </template>
        </div>
      </template>
    </UModal>

    <MongocampConfirmByName
      v-model:open="revokeOpen"
      :name="bucketName"
      :title="t('nuxtUiMongocamp.bucketFiles.revokeLinksTitle')"
      :description="t('nuxtUiMongocamp.bucketFiles.revokeLinksDescription')"
      :confirm-label="t('nuxtUiMongocamp.bucketFiles.revokeLinksConfirm')"
      confirm-color="error"
      confirm-icon="i-lucide-link-2-off"
      :on-confirm="revokeLinks"
    />

    <UModal
      v-model:open="isDeleteModalOpen"
      :title="t('nuxtUiMongocamp.bucketFiles.deleteFileTitle')"
      :ui="{ footer: ui.modal.footer }"
    >
      <template #body>
        <p>{{ t('nuxtUiMongocamp.bucketFiles.confirmDeleteFile') }}</p>
        <p
          v-if="referencingLinks.length > 0"
          class="mt-2 text-sm text-warning"
          data-test="delete-referenced-warning"
        >
          {{ t('nuxtUiMongocamp.bucketFiles.deleteReferencedWarning', { fields: referencingLinks.map(link => link.label).join(', ') }) }}
        </p>
      </template>
      <template #footer>
        <UButton
          :label="t('nuxtUiMongocamp.common.cancel')"
          v-bind="ui.dialogCancel"
          @click="isDeleteModalOpen = false"
        />
        <UButton
          :label="t('nuxtUiMongocamp.common.delete')"
          v-bind="ui.dangerAction"
          icon="i-lucide-trash-2"
          @click="handleDeleteFile"
        />
      </template>
    </UModal>
  </div>
</template>
