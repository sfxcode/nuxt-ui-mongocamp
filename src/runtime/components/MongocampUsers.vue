<script setup lang='ts'>
import { computed, h, reactive, ref, resolveComponent, watch } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import type { Column } from '@tanstack/vue-table'
import type { Grant, UserProfile } from '@sfxcode/nuxt-mongocamp-server'
import { useI18n, useMongocampError, useMongocampProxyMode, useMongocampSelf, useToast } from '#imports'
import useMongocampAdmin from '../composables/useMongocampAdmin'
import { runBulkDelete } from '../utils/bulkDelete'
import { createSelectColumn } from '../utils/createSelectColumn'
import { createListPagination } from '../utils/listPagination'
import { useMongocampAdminGate } from '../composables/useMongocampAdminGate'
import { useMongocampUi } from '../composables/useMongocampUi'

interface RoleItem {
  value: string
  label: string
}

const props = defineProps<{
  // hide the component's own heading, e.g. when the page around it already shows a title
  hideHeading?: boolean
  // 'email' (default) checks a new user id as an email address; 'text' takes any MongoCamp user id (e.g. `reporting`)
  userIdType?: 'email' | 'text'
  // hide the component's own reload button, e.g. when the page calls the exposed `refresh()` from its own header
  hideRefresh?: boolean
}>()

const emit = defineEmits<{
  // a write went through and the list was reloaded
  changed: []
}>()

const { t } = useI18n()
const ui = useMongocampUi()
const { listUsers, addUser, deleteUser, updateUserRoles, updateUserPassword, listRoles, regenerateUserApiKey } = useMongocampAdmin()
const toast = useToast()

const users = ref<UserProfile[]>([])
const loading = ref(false)
const filterText = ref('')
const sorting = ref<{ id: string, desc: boolean }[]>([])
const { pagination, options: paginationOptions, page, paged, reset: resetPage, pageSize } = createListPagination(() => users.value.length)
let filterTimer: ReturnType<typeof setTimeout> | undefined
const isAddModalOpen = ref(false)
const isEditModalOpen = ref(false)
const isDeleteModalOpen = ref(false)
const userToDelete = ref('')
const errorMessage = ref('')

const newUser = ref<{ userId: string, password: string, roles: RoleItem[] }>({
  userId: '',
  password: '',
  roles: [],
})

const editUser = ref<{ userId: string, password: string, roles: RoleItem[] }>({
  userId: '',
  password: '',
  roles: [],
})

const addUserSchema = reactive([
  {
    $formkit: 'nuxtUIInput',
    name: 'userId',
    label: props.userIdType === 'text' ? t('nuxtUiMongocamp.users.columnUser') : t('nuxtUiMongocamp.users.email'),
    validation: props.userIdType === 'text' ? 'required' : 'required|email',
  },
  {
    $formkit: 'nuxtUIInput',
    name: 'password',
    label: t('nuxtUiMongocamp.users.password'),
    inputType: 'password',
    validation: 'required|length:3',
  },
  {
    $formkit: 'nuxtUIListbox',
    name: 'roles',
    label: t('nuxtUiMongocamp.users.roles'),
    displayMode: 'transfer',
    options: [] as RoleItem[],
    filter: true,
    class: 'h-60',
    transferHeaderClass: 'text-sm text-muted font-medium',
    transferAll: true,
    transferLeftHeaderText: t('nuxtUiMongocamp.users.available'),
    transferRightHeaderText: t('nuxtUiMongocamp.users.assigned'),
  },
])

const editUserSchema = reactive([
  {
    $formkit: 'nuxtUIInput',
    name: 'password',
    label: t('nuxtUiMongocamp.users.newPassword'),
    inputType: 'password',
    validation: 'length:3,100',
    help: t('nuxtUiMongocamp.users.newPasswordHelp'),
  },
  {
    $formkit: 'nuxtUIListbox',
    name: 'roles',
    label: t('nuxtUiMongocamp.users.roles'),
    displayMode: 'transfer',
    filter: true,
    class: 'h-60',
    transferHeaderClass: 'text-sm text-muted font-medium',
    options: [] as RoleItem[],
    transferAll: true,
    transferLeftHeaderText: t('nuxtUiMongocamp.users.available'),
    transferRightHeaderText: t('nuxtUiMongocamp.users.assigned'),
  },
])

const loadError = ref<unknown>(null)

