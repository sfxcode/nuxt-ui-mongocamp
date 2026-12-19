<script setup lang='ts'>
import { computed, h, reactive, ref, resolveComponent, watch } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import type { Column } from '@tanstack/vue-table'
import type { Grant, UserProfile } from '@sfxcode/nuxt-mongocamp-server'
import { useI18n, useMongocampError, useMongocampProxyMode, useMongocampSelf, useToast } from '#imports'
import useMongocampAdmin from '../composables/useMongocampAdmin'
import { actionsColumn } from '../utils/actionsColumn'
import { runBulkDelete } from '../utils/bulkDelete'
import { createSelectColumn } from '../utils/createSelectColumn'
import { createListPagination } from '../utils/listPagination'
import { useMongocampAdminGate } from '../composables/useMongocampAdminGate'
import { useMongocampUi } from '../composables/useMongocampUi'
import { useMongocampLimits } from '../composables/useMongocampLimits'
import { lastLoginTime, userFieldChanges, userFieldsForm, userStates, type UserFieldsForm } from '../utils/userFields'

interface RoleItem {
  value: string
  label: string
}

const props = withDefaults(defineProps<{
  // hide the component's own heading, e.g. when the page around it already shows a title
  hideHeading?: boolean
  // 'email' (default) checks a new user id as an email address; 'text' takes any MongoCamp user id (e.g. `reporting`)
  userIdType?: 'email' | 'text'
  // hide the component's own reload button, e.g. when the page calls the exposed `refresh()` from its own header
  hideRefresh?: boolean
  // **Invite user** (server 3.0, AUTH_REGISTRATION=invite): unset = follow the server's announced registration mode (3.1
  // capabilities), `true` / `false` force it
  invite?: boolean
}>(), {
  invite: undefined,
})

const emit = defineEmits<{
  // a write went through and the list was reloaded
  changed: []
}>()

const { t } = useI18n()
const ui = useMongocampUi()
const { listUsers, addUser, updateUser, setUserDisabled, inviteUser, deleteUser, updateUserRoles, updateUserPassword, listRoles, regenerateUserApiKey } = useMongocampAdmin()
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

const newUser = ref<{ userId: string, password: string, roles: RoleItem[], displayName: string, email: string }>({
  userId: '',
  password: '',
  roles: [],
  displayName: '',
  email: '',
})

// server 3.0 user fields: the form starts from the row, `editOriginal` is what the row had (only changes are sent)
const editUser = ref<{ userId: string, password: string, roles: RoleItem[] } & UserFieldsForm>({
  userId: '',
  password: '',
  roles: [],
  displayName: '',
  email: '',
  emailVerified: false,
})
const editOriginal = ref<UserFieldsForm>({ displayName: '', email: '', emailVerified: false })

