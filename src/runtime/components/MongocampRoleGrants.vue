<script setup lang='ts'>
import { computed, h, reactive, ref, resolveComponent } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import type { Grant } from '@sfxcode/nuxt-mongocamp-server'
import { useI18n, useMongocampError, useToast } from '#imports'
import useMongocampAdmin from '../composables/useMongocampAdmin'
import { useMongocampAdminGate } from '../composables/useMongocampAdminGate'
import { useMongocampUi } from '../composables/useMongocampUi'
import { actionsColumn } from '../utils/actionsColumn'
import { groupCollectionNames } from '../utils/collectionNames'
import { isBucketMemberCollection } from '../utils/collectionProtection'
import { grantKind } from '../utils/grantMatching'

const props = defineProps<{
  roleName: string
  // hide the component's own heading, e.g. when the page around it already shows a title
  hideHeading?: boolean
  // hide the component's own reload button, e.g. when the page calls the exposed `refresh()` from its own header
  hideRefresh?: boolean
}>()

const emit = defineEmits<{
  // a write went through and the list was reloaded
  changed: []
}>()

const { t } = useI18n()
const ui = useMongocampUi()
const { describeServerError } = useMongocampError()
const { listRoles, updateRole, listCollections } = useMongocampAdmin()

const grants = ref<Grant[]>([])
const allCollections = ref<string[]>([])
const isAdmin = ref(false)
const loading = ref(false)
const isAddModalOpen = ref(false)
const isEditModalOpen = ref(false)
// why the last save failed; cleared by the next save, reload or dialog open
const saveError = ref('')
const saving = ref(false)
const editIndex = ref(-1)
const editGrantName = ref('')

const newGrant = ref({ collectionName: '', read: false, write: false, administrate: false })
const editGrant = ref({ read: false, write: false, administrate: false, withFiles: false })
// the dialog edits a bucket grant (then the "also the files collection" switch decides BUCKET vs BUCKET_META)
const editIsBucket = ref(false)
const isAddBucketModalOpen = ref(false)
const newBucketGrant = ref({ bucketName: '', read: false, write: false, administrate: false, withFiles: false })

// Server 2.6 (plan 36): a COLLECTION grant opens a collection; a GridFS bucket's files only open with a BUCKET grant —
// BUCKET_META also opens its `<bucket>.files` collection. A COLLECTION grant on `.files` / `.chunks` never opens the files.
type GrantRow = Grant & { index: number }
const bucketGrantType = (withFiles: boolean): Grant['grantType'] => (withFiles ? 'BUCKET_META' : 'BUCKET')
const isBucketGrant = (grant: Grant) => {
  const kind = grantKind(grant)
  return kind === 'bucket' || kind === 'bucketMeta'
}
const rowsOf = (bucket: boolean) => grants.value.map((grant, index) => ({ ...grant, index })).filter(row => isBucketGrant(row) === bucket)
const collectionRows = computed<GrantRow[]>(() => rowsOf(false))
const bucketRows = computed<GrantRow[]>(() => rowsOf(true))
const nameGroups = computed(() => groupCollectionNames(allCollections.value))
const showBuckets = computed(() => nameGroups.value.buckets.length > 0 || bucketRows.value.length > 0)
const lower = (name: string) => name.toLowerCase()

const addGrantSchema = reactive([
  {
    $formkit: 'nuxtUISelectMenu',
    name: 'collectionName',
    label: t('nuxtUiMongocamp.roleGrants.collection'),
    class: 'w-full',
    options: [] as string[],
    validation: 'required',
  },
  {
    $formkit: 'nuxtUISwitch',
    name: 'read',
    label: t('nuxtUiMongocamp.roleGrants.read'),
  },
  {
    $formkit: 'nuxtUISwitch',
    name: 'write',
    label: t('nuxtUiMongocamp.roleGrants.write'),
  },
  {
    $formkit: 'nuxtUISwitch',
    name: 'administrate',
    label: t('nuxtUiMongocamp.roleGrants.administrate'),
  },
])

const editGrantSchema = reactive([
  {
    $formkit: 'nuxtUISwitch',
    name: 'read',
    label: t('nuxtUiMongocamp.roleGrants.read'),
  },
  {
    $formkit: 'nuxtUISwitch',
    name: 'write',
    label: t('nuxtUiMongocamp.roleGrants.write'),
  },
  {
    $formkit: 'nuxtUISwitch',
    name: 'administrate',
    label: t('nuxtUiMongocamp.roleGrants.administrate'),
  },
])