const { describeError, describeServerError } = useMongocampError()
// "me": the signed-in user, or in server proxy mode the user that owns the api key — deleting it or giving it a new key
// would end the own session / cut off the proxy
const self = useMongocampSelf()
const isProxyMode = useMongocampProxyMode()
// proxy mode, the key's user not known yet: the destructive actions wait on every row
const selfPending = computed(() => self.status.value === 'idle' || self.status.value === 'loading')
const selfHint = computed(() => (isProxyMode ? t('nuxtUiMongocamp.users.keyUserHint') : t('nuxtUiMongocamp.bulk.cannotSelectSelf')))
const rowSelection = ref<Record<string, boolean>>({})
const selectedUserIds = computed(() => Object.keys(rowSelection.value).filter(id => rowSelection.value[id]))
const bulkDeleting = ref(false)
const bulkError = ref('')

// Deleting yourself would end your own session, so the signed-in user is protected everywhere a delete can
// start: not selectable for bulk delete (not even via select-all) and no row delete button.
function isSelf(userId: string): boolean {
  const me = self.userId.value
  return me !== '' && userId === me
}

function canSelectUser(row: { original: UserProfile }): boolean {
  return !selfPending.value && !isSelf(row.original.user)
}

async function handleBulkDelete() {
  bulkDeleting.value = true
  bulkError.value = ''
  const ids = [...selectedUserIds.value]
  try {
    const { failed } = await runBulkDelete(ids, id => deleteUser(id))
    await fetchUsers()
    emit('changed')
    if (failed.length > 0) {
      // keep only what is still there selected, and say why
      rowSelection.value = Object.fromEntries(failed.map(f => [f.item, true]))
      bulkError.value = t('nuxtUiMongocamp.bulk.partialFailure', { failed: failed.length, total: ids.length, reason: describeError(failed[0]!.error).message })
    }
  }
  finally {
    bulkDeleting.value = false
  }
}

const { blocked, message } = useMongocampAdminGate()
async function fetchUsers() {
  loading.value = true
  loadError.value = null
  // a reload can change which rows exist, so a stale selection must never survive it
  rowSelection.value = {}
  try {
    users.value = await listUsers(filterText.value)
  }
  catch (e: unknown) {
    loadError.value = e
    users.value = []
  }
  finally {
    loading.value = false
  }
}

function onFilterInput() {
  clearTimeout(filterTimer)
  filterTimer = setTimeout(() => {
    resetPage()
    fetchUsers()
  }, 300)
}

async function fetchRoles() {
  const roles = await listRoles()
  const items = roles.map(r => ({ value: r.name, label: r.name }))
  addUserSchema[2]!.options = items
  editUserSchema[1]!.options = items
}

async function handleAddUser() {
  errorMessage.value = ''
  try {
    const roles = newUser.value.roles.map(r => r.value)
    await addUser(newUser.value.userId, newUser.value.password, '', roles)
    isAddModalOpen.value = false
    newUser.value = { userId: '', password: '', roles: [] }
    await fetchUsers()
    emit('changed')
  }
  catch (e: unknown) {
    errorMessage.value = e instanceof Error ? e.message : t('nuxtUiMongocamp.users.errorAddUser')
  }
}

function openEdit(user: UserProfile) {
  editUser.value = {
    userId: user.user,
    password: '',
    roles: (user.roles ?? []).map(r => ({ value: r, label: r })),
  }
  isEditModalOpen.value = true
}

async function handleEditUser() {
  errorMessage.value = ''
  try {
    const roles = editUser.value.roles.map(r => r.value)
    await updateUserRoles(editUser.value.userId, roles)
    if (editUser.value.password) {
      await updateUserPassword(editUser.value.userId, editUser.value.password)
    }
    isEditModalOpen.value = false
    await fetchUsers()
    emit('changed')
  }
  catch (e: unknown) {
    errorMessage.value = e instanceof Error ? e.message : t('nuxtUiMongocamp.users.errorEditUser')
  }
}

const deleteError = ref('')
const deleting = ref(false)

function confirmDelete(userId: string) {
  userToDelete.value = userId
  deleteError.value = ''
  isDeleteModalOpen.value = true
}

// A refused delete must not close the modal: it stays open with the reason so the user can try again or cancel.
async function handleDeleteUser() {
  deleting.value = true
  deleteError.value = ''
  try {
    await deleteUser(userToDelete.value)
    isDeleteModalOpen.value = false
    await fetchUsers()
    emit('changed')
  }
  catch (e: unknown) {
    deleteError.value = (await describeServerError(e, 'nuxtUiMongocamp.users.errorDelete')).message
  }
  finally {
    deleting.value = false
  }
}

