<script setup lang='ts'>
import { computed, reactive, ref, resolveComponent } from 'vue'
import { useI18n, useMongocampAccount, useMongocampError, useMongocampProxyMode, useToast } from '#imports'
import type { UserProfile } from '@sfxcode/nuxt-mongocamp-server'
import { useMongocampUi } from '../composables/useMongocampUi'
import { lastLoginTime } from '../utils/userFields'
import { useMongocampSessions } from '../composables/useMongocampSessions'
import type { SessionRow } from '../utils/sessions'

const props = defineProps<{
  // hide the Sessions card (server 3.0, `AUTH_SESSIONS=true`; it is hidden anyway when the server has no sessions)
  hideSessions?: boolean
}>()

const { t } = useI18n()
const ui = useMongocampUi()
const { fetchProfile, changePassword, regenerateApiKey, updateDisplayName } = useMongocampAccount()
const toast = useToast()
// In server proxy mode the profile is the api key's own user: a new password or api key there would cut off the proxy
const isProxyMode = useMongocampProxyMode()

const UBadge = resolveComponent('UBadge')

const profile = ref<UserProfile | null>(null)
const loading = ref(false)

const loadError = ref<unknown>(null)

async function loadProfile() {
  loading.value = true
  loadError.value = null
  try {
    profile.value = await fetchProfile()
  }
  catch (e: unknown) {
    loadError.value = e
  }
  finally {
    loading.value = false
  }
}

const passwordData = ref({ currentPassword: '', password: '' })

const passwordSchema = reactive([
  {
    // server 3.6: the own password and api key can only be changed with the current password
    $formkit: 'nuxtUIInput',
    name: 'currentPassword',
    label: t('nuxtUiMongocamp.account.currentPassword'),
    inputType: 'password',
    validation: 'required',
  },
  {
    $formkit: 'nuxtUIInput',
    name: 'password',
    label: t('nuxtUiMongocamp.account.newPassword'),
    inputType: 'password',
    validation: 'required|length:3',
  },
])

async function handleChangePassword() {
  const success = await changePassword(passwordData.value.password, passwordData.value.currentPassword)
  if (success) {
    passwordData.value = { currentPassword: '', password: '' }
  }
}

const isRegenerateModalOpen = ref(false)
const newApiKey = ref<string | null>(null)

// server 3.6: a new api key needs the current password (typed in the dialog, never kept)
const regeneratePassword = ref('')
const regenerateError = ref('')
const regenerating = ref(false)

function openRegenerateModal() {
  regeneratePassword.value = ''
  regenerateError.value = ''
  isRegenerateModalOpen.value = true
}

function closeRegenerateModal() {
  isRegenerateModalOpen.value = false
  regeneratePassword.value = ''
}

async function handleRegenerateApiKey() {
  if (!regeneratePassword.value || regenerating.value) return
  regenerating.value = true
  regenerateError.value = ''
  try {
    newApiKey.value = await regenerateApiKey(regeneratePassword.value)
    closeRegenerateModal()
  }
  catch (e) {
    regenerateError.value = (await describeServerError(e, 'nuxtUiMongocamp.account.regenerateFailed')).message
  }
  finally {
    regenerating.value = false
  }
}

async function copyApiKey() {
  if (!newApiKey.value) return
  await navigator.clipboard.writeText(newApiKey.value)
  toast.add({ title: t('nuxtUiMongocamp.account.copiedTitle'), description: t('nuxtUiMongocamp.account.copiedDescription'), color: 'success' })
}

function dismissApiKey() {
  newApiKey.value = null
}

// Own display name (server 3.1 `PATCH /auth/profile`); not in proxy mode (the profile is the api key's user)
const editingName = ref(false)
const nameDraft = ref('')
const savingName = ref(false)
const nameError = ref('')

function startNameEdit() {
  nameDraft.value = profile.value?.displayName ?? ''
  nameError.value = ''
  editingName.value = true
}

