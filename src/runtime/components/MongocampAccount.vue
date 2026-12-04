<script setup lang='ts'>
import { reactive, ref, resolveComponent } from 'vue'
import { useI18n, useMongocampAccount, useMongocampProxyMode, useToast } from '#imports'
import type { UserProfile } from '@sfxcode/nuxt-mongocamp-server'
import { useMongocampUi } from '../composables/useMongocampUi'
import { lastLoginTime } from '../utils/userFields'

const { t } = useI18n()
const ui = useMongocampUi()
const { fetchProfile, changePassword, regenerateApiKey } = useMongocampAccount()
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

const passwordData = ref({ password: '' })

const passwordSchema = reactive([
  {
    $formkit: 'nuxtUIInput',
    name: 'password',
    label: t('nuxtUiMongocamp.account.newPassword'),
    inputType: 'password',
    validation: 'required|length:3',
  },
])

async function handleChangePassword() {
  const success = await changePassword(passwordData.value.password)
  if (success) {
    passwordData.value = { password: '' }
  }
}

const isRegenerateModalOpen = ref(false)
const newApiKey = ref<string | null>(null)

function openRegenerateModal() {
  isRegenerateModalOpen.value = true
}

function closeRegenerateModal() {
  isRegenerateModalOpen.value = false
}

async function handleRegenerateApiKey() {
  newApiKey.value = await regenerateApiKey()
  isRegenerateModalOpen.value = false
}

async function copyApiKey() {
  if (!newApiKey.value) return
  await navigator.clipboard.writeText(newApiKey.value)
  toast.add({ title: t('nuxtUiMongocamp.account.copiedTitle'), description: t('nuxtUiMongocamp.account.copiedDescription'), color: 'success' })
}

function dismissApiKey() {
  newApiKey.value = null
}

loadProfile()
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
            v-if="profile.displayName"
            class="text-sm"
            data-test="account-display-name"
          >
            {{ profile.displayName }}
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

    <UModal
      v-model:open="isRegenerateModalOpen"
      :title="t('nuxtUiMongocamp.account.regenerateApiKey')"
      :ui="{ footer: ui.modal.footer }"
    >
      <template #body>
        <p>{{ t('nuxtUiMongocamp.account.confirmRegenerate') }}</p>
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
          @click="handleRegenerateApiKey"
        />
      </template>
    </UModal>
  </div>
</template>