const UBadge = resolveComponent('UBadge')
// Regenerating another user's API key: confirm -> the new key is shown once. The key lives only in
// `newApiKey` and is dropped as soon as the modal closes; it is never stored or logged. The signed-in user
// has `MongocampAccount` for their own key (their session profile carries it), so they get no action here.
const isKeyModalOpen = ref(false)
const keyUser = ref('')
const newApiKey = ref<string | null>(null)
const keyBusy = ref(false)
const keyError = ref('')

function confirmRegenerateKey(userId: string) {
  keyUser.value = userId
  newApiKey.value = null
  keyError.value = ''
  isKeyModalOpen.value = true
}

async function handleRegenerateKey() {
  if (selfPending.value || isSelf(keyUser.value) || keyBusy.value) return
  keyBusy.value = true
  keyError.value = ''
  try {
    newApiKey.value = await regenerateUserApiKey(keyUser.value)
    // the list rows carry the old key; reload so nothing stale stays in memory
    await fetchUsers()
    emit('changed')
  }
  catch (e: unknown) {
    keyError.value = (await describeServerError(e)).message
  }
  finally {
    keyBusy.value = false
  }
}

async function copyNewApiKey() {
  if (!newApiKey.value) return
  await navigator.clipboard.writeText(newApiKey.value)
  toast.add({ title: t('nuxtUiMongocamp.account.copiedTitle'), description: t('nuxtUiMongocamp.account.copiedDescription'), color: 'success' })
}

watch(isKeyModalOpen, (isOpen) => {
  if (isOpen) return
  newApiKey.value = null
  keyError.value = ''
})

// Read-only details of a user, rendered from the list row (`getUser` was verified to return exactly the
// same object, so there is nothing to fetch). It works on a copy so the table row is never touched, and it
// deliberately leaves out `apiKey`, which the row carries but nothing here needs to show.
interface UserDetail {
  user: string
  isAdmin: boolean
  roles: string[]
  grants: Grant[]
}

const isDetailOpen = ref(false)
const detail = ref<UserDetail | null>(null)

function openDetail(user: UserProfile) {
  detail.value = {
    user: user.user,
    isAdmin: user.isAdmin,
    roles: [...(user.roles ?? [])],
    grants: (user.grants ?? []).map(g => ({ ...g })),
  }
  isDetailOpen.value = true
}

const UButton = resolveComponent('UButton')
const UTooltip = resolveComponent('UTooltip')
const UCheckbox = resolveComponent('UCheckbox')

function withTooltip(text: string, node: ReturnType<typeof h>) {
  return h(UTooltip, { text }, { default: () => node })
}