const flagSwitches = () => [
  { $formkit: 'nuxtUISwitch', name: 'read', label: t('nuxtUiMongocamp.roleGrants.read') },
  { $formkit: 'nuxtUISwitch', name: 'write', label: t('nuxtUiMongocamp.roleGrants.write') },
  { $formkit: 'nuxtUISwitch', name: 'administrate', label: t('nuxtUiMongocamp.roleGrants.administrate') },
]
const withFilesSwitch = () => ({ $formkit: 'nuxtUISwitch', name: 'withFiles', label: t('nuxtUiMongocamp.roleGrants.withFiles'), help: t('nuxtUiMongocamp.roleGrants.withFilesHelp') })
const bucketSelect = { $formkit: 'nuxtUISelectMenu', name: 'bucketName', label: t('nuxtUiMongocamp.roleGrants.bucket'), class: 'w-full', options: [] as string[], validation: 'required' }
const addBucketGrantSchema = reactive([bucketSelect, ...flagSwitches(), withFilesSwitch()])
const editBucketGrantSchema = reactive([...flagSwitches(), withFilesSwitch()])

const loadError = ref<unknown>(null)
const notFound = ref(false)
const toast = useToast()

const { blocked, message } = useMongocampAdminGate()
async function fetchRole() {
  loading.value = true
  loadError.value = null
  saveError.value = ''
  try {
    const roles = await listRoles()
    const role = roles.find(r => r.name === props.roleName)
    // A renamed or deleted role, or a mistyped link: say so instead of an empty, editable grant list
    notFound.value = !role
    if (role) {
      isAdmin.value = role.isAdmin
      grants.value = (role.collectionGrants ?? []).map(g => ({ ...g }))
    }
    else {
      grants.value = []
    }
  }
  catch (e: unknown) {
    loadError.value = e
    grants.value = []
  }
  finally {
    loading.value = false
  }
}

async function fetchCollections() {
  allCollections.value = await listCollections()
}

// Saves `next` as the role's complete grant list (updateRole replaces it). Callers pass a modified *copy*:
// the table (`grants`) is only touched by the reload after a confirmed save, so a refusal leaves it showing
// what the server really has instead of a change that never happened. Returns whether the save worked.
async function saveGrants(next: Grant[]): Promise<boolean> {
  if (saving.value) return false
  saving.value = true
  saveError.value = ''
  try {
    await updateRole(props.roleName, isAdmin.value, next)
  }
  catch (e: unknown) {
    saveError.value = (await describeServerError(e, 'nuxtUiMongocamp.roleGrants.errorSave')).message
    return false
  }
  finally {
    saving.value = false
  }
  await fetchRole()
  emit('changed')
  return true
}

async function handleAddGrant() {
  const raw = newGrant.value.collectionName as unknown as { value?: string, label?: string }
  const collectionName = typeof newGrant.value.collectionName === 'object'
    ? raw.value ?? raw.label ?? ''
    : newGrant.value.collectionName
  const next: Grant[] = [...grants.value, {
    name: collectionName,
    read: newGrant.value.read,
    write: newGrant.value.write,
    administrate: newGrant.value.administrate,
    grantType: 'COLLECTION',
  }]
  // on a refusal the dialog stays open, with the reason, so the input isn't lost
  if (await saveGrants(next)) isAddModalOpen.value = false
}

function openEdit(index: number) {
  const grant = grants.value[index]!
  editIndex.value = index
  saveError.value = ''
  editGrantName.value = grant.name
  editIsBucket.value = isBucketGrant(grant)
  editGrant.value = { read: grant.read, write: grant.write, administrate: grant.administrate, withFiles: grantKind(grant) === 'bucketMeta' }
  isEditModalOpen.value = true
}

async function handleEditGrant() {
  const { read, write, administrate, withFiles } = editGrant.value
  const next: Grant[] = grants.value.map((grant, index) => index === editIndex.value
    ? { ...grant, read, write, administrate, grantType: editIsBucket.value ? bucketGrantType(withFiles) : grant.grantType }
    : grant)
  if (await saveGrants(next)) isEditModalOpen.value = false
}

// Neither of these has a dialog that closes on success, so a toast says the change landed
async function removeGrant(index: number) {
  const name = grants.value[index]?.name
  if (await saveGrants(grants.value.filter((_, i) => i !== index))) {
    toast.add({ title: t('nuxtUiMongocamp.roleGrants.removedTitle'), description: t('nuxtUiMongocamp.roleGrants.removedDescription', { name, roleName: props.roleName }), color: 'success' })
  }
}