async function saveName() {
  if (savingName.value) return
  savingName.value = true
  nameError.value = ''
  try {
    profile.value = await updateDisplayName(nameDraft.value)
    editingName.value = false
    toast.add({ title: t('nuxtUiMongocamp.account.displayNameSaved'), color: 'success' })
  }
  catch (e: unknown) {
    nameError.value = (await describeServerError(e, 'nuxtUiMongocamp.account.displayNameFailed')).message
  }
  finally {
    savingName.value = false
  }
}

// Own sessions (server 3.0): `null` = the server has no sessions ⇒ no card. Never in proxy mode (no login there).
const { list: listSessions, revoke: revokeSession, revokeOthers } = useMongocampSessions()
const { describeServerError } = useMongocampError()
const sessions = ref<SessionRow[] | null>(null)
const sessionsLoading = ref(false)
const sessionsError = ref('')
const revoking = ref<string | null>(null)
const otherSessions = computed(() => (sessions.value ?? []).filter(row => !row.current).length)

async function loadSessions() {
  sessionsLoading.value = true
  sessionsError.value = ''
  try {
    sessions.value = await listSessions()
  }
  catch (e: unknown) {
    sessions.value = sessions.value ?? []
    sessionsError.value = (await describeServerError(e)).message
  }
  finally {
    sessionsLoading.value = false
  }
}

async function endSession(id: string | 'others') {
  if (revoking.value) return
  revoking.value = id
  let failure = ''
  try {
    if (id === 'others') await revokeOthers(sessions.value ?? [])
    else await revokeSession(id)
    toast.add({ title: t(id === 'others' ? 'nuxtUiMongocamp.account.sessionsOthersEnded' : 'nuxtUiMongocamp.account.sessionEnded'), color: 'success' })
  }
  catch (e: unknown) {
    failure = (await describeServerError(e)).message
  }
  // reload either way (some of the others may be ended); the reason of a refusal stays after the reload
  await loadSessions()
  revoking.value = null
  if (failure) sessionsError.value = failure
}

function formatTime(ms: number): string {
  return ms ? new Date(ms).toLocaleString() : '—'
}

loadProfile()
if (!isProxyMode && !props.hideSessions) void loadSessions()
</script>