function sortHeader(column: Column<UserProfile>, label: string) {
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

// A disabled button swallows hover events, so for the signed-in user the explanation sits on a wrapper
// (a native tooltip) instead of the usual UTooltip.
function deleteButton(userId: string) {
  const button = (disabled: boolean) => h(UButton, {
    'icon': 'i-lucide-trash-2',
    ...ui.value.iconButton,
    'color': 'error',
    'aria-label': t('nuxtUiMongocamp.users.deleteUserTooltip'),
    disabled,
    'onClick': () => confirmDelete(userId),
  })
  if (isSelf(userId)) {
    return h('span', { class: 'inline-flex', title: selfHint.value }, [button(true)])
  }
  if (selfPending.value) return button(true)
  return withTooltip(t('nuxtUiMongocamp.users.deleteUserTooltip'), button(false))
}

// Proxy mode: the roles of the api key's user decide what the app may do — its row has no edit (session mode: unchanged)
function editButton(user: UserProfile) {
  const button = (disabled: boolean) => h(UButton, {
    'icon': 'i-lucide-pencil',
    ...ui.value.iconButton,
    'aria-label': t('nuxtUiMongocamp.users.editUserTooltip'),
    disabled,
    'onClick': () => openEdit(user),
  })
  if (isProxyMode && isSelf(user.user)) return h('span', { class: 'inline-flex', title: selfHint.value }, [button(true)])
  return withTooltip(t('nuxtUiMongocamp.users.editUserTooltip'), button(false))
}

const columns = computed<TableColumn<UserProfile>[]>(() => [
  createSelectColumn<UserProfile>(UCheckbox, {
    selectAll: t('nuxtUiMongocamp.bulk.selectAll'),
    selectRow: t('nuxtUiMongocamp.bulk.selectRow'),
    unselectable: selfHint.value,
  }),
  {
    accessorKey: 'user',
    header: ({ column }) => sortHeader(column, t('nuxtUiMongocamp.users.columnUser')),
  },
  {
    accessorKey: 'isAdmin',
    header: ({ column }) => sortHeader(column, t('nuxtUiMongocamp.users.columnAdmin')),
    cell: ({ row }) =>
      h(UBadge, {
        label: row.original.isAdmin ? t('nuxtUiMongocamp.users.roleAdmin') : t('nuxtUiMongocamp.users.roleUser'),
        color: row.original.isAdmin ? 'primary' : 'neutral',
        variant: ui.value.badge.variant,
      }),
  },
  {
    accessorKey: 'roles',
    header: t('nuxtUiMongocamp.users.columnRoles'),
    cell: ({ row }) => {
      const roles = row.original.roles ?? []
      if (!roles.length)
        return h('span', { class: 'text-dimmed' }, '—')
      return h(
        'div',
        { class: 'flex flex-wrap gap-1' },
        roles.map(role => h(UBadge, { label: role, color: 'primary', variant: ui.value.badge.variant })),
      )
    },
  },
  {
    id: 'actions',
    header: '',
    cell: ({ row }) =>
      h('div', { 'class': 'flex gap-1 justify-end', 'data-mongocamp-part': 'row-actions' }, [
        withTooltip(t('nuxtUiMongocamp.users.detailsTooltip'), h(UButton, {
          'icon': 'i-lucide-info',
          ...ui.value.iconButton,
          'aria-label': t('nuxtUiMongocamp.users.detailsTooltip'),
          'onClick': () => openDetail(row.original),
        })),
        editButton(row.original),
        isSelf(row.original.user)
          ? null
          : withTooltip(t('nuxtUiMongocamp.users.regenerateKeyTooltip'), h(UButton, {
              'icon': 'i-lucide-key-round',
              ...ui.value.iconButton,
              'color': 'warning',
              'aria-label': t('nuxtUiMongocamp.users.regenerateKeyTooltip'),
              'disabled': selfPending.value,
              'onClick': () => confirmRegenerateKey(row.original.user),
            })),
        deleteButton(row.original.user),
      ]),
  },
])

if (!blocked.value) {
  fetchUsers()
  fetchRoles()
  void self.load()
}

defineExpose({ refresh: fetchUsers })
</script>

<template>
  <MongocampEmptyState
    v-if="blocked"
    class="mongocamp-users"
    icon="i-lucide-shield-alert"
    :title="message"
    data-test="admin-only"
  />
  <div
    v-else
    class="mongocamp-users flex flex-col gap-4"
  >
    <div class="flex items-center justify-between gap-4">
      <h2
        v-if="!hideHeading"
        data-mongocamp-part="heading"
        class="text-xl font-semibold"
      >
        {{ t('nuxtUiMongocamp.users.heading') }}
      </h2>
      <div
        data-mongocamp-part="toolbar"
        class="flex flex-1 items-center gap-2"
      >
        <UInput
          v-model="filterText"
          icon="i-lucide-search"
          :placeholder="t('nuxtUiMongocamp.users.searchPlaceholder')"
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
            @click="fetchUsers"
          />
        </UTooltip>
        <slot name="toolbar" />
        <UButton
          icon="i-lucide-plus"
          :label="t('nuxtUiMongocamp.users.addUser')"
          @click="isAddModalOpen = true"
        />
      </div>
    </div>

    <MongocampErrorAlert
      :error="loadError"
      @retry="fetchUsers"
    />

    <MongocampBulkDelete
      :selected="selectedUserIds"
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
      :get-row-id="(row: UserProfile) => row.user"
      :row-selection-options="{ enableRowSelection: canSelectUser }"
      :data="users"
      :columns="columns"
      :loading="loading"
    >
      <template #empty>
        <MongocampEmptyState
          v-if="!loadError"
          :title="t('nuxtUiMongocamp.empty.users')"
        />
      </template>
    </UTable>
    <div
      v-if="paged"
      class="flex justify-end"
    >
      <UPagination
        v-model:page="page"
        :total="users.length"
        :items-per-page="pageSize"
      />
    </div>

    <!-- Add User Modal -->
    <UModal
      v-model:open="isAddModalOpen"
      :title="t('nuxtUiMongocamp.users.addUser')"
    >
      <template #body>
        <FUDataEdit
          :data="newUser"
          :schema="addUserSchema"
          :submit-label="t('nuxtUiMongocamp.users.addUser')"
          submit-icon="i-lucide-plus"
          @data-saved="handleAddUser"
        />
        <p
          v-if="errorMessage"
          class="mt-2 text-sm text-error-500"
        >
          {{ errorMessage }}
        </p>
      </template>
    </UModal>

    <!-- Edit User Modal -->
    <UModal
      v-model:open="isEditModalOpen"
      :title="t('nuxtUiMongocamp.users.editUserTitle', { userId: editUser.userId })"
    >
      <template #body>
        <FUDataEdit
          :data="editUser"
          :schema="editUserSchema"
          :submit-label="t('nuxtUiMongocamp.common.saveChanges')"
          submit-icon="i-lucide-save"
          @data-saved="handleEditUser"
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
      :title="t('nuxtUiMongocamp.users.deleteUserTitle')"
      :ui="{ footer: ui.modal.footer }"
    >
      <template #body>
        <p>{{ t('nuxtUiMongocamp.users.confirmDelete', { userId: userToDelete }) }}</p>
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
          @click="handleDeleteUser"
        />
      </template>
    </UModal>

    <UModal
      v-model:open="isKeyModalOpen"
      :title="t('nuxtUiMongocamp.users.regenerateKeyTitle', { userId: keyUser })"
      :dismissible="!keyBusy"
      :ui="{ footer: ui.modal.footer }"
    >
      <template #body>
        <div
          v-if="newApiKey"
          class="flex flex-col gap-2"
        >
          <p class="text-sm text-warning-500">
            {{ t('nuxtUiMongocamp.account.apiKeyOnceWarning') }}
          </p>
          <div class="flex items-center gap-2">
            <UInput
              :model-value="newApiKey"
              readonly
              class="flex-1 font-mono text-xs"
              :aria-label="t('nuxtUiMongocamp.users.newApiKeyLabel')"
            />
            <UButton
              icon="i-lucide-copy"
              :label="t('nuxtUiMongocamp.common.copy')"
              v-bind="ui.secondaryAction"
              @click="copyNewApiKey"
            />
          </div>
        </div>
        <template v-else>
          <p>{{ t('nuxtUiMongocamp.users.confirmRegenerateKey', { userId: keyUser }) }}</p>
          <UAlert
            v-if="keyError"
            class="mt-3"
            color="error"
            :variant="ui.alert.variant"
            icon="i-lucide-circle-alert"
            :description="keyError"
          />
        </template>
      </template>
      <template #footer>
        <template v-if="newApiKey">
          <UButton
            :label="t('nuxtUiMongocamp.common.dismiss')"
            @click="isKeyModalOpen = false"
          />
        </template>
        <template v-else>
          <UButton
            :label="t('nuxtUiMongocamp.common.cancel')"
            v-bind="ui.dialogCancel"
            :disabled="keyBusy"
            @click="isKeyModalOpen = false"
          />
          <UButton
            :label="t('nuxtUiMongocamp.account.regenerate')"
            v-bind="ui.dangerAction"
            icon="i-lucide-key-round"
            :loading="keyBusy"
            @click="handleRegenerateKey"
          />
        </template>
      </template>
    </UModal>

    <USlideover
      v-model:open="isDetailOpen"
      :title="t('nuxtUiMongocamp.users.detailsTitle', { userId: detail?.user ?? '' })"
      :ui="{ content: ui.modal.md }"
    >
      <template #body>
        <div
          v-if="detail"
          class="flex flex-col gap-4"
        >
          <div class="flex items-center gap-2">
            <UBadge
              :label="detail.isAdmin ? t('nuxtUiMongocamp.users.roleAdmin') : t('nuxtUiMongocamp.users.roleUser')"
              :color="detail.isAdmin ? 'primary' : 'neutral'"
              :variant="ui.badge.variant"
            />
          </div>
          <section class="flex flex-col gap-2">
            <h3 class="text-sm font-semibold">
              {{ t('nuxtUiMongocamp.users.detailsRoles') }}
            </h3>
            <div
              v-if="detail.roles.length"
              class="flex flex-wrap gap-1"
            >
              <UBadge
                v-for="role in detail.roles"
                :key="role"
                :label="role"
                color="primary"
                :variant="ui.badge.variant"
              />
            </div>
            <p
              v-else
              class="text-sm text-dimmed"
            >
              {{ t('nuxtUiMongocamp.users.detailsNoRoles') }}
            </p>
          </section>
          <section class="flex flex-col gap-2">
            <h3 class="text-sm font-semibold">
              {{ t('nuxtUiMongocamp.users.detailsGrants') }}
            </h3>
            <MongocampGrantList :grants="detail.grants" />
          </section>
        </div>
      </template>
    </USlideover>
  </div>
</template>