// ordinary collections without a collection grant yet — no `mc_` tables, no bucket parts (those need bucket grants)
const missingReadCollections = computed(() => {
  const grantedNames = new Set(collectionRows.value.map(g => g.name))
  return allCollections.value.filter(c => !c.startsWith('mc_') && !isBucketMemberCollection(c) && !grantedNames.has(c))
})
// buckets without a bucket grant yet
const missingBuckets = computed(() => {
  const granted = new Set(bucketRows.value.map(g => lower(g.name)))
  return nameGroups.value.buckets.filter(bucket => !granted.has(lower(bucket)))
})

async function addAllReadGrants() {
  const added: Grant[] = missingReadCollections.value.map(name => ({
    name,
    read: true,
    write: false,
    administrate: false,
    grantType: 'COLLECTION',
  }))
  if (!added.length) return
  if (await saveGrants([...grants.value, ...added])) {
    toast.add({ title: t('nuxtUiMongocamp.roleGrants.addedAllReadTitle'), description: t('nuxtUiMongocamp.roleGrants.addedAllReadDescription', { count: added.length, roleName: props.roleName }, added.length), color: 'success' })
  }
}

async function addAllReadBucketGrants() {
  const added: Grant[] = missingBuckets.value.map(name => ({ name, read: true, write: false, administrate: false, grantType: 'BUCKET' }))
  if (!added.length) return
  if (await saveGrants([...grants.value, ...added])) {
    toast.add({ title: t('nuxtUiMongocamp.roleGrants.addedAllReadTitle'), description: t('nuxtUiMongocamp.roleGrants.addedAllReadBucketsDescription', { count: added.length, roleName: props.roleName }, added.length), color: 'success' })
  }
}

function openAddBucket() {
  const select = addBucketGrantSchema[0] as typeof bucketSelect
  select.options = missingBuckets.value
  newBucketGrant.value = { bucketName: '', read: false, write: false, administrate: false, withFiles: false }
  saveError.value = ''
  isAddBucketModalOpen.value = true
}

async function handleAddBucketGrant() {
  const { bucketName, read, write, administrate, withFiles } = newBucketGrant.value
  const name = typeof bucketName === 'object' ? (bucketName as { value?: string }).value ?? '' : bucketName
  const next: Grant[] = [...grants.value, { name, read, write, administrate, grantType: bucketGrantType(withFiles) }]
  if (await saveGrants(next)) isAddBucketModalOpen.value = false
}

function openAdd() {
  const grantedNames = new Set(collectionRows.value.map(g => g.name))
  addGrantSchema[0]!.options = allCollections.value.filter(c => !isBucketMemberCollection(c) && !grantedNames.has(c))
  newGrant.value = { collectionName: '', read: false, write: false, administrate: false }
  saveError.value = ''
  isAddModalOpen.value = true
}

const UBadge = resolveComponent('UBadge')
const UButton = resolveComponent('UButton')
const UTooltip = resolveComponent('UTooltip')

function withTooltip(text: string, node: ReturnType<typeof h>) {
  return h(UTooltip, { text }, { default: () => node })
}

const yesNo = (value: boolean, on: 'success' | 'primary') => h(UBadge, {
  label: value ? t('nuxtUiMongocamp.common.yes') : t('nuxtUiMongocamp.common.no'),
  color: value ? on : 'neutral',
  variant: ui.value.badge.variant,
})