const displayNameField = () => ({
  $formkit: 'nuxtUIInput',
  name: 'displayName',
  label: t('nuxtUiMongocamp.users.displayName'),
  validation: 'length:0,200',
})
const emailField = () => ({
  $formkit: 'nuxtUIInput',
  name: 'email',
  label: t('nuxtUiMongocamp.users.emailAddress'),
  inputType: 'email',
  validation: 'email',
  help: t('nuxtUiMongocamp.users.emailAddressHelp'),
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
  displayNameField(),
  emailField(),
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
  displayNameField(),
  emailField(),
  {
    $formkit: 'nuxtUISwitch',
    name: 'emailVerified',
    label: t('nuxtUiMongocamp.users.emailVerified'),
  },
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

// server 3.1 announces AUTH_REGISTRATION in the capabilities: without the prop, Invite follows it
const { authFeatures, load: loadCapabilities } = useMongocampLimits()
const showInvite = computed(() => props.invite ?? authFeatures.value?.registration === 'invite')

// Invitation (server 3.0): the user exists only once the link is used, so nothing is reloaded and `changed` is not emitted
const isInviteModalOpen = ref(false)
const invitation = ref<{ email: string, roles: RoleItem[] }>({ email: '', roles: [] })
const inviteError = ref('')
const inviteSchema = reactive([
  { ...emailField(), validation: 'required|email', help: t('nuxtUiMongocamp.users.inviteEmailHelp') },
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

function openInvite() {
  invitation.value = { email: '', roles: [] }
  inviteError.value = ''
  isInviteModalOpen.value = true
}

async function handleInvite() {
  inviteError.value = ''
  const email = invitation.value.email.trim()
  try {
    await inviteUser(email, invitation.value.roles.map(r => r.value))
    isInviteModalOpen.value = false
    toast.add({ title: t('nuxtUiMongocamp.users.invitedToast', { email }), description: t('nuxtUiMongocamp.users.invitedToastHint'), color: 'success' })
  }
  catch (e: unknown) {
    inviteError.value = (await describeServerError(e, 'nuxtUiMongocamp.users.errorInvite')).message
  }
}

async function fetchRoles() {
  const roles = await listRoles()
  const items = roles.map(r => ({ value: r.name, label: r.name }))
  for (const node of [...addUserSchema, ...editUserSchema, ...inviteSchema]) {
    if (node.name === 'roles') (node as { options: RoleItem[] }).options = items
  }
}

async function handleAddUser() {
  errorMessage.value = ''
  try {
    const roles = newUser.value.roles.map(r => r.value)
    await addUser(newUser.value.userId, newUser.value.password, '', roles, { displayName: newUser.value.displayName, email: newUser.value.email })
    isAddModalOpen.value = false
    newUser.value = { userId: '', password: '', roles: [], displayName: '', email: '' }
    await fetchUsers()
    emit('changed')
  }
  catch (e: unknown) {
    // server 3.0: an address another user has is a 409 (code 4093) with its own message
    errorMessage.value = (await describeServerError(e, 'nuxtUiMongocamp.users.errorAddUser')).message
  }
}

function openEdit(user: UserProfile) {
  editOriginal.value = userFieldsForm(user)
  errorMessage.value = ''
  editUser.value = {
    userId: user.user,
    password: '',
    roles: (user.roles ?? []).map(r => ({ value: r, label: r })),
    ...userFieldsForm(user),
  }
  isEditModalOpen.value = true
}

async function handleEditUser() {
  errorMessage.value = ''
  try {
    // the fields first: a taken address (409, code 4093) stops the save before roles or password change
    const changes = userFieldChanges(editOriginal.value, editUser.value)
    if (Object.keys(changes).length) {
      await updateUser(editUser.value.userId, changes)
      // a later failure (roles, password) must not send the same fields again
      editOriginal.value = userFieldsForm({ displayName: editUser.value.displayName.trim(), email: editUser.value.email.trim(), emailVerified: editUser.value.emailVerified })
    }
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
    errorMessage.value = (await describeServerError(e, 'nuxtUiMongocamp.users.errorEditUser')).message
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

// Disable / enable (server 3.0): a disabled user cannot log in (401, code 4013) and disabling revokes their tokens
// and sessions — so it is confirmed; enabling is not. Never on the signed-in user's (or the api key user's) row.
const isDisableModalOpen = ref(false)
const userToDisable = ref('')
const disableBusy = ref(false)
const disableError = ref('')

function confirmDisable(userId: string) {
  userToDisable.value = userId
  disableError.value = ''
  isDisableModalOpen.value = true
}

async function changeDisabled(userId: string, disabled: boolean): Promise<boolean> {
  if (selfPending.value || isSelf(userId)) return false
  try {
    await setUserDisabled(userId, disabled)
    toast.add({
      title: t(disabled ? 'nuxtUiMongocamp.users.disabledToast' : 'nuxtUiMongocamp.users.enabledToast', { userId }),
      color: 'success',
    })
    await fetchUsers()
    emit('changed')
    return true
  }
  catch (e: unknown) {
    const message = (await describeServerError(e, 'nuxtUiMongocamp.users.errorEditUser')).message
    if (disabled) disableError.value = message
    else toast.add({ title: t('nuxtUiMongocamp.users.errorEditUser'), description: message, color: 'error' })
    return false
  }
}

async function handleDisable() {
  if (disableBusy.value) return
  disableBusy.value = true
  disableError.value = ''
  try {
    if (await changeDisabled(userToDisable.value, true)) isDisableModalOpen.value = false
  }
  finally {
    disableBusy.value = false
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
  displayName: string
  email: string
  emailVerified: boolean
  disabled: boolean
  lastLogin: number
}

const isDetailOpen = ref(false)
const detail = ref<UserDetail | null>(null)

function openDetail(user: UserProfile) {
  detail.value = {
    user: user.user,
    isAdmin: user.isAdmin,
    roles: [...(user.roles ?? [])],
    grants: (user.grants ?? []).map(g => ({ ...g })),
    ...userFieldsForm(user),
    disabled: user.disabled === true,
    lastLogin: lastLoginTime(user.lastLoginAt),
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

function formatLastLogin(time: number): string {
  return time === 0 ? t('nuxtUiMongocamp.users.neverLoggedIn') : new Date(time).toLocaleString()
}

function stateBadges(user: UserProfile) {
  return userStates(user).map(state => h(UBadge, {
    label: t(state === 'disabled' ? 'nuxtUiMongocamp.users.stateDisabled' : 'nuxtUiMongocamp.users.stateUnverified'),
    color: state === 'disabled' ? 'error' : 'warning',
    variant: ui.value.badge.variant,
  }))
}

function disableButton(user: UserProfile) {
  if (isSelf(user.user)) return null
  const disabled = user.disabled === true
  const label = t(disabled ? 'nuxtUiMongocamp.users.enableTooltip' : 'nuxtUiMongocamp.users.disableTooltip')
  return withTooltip(label, h(UButton, {
    'icon': disabled ? 'i-lucide-user-check' : 'i-lucide-user-x',
    ...ui.value.iconButton,
    'color': disabled ? 'success' : 'warning',
    'aria-label': label,
    'disabled': selfPending.value,
    'onClick': () => (disabled ? changeDisabled(user.user, false) : confirmDisable(user.user)),
  }))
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
    // server 3.0: display name and e-mail under the id when they say something else
    cell: ({ row }) => {
      const { user, displayName, email } = row.original
      const extra = [displayName, email && email !== user ? email : undefined].filter(Boolean).join(' · ')
      return h('div', { class: 'flex flex-col' }, [
        h('span', user),
        extra ? h('span', { class: 'text-xs text-muted' }, extra) : null,
      ])
    },
  },
  // nobody disabled or unverified ⇒ a column of dashes says nothing
  ...(users.value.some(user => stateBadges(user).length > 0)
    ? [{
        id: 'state',
        header: t('nuxtUiMongocamp.users.columnState'),
        cell: ({ row }: { row: { original: UserProfile } }) =>
          h('div', { class: 'flex flex-wrap gap-1' }, stateBadges(row.original)),
      }]
    : []),
  {
    id: 'lastLogin',
    accessorFn: user => lastLoginTime(user.lastLoginAt),
    header: ({ column }) => sortHeader(column, t('nuxtUiMongocamp.users.columnLastLogin')),
    cell: ({ row }) => {
      const time = lastLoginTime(row.original.lastLoginAt)
      return h('span', { class: time === 0 ? 'text-muted' : 'tabular-nums' }, formatLastLogin(time))
    },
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
        return h('span', { class: 'text-muted' }, '—')
      return h(
        'div',
        { class: 'flex flex-wrap gap-1' },
        roles.map(role => h(UBadge, { label: role, color: 'primary', variant: ui.value.badge.variant })),
      )
    },
  },
  {
    ...actionsColumn(t('nuxtUiMongocamp.common.actions')),
    cell: ({ row }) =>
      h('div', { 'class': 'flex gap-1 justify-end', 'data-mongocamp-part': 'row-actions' }, [
        withTooltip(t('nuxtUiMongocamp.users.detailsTooltip'), h(UButton, {
          'icon': 'i-lucide-info',
          ...ui.value.iconButton,
          'aria-label': t('nuxtUiMongocamp.users.detailsTooltip'),
          'onClick': () => openDetail(row.original),
        })),
        editButton(row.original),
        disableButton(row.original),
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
  if (props.invite === undefined) void loadCapabilities()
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
        class="flex flex-1 flex-wrap items-center gap-2"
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
          v-if="showInvite"
          icon="i-lucide-mail-plus"
          :label="t('nuxtUiMongocamp.users.inviteUser')"
          v-bind="ui.secondaryAction"
          data-test="invite-user"
          @click="openInvite"
        />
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

    <UModal
      v-model:open="isInviteModalOpen"
      :title="t('nuxtUiMongocamp.users.inviteUser')"
    >
      <template #body>
        <FUDataEdit
          :data="invitation"
          :schema="inviteSchema"
          :submit-label="t('nuxtUiMongocamp.users.inviteSubmit')"
          submit-icon="i-lucide-send"
          @data-saved="handleInvite"
        />
        <UAlert
          v-if="inviteError"
          class="mt-3"
          color="error"
          :variant="ui.alert.variant"
          icon="i-lucide-circle-alert"
          :description="inviteError"
        />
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

    <UModal
      v-model:open="isDisableModalOpen"
      :title="t('nuxtUiMongocamp.users.disableTitle', { userId: userToDisable })"
      :dismissible="!disableBusy"
      :ui="{ footer: ui.modal.footer }"
    >
      <template #body>
        <p>{{ t('nuxtUiMongocamp.users.confirmDisable', { userId: userToDisable }) }}</p>
        <UAlert
          v-if="disableError"
          class="mt-3"
          color="error"
          :variant="ui.alert.variant"
          icon="i-lucide-circle-alert"
          :description="disableError"
        />
      </template>
      <template #footer>
        <UButton
          :label="t('nuxtUiMongocamp.common.cancel')"
          v-bind="ui.dialogCancel"
          :disabled="disableBusy"
          @click="isDisableModalOpen = false"
        />
        <UButton
          :label="t('nuxtUiMongocamp.users.disable')"
          v-bind="ui.dangerAction"
          icon="i-lucide-user-x"
          :loading="disableBusy"
          data-test="confirm-disable"
          @click="handleDisable"
        />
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
          <div class="flex flex-wrap items-center gap-2">
            <UBadge
              :label="detail.isAdmin ? t('nuxtUiMongocamp.users.roleAdmin') : t('nuxtUiMongocamp.users.roleUser')"
              :color="detail.isAdmin ? 'primary' : 'neutral'"
              :variant="ui.badge.variant"
            />
            <UBadge
              v-if="detail.disabled"
              :label="t('nuxtUiMongocamp.users.stateDisabled')"
              color="error"
              :variant="ui.badge.variant"
            />
          </div>
          <dl
            class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm"
            data-test="user-fields"
          >
            <dt class="text-muted">
              {{ t('nuxtUiMongocamp.users.displayName') }}
            </dt>
            <dd>{{ detail.displayName || '—' }}</dd>
            <dt class="text-muted">
              {{ t('nuxtUiMongocamp.users.emailAddress') }}
            </dt>
            <dd class="flex flex-wrap items-center gap-2">
              <span>{{ detail.email || '—' }}</span>
              <UBadge
                v-if="detail.email"
                :label="detail.emailVerified ? t('nuxtUiMongocamp.users.stateVerified') : t('nuxtUiMongocamp.users.stateUnverified')"
                :color="detail.emailVerified ? 'success' : 'warning'"
                :variant="ui.badge.variant"
              />
            </dd>
            <dt class="text-muted">
              {{ t('nuxtUiMongocamp.users.columnLastLogin') }}
            </dt>
            <dd class="tabular-nums">
              {{ formatLastLogin(detail.lastLogin) }}
            </dd>
          </dl>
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
              class="text-sm text-muted"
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
