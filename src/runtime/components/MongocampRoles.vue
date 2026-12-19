<script setup lang='ts'>
import { computed, h, reactive, ref, resolveComponent } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import type { Column } from '@tanstack/vue-table'
import type { Grant, Role } from '@sfxcode/nuxt-mongocamp-server'
import { useI18n, useMongocampError, useMongocampPaths, useMongocampProxyMode, useMongocampSelf } from '#imports'
import useMongocampAdmin from '../composables/useMongocampAdmin'
import { actionsColumn } from '../utils/actionsColumn'
import { runBulkDelete } from '../utils/bulkDelete'
import { createSelectColumn } from '../utils/createSelectColumn'
import { createListPagination } from '../utils/listPagination'
import { useMongocampAdminGate } from '../composables/useMongocampAdminGate'
import { useMongocampUi } from '../composables/useMongocampUi'

const props = defineProps<{
  grantsPath?: string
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
const paths = useMongocampPaths()
const { listRoles, addRole, updateRole, deleteRole } = useMongocampAdmin()

const roles = ref<Role[]>([])
const loading = ref(false)
const filterText = ref('')
const sorting = ref<{ id: string, desc: boolean }[]>([])
const { pagination, options: paginationOptions, page, paged, reset: resetPage, pageSize } = createListPagination(() => roles.value.length)
let filterTimer: ReturnType<typeof setTimeout> | undefined
const isAddModalOpen = ref(false)
const isEditModalOpen = ref(false)
const isDeleteModalOpen = ref(false)
const isCloneModalOpen = ref(false)
const roleToDelete = ref('')
const errorMessage = ref('')

const newRole = ref({ name: '', isAdmin: false })
const editRole = ref({ roleName: '', isAdmin: false })
const editGrants = ref<Grant[]>([])
const cloneSource = ref('')
const cloneRole = ref({ name: '', isAdmin: false })
const cloneGrants = ref<Grant[]>([])
const cloneError = ref('')
const cloning = ref(false)

const addRoleSchema = reactive([
  {
    $formkit: 'nuxtUIInput',
    name: 'name',
    label: t('nuxtUiMongocamp.roles.roleName'),
    validation: 'required|length:2',
  },
  {
    $formkit: 'nuxtUISwitch',
    name: 'isAdmin',
    label: t('nuxtUiMongocamp.roles.adminRole'),
  },
])

const editRoleSchema = reactive([
  {
    $formkit: 'nuxtUISwitch',
    name: 'isAdmin',
    label: t('nuxtUiMongocamp.roles.adminRole'),
    disabled: false,
    help: undefined as string | undefined,
  },
])

// Server proxy mode: everything the app may do comes from the api key's user. Deleting a role it holds, or turning off
// Admin of such a role, could cut off the proxy — those roles keep their delete disabled and stay admin roles. Session mode
// is unchanged (an administrator may change their own roles). Until the key's user is known, no role can be deleted.
const isProxyMode = useMongocampProxyMode()
const self = useMongocampSelf()
const keyRolesPending = computed(() => isProxyMode && (self.status.value === 'idle' || self.status.value === 'loading'))
function isKeyRole(roleName: string): boolean {
  return isProxyMode && self.roles.value.includes(roleName)
}
function canSelectRole(row: { original: Role }): boolean {
  return !keyRolesPending.value && !isKeyRole(row.original.name)
}

const cloneRoleSchema = reactive([
  {
    $formkit: 'nuxtUIInput',
    name: 'name',
    label: t('nuxtUiMongocamp.roles.roleName'),
    validation: 'required|length:2',
  },
  {
    $formkit: 'nuxtUISwitch',
    name: 'isAdmin',
    label: t('nuxtUiMongocamp.roles.adminRole'),
  },
])

const loadError = ref<unknown>(null)

const { describeError, describeServerError } = useMongocampError()
const rowSelection = ref<Record<string, boolean>>({})
const selectedRoleNames = computed(() => Object.keys(rowSelection.value).filter(name => rowSelection.value[name]))
const bulkDeleting = ref(false)
const bulkError = ref('')

async function handleBulkDelete() {
  bulkDeleting.value = true
  bulkError.value = ''
  const names = [...selectedRoleNames.value]
  try {
    const { failed } = await runBulkDelete(names, name => deleteRole(name))
    await fetchRoles()
    emit('changed')
    if (failed.length > 0) {
      // keep only what is still there selected, and say why
      rowSelection.value = Object.fromEntries(failed.map(f => [f.item, true]))
      bulkError.value = t('nuxtUiMongocamp.bulk.partialFailure', { failed: failed.length, total: names.length, reason: describeError(failed[0]!.error).message })
    }
  }
  finally {
    bulkDeleting.value = false
  }
}

const { blocked, message } = useMongocampAdminGate()
async function fetchRoles() {
  loading.value = true
  loadError.value = null
  // a reload can change which rows exist, so a stale selection must never survive it
  rowSelection.value = {}
  try {
    roles.value = await listRoles(filterText.value)
  }
  catch (e: unknown) {
    loadError.value = e
    roles.value = []
  }
  finally {
    loading.value = false
  }
}

function onFilterInput() {
  clearTimeout(filterTimer)
  filterTimer = setTimeout(() => {
    resetPage()
    fetchRoles()
  }, 300)
}

async function handleAddRole() {
  errorMessage.value = ''
  try {
    await addRole(newRole.value.name, newRole.value.isAdmin)
    isAddModalOpen.value = false
    newRole.value = { name: '', isAdmin: false }
    await fetchRoles()
    emit('changed')
  }
  catch (e: unknown) {
    errorMessage.value = e instanceof Error ? e.message : t('nuxtUiMongocamp.roles.errorAddRole')
  }
}

// an admin role of the api key's user stays one (proxy mode)
const adminLocked = ref(false)

function openEdit(role: Role) {
  adminLocked.value = isKeyRole(role.name) && role.isAdmin
  editRoleSchema[0]!.disabled = adminLocked.value
  editRoleSchema[0]!.help = adminLocked.value ? t('nuxtUiMongocamp.roles.keyRoleAdminLocked') : undefined
  editRole.value = { roleName: role.name, isAdmin: role.isAdmin }
  editGrants.value = (role.collectionGrants ?? []).map(g => ({ ...g }))
  isEditModalOpen.value = true
}

async function handleEditRole() {
  errorMessage.value = ''
  try {
    await updateRole(editRole.value.roleName, adminLocked.value || editRole.value.isAdmin, editGrants.value)
    isEditModalOpen.value = false
    await fetchRoles()
    emit('changed')
  }
  catch (e: unknown) {
    errorMessage.value = e instanceof Error ? e.message : t('nuxtUiMongocamp.roles.errorEditRole')
  }
}

function openClone(role: Role) {
  cloneSource.value = role.name
  cloneRole.value = { name: '', isAdmin: role.isAdmin }
  cloneGrants.value = (role.collectionGrants ?? []).map(g => ({ ...g }))
  cloneError.value = ''
  isCloneModalOpen.value = true
}

// A refused clone keeps the dialog open with the reason (e.g. the name is taken) so the input isn't lost.
async function handleCloneRole() {
  cloning.value = true
  cloneError.value = ''
  try {
    await addRole(cloneRole.value.name, cloneRole.value.isAdmin, cloneGrants.value)
    isCloneModalOpen.value = false
    await fetchRoles()
    emit('changed')
  }
  catch (e: unknown) {
    cloneError.value = (await describeServerError(e, 'nuxtUiMongocamp.roles.errorClone')).message
  }
  finally {
    cloning.value = false
  }
}

const deleteError = ref('')
const deleting = ref(false)

function confirmDelete(roleName: string) {
  if (keyRolesPending.value || isKeyRole(roleName)) return
  roleToDelete.value = roleName
  deleteError.value = ''
  isDeleteModalOpen.value = true
}

// A refused delete must not close the modal: it stays open with the reason so the user can try again or cancel.
async function handleDeleteRole() {
  deleting.value = true
  deleteError.value = ''
  try {
    await deleteRole(roleToDelete.value)
    isDeleteModalOpen.value = false
    await fetchRoles()
    emit('changed')
  }
  catch (e: unknown) {
    deleteError.value = (await describeServerError(e, 'nuxtUiMongocamp.roles.errorDelete')).message
  }
  finally {
    deleting.value = false
  }
}

// Read-only details of a role, rendered from the list row (`getRole` returns exactly the same object).
// It shows a copy, so the row is never touched; editing keeps going through the edit modal and
// MongocampRoleGrants.
const isDetailOpen = ref(false)
const detail = ref<{ name: string, isAdmin: boolean, grants: Grant[] } | null>(null)

function openDetail(role: Role) {
  detail.value = {
    name: role.name,
    isAdmin: role.isAdmin,
    grants: (role.collectionGrants ?? []).map(g => ({ ...g })),
  }
  isDetailOpen.value = true
}

const UBadge = resolveComponent('UBadge')
const UButton = resolveComponent('UButton')
const UTooltip = resolveComponent('UTooltip')
const UCheckbox = resolveComponent('UCheckbox')

function withTooltip(text: string, node: ReturnType<typeof h>) {
  return h(UTooltip, { text }, { default: () => node })
}

// A disabled button swallows hover events, so for a role of the api key's user the reason sits on a wrapper (native title)
function deleteButton(roleName: string) {
  const button = (disabled: boolean) => h(UButton, {
    'icon': 'i-lucide-trash-2',
    ...ui.value.iconButton,
    'color': 'error',
    'aria-label': t('nuxtUiMongocamp.roles.deleteRoleTooltip'),
    disabled,
    'onClick': () => confirmDelete(roleName),
  })
  if (isKeyRole(roleName)) return h('span', { class: 'inline-flex', title: t('nuxtUiMongocamp.roles.keyRoleHint') }, [button(true)])
  if (keyRolesPending.value) return button(true)
  return withTooltip(t('nuxtUiMongocamp.roles.deleteRoleTooltip'), button(false))
}

function sortHeader(column: Column<Role>, label: string) {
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

const columns = computed<TableColumn<Role>[]>(() => [
  createSelectColumn<Role>(UCheckbox, { selectAll: t('nuxtUiMongocamp.bulk.selectAll'), selectRow: t('nuxtUiMongocamp.bulk.selectRow'), unselectable: t('nuxtUiMongocamp.roles.keyRoleHint') }),
  {
    accessorKey: 'name',
    header: ({ column }) => sortHeader(column, t('nuxtUiMongocamp.roles.columnRole')),
  },
  {
    accessorKey: 'isAdmin',
    header: t('nuxtUiMongocamp.roles.columnAdmin'),
    cell: ({ row }) =>
      h(UBadge, {
        label: row.original.isAdmin ? t('nuxtUiMongocamp.common.admin') : t('nuxtUiMongocamp.common.standard'),
        color: row.original.isAdmin ? 'primary' : 'neutral',
        variant: ui.value.badge.variant,
      }),
  },
  {
    accessorKey: 'collectionGrants',
    header: t('nuxtUiMongocamp.roles.columnGrants'),
    cell: ({ row }) => {
      const count = row.original.collectionGrants?.length ?? 0
      return count
        ? h(UBadge, { label: String(count), color: 'primary', variant: ui.value.badge.variant })
        : h('span', { class: 'text-muted' }, '—')
    },
  },
  {
    ...actionsColumn(t('nuxtUiMongocamp.common.actions')),
    cell: ({ row }) =>
      h('div', { 'class': 'flex gap-1 justify-end', 'data-mongocamp-part': 'row-actions' }, [
        withTooltip(t('nuxtUiMongocamp.roles.detailsTooltip'), h(UButton, {
          'icon': 'i-lucide-info',
          ...ui.value.iconButton,
          'aria-label': t('nuxtUiMongocamp.roles.detailsTooltip'),
          'onClick': () => openDetail(row.original),
        })),
        withTooltip(t('nuxtUiMongocamp.roles.manageGrantsTooltip'), h(UButton, {
          'icon': 'i-lucide-key',
          ...ui.value.iconButton,
          'aria-label': t('nuxtUiMongocamp.roles.manageGrantsTooltip'),
          'to': `${props.grantsPath || paths.roles}/${row.original.name}`,
        })),
        withTooltip(t('nuxtUiMongocamp.roles.editRoleTooltip'), h(UButton, {
          'icon': 'i-lucide-pencil',
          ...ui.value.iconButton,
          'aria-label': t('nuxtUiMongocamp.roles.editRoleTooltip'),
          'onClick': () => openEdit(row.original),
        })),
        withTooltip(t('nuxtUiMongocamp.roles.cloneRoleTooltip'), h(UButton, {
          'icon': 'i-lucide-copy',
          ...ui.value.iconButton,
          'aria-label': t('nuxtUiMongocamp.roles.cloneRoleTooltip'),
          'onClick': () => openClone(row.original),
        })),
        deleteButton(row.original.name),
      ]),
  },
])

if (!blocked.value) {
  fetchRoles()
  void self.load()
}

defineExpose({ refresh: fetchRoles })
</script>

<template>
  <MongocampEmptyState
    v-if="blocked"
    class="mongocamp-roles"
    icon="i-lucide-shield-alert"
    :title="message"
    data-test="admin-only"
  />
  <div
    v-else
    class="mongocamp-roles flex flex-col gap-4"
  >
    <div class="flex items-center justify-between gap-4">
      <h2
        v-if="!hideHeading"
        data-mongocamp-part="heading"
        class="text-xl font-semibold"
      >
        {{ t('nuxtUiMongocamp.roles.heading') }}
      </h2>
      <div
        data-mongocamp-part="toolbar"
        class="flex flex-1 flex-wrap items-center gap-2"
      >
        <UInput
          v-model="filterText"
          icon="i-lucide-search"
          :placeholder="t('nuxtUiMongocamp.roles.searchPlaceholder')"
          :size="ui.controlSize"
          class="flex-1 max-w-xs"
          @input="onFilterInput"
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
            @click="fetchRoles"
          />
        </UTooltip>
        <slot name="toolbar" />
        <UButton
          icon="i-lucide-plus"
          :label="t('nuxtUiMongocamp.roles.addRole')"
          @click="isAddModalOpen = true"
        />
      </div>
    </div>

    <MongocampErrorAlert
      :error="loadError"
      @retry="fetchRoles"
    />

    <MongocampBulkDelete
      :selected="selectedRoleNames"
      :deleting="bulkDeleting"
      :error="bulkError"
      @open="bulkError = ''"
      @clear="rowSelection = {}"
      @confirm="handleBulkDelete"
    />

    <UTable
      v-model:sorting="sorting"
      v-model:row-selection="rowSelection"
      v-model:pagination="pagination"
      data-mongocamp-part="table"
      :pagination-options="paginationOptions"
      :get-row-id="(row: Role) => row.name"
      :row-selection-options="{ enableRowSelection: canSelectRole }"
      :data="roles"
      :columns="columns"
      :loading="loading"
    >
      <template #empty>
        <MongocampEmptyState
          v-if="!loadError"
          :title="t('nuxtUiMongocamp.empty.roles')"
        />
      </template>
    </UTable>
    <div
      v-if="paged"
      class="flex justify-end"
    >
      <UPagination
        v-model:page="page"
        :total="roles.length"
        :items-per-page="pageSize"
      />
    </div>

    <!-- Add Role Modal -->
    <UModal
      v-model:open="isAddModalOpen"
      :title="t('nuxtUiMongocamp.roles.addRole')"
    >
      <template #body>
        <FUDataEdit
          :data="newRole"
          :schema="addRoleSchema"
          :submit-label="t('nuxtUiMongocamp.roles.addRole')"
          submit-icon="i-lucide-plus"
          @data-saved="handleAddRole"
        />
        <p
          v-if="errorMessage"
          class="mt-2 text-sm text-error-500"
        >
          {{ errorMessage }}
        </p>
      </template>
    </UModal>

    <!-- Edit Role Modal -->
    <UModal
      v-model:open="isEditModalOpen"
      :title="t('nuxtUiMongocamp.roles.editRoleTitle', { roleName: editRole.roleName })"
    >
      <template #body>
        <FUDataEdit
          :data="editRole"
          :schema="editRoleSchema"
          :submit-label="t('nuxtUiMongocamp.common.saveChanges')"
          submit-icon="i-lucide-save"
          @data-saved="handleEditRole"
        />
        <p
          v-if="errorMessage"
          class="mt-2 text-sm text-error-500"
        >
          {{ errorMessage }}
        </p>
      </template>
    </UModal>

    <!-- Clone Role Modal -->
    <UModal
      v-model:open="isCloneModalOpen"
      :title="t('nuxtUiMongocamp.roles.cloneRoleTitle', { roleName: cloneSource })"
    >
      <template #body>
        <p class="mb-3 text-sm text-muted">
          {{ t('nuxtUiMongocamp.roles.cloneRoleHint', { count: cloneGrants.length }) }}
        </p>
        <FUDataEdit
          :data="cloneRole"
          :schema="cloneRoleSchema"
          :submit-label="t('nuxtUiMongocamp.roles.cloneRole')"
          submit-icon="i-lucide-copy"
          @data-saved="handleCloneRole"
        />
        <UAlert
          v-if="cloneError"
          class="mt-3"
          color="error"
          :variant="ui.alert.variant"
          icon="i-lucide-circle-alert"
          :description="cloneError"
        />
      </template>
    </UModal>

    <!-- Delete Confirmation Modal -->
    <UModal
      v-model:open="isDeleteModalOpen"
      :title="t('nuxtUiMongocamp.roles.deleteRoleTitle')"
      :ui="{ footer: ui.modal.footer }"
    >
      <template #body>
        <p>{{ t('nuxtUiMongocamp.roles.confirmDelete', { roleName: roleToDelete }) }}</p>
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
          :loading="deleting"
          @click="handleDeleteRole"
        />
      </template>
    </UModal>

    <USlideover
      v-model:open="isDetailOpen"
      :title="t('nuxtUiMongocamp.roles.detailsTitle', { roleName: detail?.name ?? '' })"
      :ui="{ content: ui.modal.md }"
    >
      <template #body>
        <div
          v-if="detail"
          class="flex flex-col gap-4"
        >
          <div class="flex items-center gap-2">
            <UBadge
              :label="detail.isAdmin ? t('nuxtUiMongocamp.common.admin') : t('nuxtUiMongocamp.common.standard')"
              :color="detail.isAdmin ? 'primary' : 'neutral'"
              :variant="ui.badge.variant"
            />
          </div>
          <section class="flex flex-col gap-2">
            <h3 class="text-sm font-semibold">
              {{ t('nuxtUiMongocamp.roles.detailsGrants') }}
            </h3>
            <MongocampGrantList :grants="detail.grants" />
          </section>
        </div>
      </template>
    </USlideover>
  </div>
</template>