// one column set for both sections; the actions address the grant by its place in the role's full list
function grantColumns(section: 'collections' | 'buckets'): TableColumn<GrantRow>[] {
  return [
    {
      accessorKey: 'name',
      header: section === 'buckets' ? t('nuxtUiMongocamp.roleGrants.columnBucket') : t('nuxtUiMongocamp.roleGrants.columnCollection'),
      cell: ({ row }) => section === 'collections' && isBucketMemberCollection(row.original.name)
        // a collection grant on a bucket part: readable as a collection, but the bucket's files stay closed
        ? h('div', { class: 'flex flex-wrap items-center gap-1.5' }, [
            h('span', row.original.name),
            h(UBadge, { 'label': t('nuxtUiMongocamp.roleGrants.bucketPartHint'), 'color': 'warning', 'variant': ui.value.badge.variant, 'data-test': 'bucket-part-hint' }),
          ])
        : row.original.name,
    },
    {
      accessorKey: 'grantType',
      header: t('nuxtUiMongocamp.roleGrants.columnType'),
      cell: ({ row }) => h(UBadge, {
        label: section === 'buckets'
          ? (grantKind(row.original) === 'bucketMeta' ? t('nuxtUiMongocamp.roleGrants.typeBucketMeta') : t('nuxtUiMongocamp.roleGrants.typeBucket'))
          : row.original.grantType,
        color: 'neutral',
        variant: ui.value.badge.variant,
      }),
    },
    { accessorKey: 'read', header: t('nuxtUiMongocamp.roleGrants.columnRead'), cell: ({ row }) => yesNo(row.original.read, 'success') },
    { accessorKey: 'write', header: t('nuxtUiMongocamp.roleGrants.columnWrite'), cell: ({ row }) => yesNo(row.original.write, 'success') },
    { accessorKey: 'administrate', header: t('nuxtUiMongocamp.roleGrants.columnAdmin'), cell: ({ row }) => yesNo(row.original.administrate, 'primary') },
    {
      ...actionsColumn(t('nuxtUiMongocamp.common.actions')),
      cell: ({ row }) =>
        h('div', { 'class': 'flex gap-1 justify-end', 'data-mongocamp-part': 'row-actions' }, [
          withTooltip(t('nuxtUiMongocamp.roleGrants.editGrantTooltip'), h(UButton, {
            'icon': 'i-lucide-pencil',
            ...ui.value.iconButton,
            'aria-label': t('nuxtUiMongocamp.roleGrants.editGrantTooltip'),
            'disabled': saving.value,
            'onClick': () => openEdit(row.original.index),
          })),
          withTooltip(t('nuxtUiMongocamp.roleGrants.removeGrantTooltip'), h(UButton, {
            'icon': 'i-lucide-trash-2',
            ...ui.value.iconButton,
            'color': 'error',
            'aria-label': t('nuxtUiMongocamp.roleGrants.removeGrantTooltip'),
            'disabled': saving.value,
            'onClick': () => removeGrant(row.original.index),
          })),
        ]),
    },
  ]
}
const collectionColumns = computed(() => grantColumns('collections'))
const bucketColumns = computed(() => grantColumns('buckets'))

if (!blocked.value) {
  fetchRole()
  fetchCollections()
}

defineExpose({ refresh: fetchRole })
</script>