<template>
  <div class="mongocamp-account flex flex-col gap-4">
    <USkeleton
      v-if="loading"
      class="h-32 w-full"
    />

    <MongocampErrorAlert
      v-else-if="loadError"
      :error="loadError"
      @retry="loadProfile"
    />

    <UCard v-else-if="profile">
      <template #header>
        <span class="font-semibold">{{ t('nuxtUiMongocamp.account.heading') }}</span>
      </template>
      <div class="flex flex-col gap-3">
        <div>
          <div class="text-sm text-muted">
            {{ t('nuxtUiMongocamp.account.user') }}
          </div>
          <div class="text-lg font-medium">
            {{ profile.user }}
          </div>
          <div
            v-if="editingName"
            class="mt-1 flex flex-col gap-2"
            data-test="account-display-name-edit"
          >
            <div class="flex items-center gap-2">
              <UInput
                v-model="nameDraft"
                :size="ui.controlSize"
                :placeholder="t('nuxtUiMongocamp.users.displayName')"
                :aria-label="t('nuxtUiMongocamp.users.displayName')"
                class="flex-1"
                maxlength="200"
                @keydown.enter.prevent="saveName"
              />
              <UButton
                :label="t('nuxtUiMongocamp.common.save')"
                icon="i-lucide-save"
                v-bind="ui.compactButton"
                :loading="savingName"
                data-test="account-display-name-save"
                @click="saveName"
              />
              <UButton
                :label="t('nuxtUiMongocamp.common.cancel')"
                v-bind="ui.dialogCancel"
                :disabled="savingName"
                @click="editingName = false"
              />
            </div>
            <div
              v-if="nameError"
              role="alert"
              class="text-sm text-error"
            >
              {{ nameError }}
            </div>
          </div>
          <div
            v-else-if="profile.displayName || !isProxyMode"
            class="flex items-center gap-1 text-sm"
          >
            <span
              v-if="profile.displayName"
              data-test="account-display-name"
            >{{ profile.displayName }}</span>
            <UButton
              v-if="!isProxyMode"
              :label="profile.displayName ? undefined : t('nuxtUiMongocamp.account.addDisplayName')"
              icon="i-lucide-pencil"
              v-bind="ui.compactButton"
              :aria-label="t('nuxtUiMongocamp.account.editDisplayName')"
              data-test="account-display-name-button"
              @click="startNameEdit"
            />
          </div>
        </div>
        <!-- server 3.0 user fields: shown, not edited here (an administrator changes them in the users list) -->
        <div
          v-if="profile.email"
          data-test="account-email"
        >
          <div class="text-sm text-muted mb-1">
            {{ t('nuxtUiMongocamp.users.emailAddress') }}
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <span>{{ profile.email }}</span>
            <UBadge
              :label="profile.emailVerified ? t('nuxtUiMongocamp.users.stateVerified') : t('nuxtUiMongocamp.users.stateUnverified')"
              :color="profile.emailVerified ? 'success' : 'warning'"
              :variant="ui.badge.variant"
            />
          </div>
        </div>
        <div
          v-if="lastLoginTime(profile.lastLoginAt)"
          data-test="account-last-login"
        >
          <div class="text-sm text-muted">
            {{ t('nuxtUiMongocamp.users.columnLastLogin') }}
          </div>
          <div class="tabular-nums">
            {{ new Date(lastLoginTime(profile.lastLoginAt)).toLocaleString() }}
          </div>
        </div>
        <div>
          <div class="text-sm text-muted mb-1">
            {{ t('nuxtUiMongocamp.account.role') }}
          </div>
          <UBadge
            :label="profile.isAdmin ? t('nuxtUiMongocamp.common.admin') : t('nuxtUiMongocamp.common.standard')"
            :color="profile.isAdmin ? 'primary' : 'neutral'"
            :variant="ui.badge.variant"
          />
        </div>
        <div>
          <div class="text-sm text-muted mb-1">
            {{ t('nuxtUiMongocamp.account.roles') }}
          </div>
          <div
            v-if="profile.roles?.length"
            class="flex flex-wrap gap-1"
          >
            <UBadge
              v-for="role in profile.roles"
              :key="role"
              :label="role"
              color="primary"
              :variant="ui.badge.variant"
            />
          </div>
          <span
            v-else
            class="text-dimmed"
          >—</span>
        </div>
      </div>
    </UCard>

    <UAlert
      v-if="isProxyMode"
      v-bind="ui.alert"
      color="info"
      icon="i-lucide-info"
      :description="t('nuxtUiMongocamp.account.proxyNote')"
    />

    <UCard v-if="!isProxyMode">
      <template #header>
        <span class="font-semibold">{{ t('nuxtUiMongocamp.account.changePasswordHeading') }}</span>
      </template>
      <FUDataEdit
        :data="passwordData"
        :schema="passwordSchema"
        :submit-label="t('nuxtUiMongocamp.account.changePassword')"
        submit-icon="i-lucide-save"
        @data-saved="handleChangePassword"
      />
    </UCard>

    <UCard v-if="!isProxyMode">
      <template #header>
        <span class="font-semibold">{{ t('nuxtUiMongocamp.account.apiKeyHeading') }}</span>
      </template>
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
          />
          <UButton
            icon="i-lucide-copy"
            :label="t('nuxtUiMongocamp.common.copy')"
            v-bind="ui.secondaryAction"
            @click="copyApiKey"
          />
        </div>
        <UButton
          :label="t('nuxtUiMongocamp.common.dismiss')"
          v-bind="ui.dialogCancel"
          class="self-start"
          @click="dismissApiKey"
        />
      </div>
      <div
        v-else
        class="flex items-center justify-between gap-4"
      >
        <p class="text-sm text-muted">
          {{ t('nuxtUiMongocamp.account.regenerateWarning') }}
        </p>
        <UButton
          :label="t('nuxtUiMongocamp.account.regenerateApiKey')"
          v-bind="{ ...ui.alertAction, color: 'error' }"
          icon="i-lucide-key-round"
          @click="openRegenerateModal"
        />
      </div>
    </UCard>

    <UCard
      v-if="!isProxyMode && !hideSessions && sessions !== null"
      data-test="account-sessions"
    >
      <template #header>
        <div class="flex items-center justify-between gap-2">
          <span class="font-semibold">{{ t('nuxtUiMongocamp.account.sessionsHeading') }}</span>
          <div class="flex items-center gap-2">
            <UButton
              v-if="otherSessions > 0"
              :label="t('nuxtUiMongocamp.account.sessionsEndOthers', { count: otherSessions })"
              v-bind="{ ...ui.alertAction, color: 'error' }"
              icon="i-lucide-log-out"
              :loading="revoking === 'others'"
              :disabled="revoking !== null && revoking !== 'others'"
              data-test="end-other-sessions"
              @click="endSession('others')"
            />
            <UTooltip :text="t('nuxtUiMongocamp.common.refresh')">
              <UButton
                icon="i-lucide-refresh-cw"
                v-bind="ui.iconButton"
                :loading="sessionsLoading"
                :aria-label="t('nuxtUiMongocamp.common.refresh')"
                @click="loadSessions"
              />
            </UTooltip>
          </div>
        </div>
      </template>
      <p class="text-sm text-muted mb-3">
        {{ t('nuxtUiMongocamp.account.sessionsHint') }}
      </p>
      <UAlert
        v-if="sessionsError"
        class="mb-3"
        data-test="sessions-error"
        color="error"
        :variant="ui.alert.variant"
        icon="i-lucide-circle-alert"
        :description="sessionsError"
      />
      <ul class="flex flex-col divide-y divide-default">
        <li
          v-for="row in sessions"
          :key="row.id"
          class="flex items-start justify-between gap-4 py-2"
          data-test="session-row"
        >
          <div class="flex flex-col gap-0.5 text-sm">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-medium">{{ row.device || t('nuxtUiMongocamp.account.sessionUnknownDevice') }}</span>
              <UBadge
                v-if="row.current"
                :label="t('nuxtUiMongocamp.account.sessionCurrent')"
                color="primary"
                :variant="ui.badge.variant"
              />
              <span
                v-if="row.ip"
                class="text-muted tabular-nums"
              >{{ row.ip }}</span>
            </div>
            <span class="text-muted tabular-nums">
              {{ t('nuxtUiMongocamp.account.sessionTimes', { lastUsed: formatTime(row.lastUsedAt), created: formatTime(row.createdAt), expires: formatTime(row.expiresAt) }) }}
            </span>
          </div>
          <UButton
            v-if="!row.current"
            :label="t('nuxtUiMongocamp.account.sessionEnd')"
            v-bind="{ ...ui.compactButton, color: 'error' }"
            icon="i-lucide-log-out"
            :loading="revoking === row.id"
            :disabled="revoking !== null && revoking !== row.id"
            @click="endSession(row.id)"
          />
        </li>
      </ul>
    </UCard>

    <UModal
      v-model:open="isRegenerateModalOpen"
      :title="t('nuxtUiMongocamp.account.regenerateApiKey')"
      :ui="{ footer: ui.modal.footer }"
    >
      <template #body>
        <p>{{ t('nuxtUiMongocamp.account.confirmRegenerate') }}</p>
        <UFormField
          :label="t('nuxtUiMongocamp.account.currentPassword')"
          class="mt-4"
        >
          <UInput
            v-model="regeneratePassword"
            type="password"
            autocomplete="current-password"
            class="w-full"
            data-test="regenerate-password"
            @keydown.enter="handleRegenerateApiKey"
          />
        </UFormField>
        <UAlert
          v-if="regenerateError"
          class="mt-4"
          color="error"
          :variant="ui.alert.variant"
          icon="i-lucide-circle-alert"
          :description="regenerateError"
          data-test="regenerate-error"
        />
      </template>
      <template #footer>
        <UButton
          :label="t('nuxtUiMongocamp.common.cancel')"
          v-bind="ui.dialogCancel"
          @click="closeRegenerateModal"
        />
        <UButton
          :label="t('nuxtUiMongocamp.account.regenerate')"
          v-bind="ui.dangerAction"
          icon="i-lucide-key-round"
          :disabled="!regeneratePassword"
          :loading="regenerating"
          data-test="regenerate-confirm"
          @click="handleRegenerateApiKey"
        />
      </template>
    </UModal>
  </div>
</template>