<template>
  <MongocampEmptyState
    v-if="blocked"
    class="mongocamp-role-grants"
    icon="i-lucide-shield-alert"
    :title="message"
    data-test="admin-only"
  />
  <div
    v-else
    class="mongocamp-role-grants flex flex-col gap-4"
  >
    <div class="flex items-center justify-between">
      <h2
        v-if="!hideHeading"
        data-mongocamp-part="heading"
        class="text-xl font-semibold"
      >
        {{ t('nuxtUiMongocamp.roleGrants.heading', { roleName }) }}
      </h2>
      <div
        data-mongocamp-part="toolbar"
        class="ml-auto flex flex-wrap justify-end gap-2"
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
            @click="fetchRole"
          />
        </UTooltip>
        <slot name="toolbar" />
      </div>
    </div>

    <MongocampErrorAlert
      :error="loadError"
      @retry="fetchRole"
    />

    <!-- a refused remove has no dialog to show its reason in; add/edit show it inside their own dialog -->
    <UAlert
      v-if="saveError && !isAddModalOpen && !isEditModalOpen && !isAddBucketModalOpen"
      color="error"
      :variant="ui.alert.variant"
      icon="i-lucide-circle-alert"
      :title="t('nuxtUiMongocamp.roleGrants.errorSave')"
      :description="saveError"
    />

    <MongocampEmptyState
      v-if="notFound && !loadError"
      icon="i-lucide-shield-question"
      :title="t('nuxtUiMongocamp.roleGrants.notFoundTitle', { roleName })"
      :description="t('nuxtUiMongocamp.roleGrants.notFoundText')"
      data-test="role-not-found"
    />

    <template v-else>
      <section
        class="flex flex-col gap-2"
        data-test="grants-collections"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3
            v-if="showBuckets"
            class="font-semibold"
          >
            {{ t('nuxtUiMongocamp.roleGrants.sectionCollections') }}
          </h3>
          <div class="ml-auto flex gap-2">
            <UTooltip :text="t('nuxtUiMongocamp.roleGrants.addAllReadTooltip')">
              <UButton
                icon="i-lucide-eye"
                color="neutral"
                variant="outline"
                :label="t('nuxtUiMongocamp.roleGrants.addAllRead')"
                :disabled="saving || loading || !missingReadCollections.length"
                @click="addAllReadGrants"
              />
            </UTooltip>
            <UButton
              icon="i-lucide-plus"
              :label="t('nuxtUiMongocamp.roleGrants.addGrant')"
              @click="openAdd"
            />
          </div>
        </div>
        <UTable
          data-mongocamp-part="table"
          :data="collectionRows"
          :columns="collectionColumns"
          :loading="loading"
        >
          <template #empty>
            <MongocampEmptyState
              v-if="!loadError"
              :title="t('nuxtUiMongocamp.empty.grants')"
            />
          </template>
        </UTable>
      </section>

      <!-- server 2.6: a bucket's files only open with a bucket grant, not with a collection grant on .files / .chunks -->
      <section
        v-if="showBuckets"
        class="flex flex-col gap-2"
        data-test="grants-buckets"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-col gap-0.5">
            <h3 class="font-semibold">
              {{ t('nuxtUiMongocamp.roleGrants.sectionBuckets') }}
            </h3>
            <p class="text-sm text-muted">
              {{ t('nuxtUiMongocamp.roleGrants.sectionBucketsHint') }}
            </p>
          </div>
          <div class="flex gap-2">
            <UButton
              icon="i-lucide-eye"
              color="neutral"
              variant="outline"
              :label="t('nuxtUiMongocamp.roleGrants.addAllRead')"
              :disabled="saving || loading || !missingBuckets.length"
              @click="addAllReadBucketGrants"
            />
            <UButton
              icon="i-lucide-plus"
              :label="t('nuxtUiMongocamp.roleGrants.addBucketGrant')"
              :disabled="!missingBuckets.length"
              @click="openAddBucket"
            />
          </div>
        </div>
        <UTable
          data-mongocamp-part="table"
          :data="bucketRows"
          :columns="bucketColumns"
          :loading="loading"
        >
          <template #empty>
            <MongocampEmptyState
              v-if="!loadError"
              :title="t('nuxtUiMongocamp.roleGrants.emptyBuckets')"
            />
          </template>
        </UTable>
      </section>
    </template>

    <!-- Add Bucket Grant Modal -->
    <UModal
      v-model:open="isAddBucketModalOpen"
      :title="t('nuxtUiMongocamp.roleGrants.addBucketGrant')"
    >
      <template #body>
        <FUDataEdit
          :data="newBucketGrant"
          :schema="addBucketGrantSchema"
          :submit-label="t('nuxtUiMongocamp.roleGrants.addBucketGrant')"
          submit-icon="i-lucide-plus"
          @data-saved="handleAddBucketGrant"
        />
        <UAlert
          v-if="saveError"
          class="mt-3"
          color="error"
          :variant="ui.alert.variant"
          icon="i-lucide-circle-alert"
          :description="saveError"
        />
      </template>
    </UModal>

    <!-- Add Grant Modal -->
    <UModal
      v-model:open="isAddModalOpen"
      :title="t('nuxtUiMongocamp.roleGrants.addGrant')"
    >
      <template #body>
        <FUDataEdit
          :data="newGrant"
          :schema="addGrantSchema"
          :submit-label="t('nuxtUiMongocamp.roleGrants.addGrant')"
          submit-icon="i-lucide-plus"
          @data-saved="handleAddGrant"
        />
        <UAlert
          v-if="saveError"
          class="mt-3"
          color="error"
          :variant="ui.alert.variant"
          icon="i-lucide-circle-alert"
          :description="saveError"
        />
      </template>
    </UModal>

    <!-- Edit Grant Modal -->
    <UModal
      v-model:open="isEditModalOpen"
      :title="t('nuxtUiMongocamp.roleGrants.editGrantTitle', { name: editGrantName })"
    >
      <template #body>
        <FUDataEdit
          :data="editGrant"
          :schema="editIsBucket ? editBucketGrantSchema : editGrantSchema"
          :submit-label="t('nuxtUiMongocamp.common.saveChanges')"
          submit-icon="i-lucide-save"
          @data-saved="handleEditGrant"
        />
        <UAlert
          v-if="saveError"
          class="mt-3"
          color="error"
          :variant="ui.alert.variant"
          icon="i-lucide-circle-alert"
          :description="saveError"
        />
      </template>
    </UModal>
  </div>
</template>
