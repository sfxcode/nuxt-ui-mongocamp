<script setup lang='ts'>
import { computed, reactive, ref } from 'vue'
import { useI18n, useMongocampAuth, useMongocampError, useMongocampProxyMode, useMongocampRoles, useRoute } from '#imports'
import { authFlowFailure, minPasswordLength as cleanMinLength, tokenFromQuery } from '../utils/authFlows'
import { readServerError } from '../utils/serverError'
import { useMongocampUi } from '../composables/useMongocampUi'

// Server 3.0 (`AUTH_PASSWORD_RESET=true`): without `?token=` the "forgot password" request; with the token of the mailed
// link (`/reset-password?token=`) the new password. A reset ends every token and session of the user.
const props = defineProps<{
  hideHeading?: boolean
  // the server's AUTH_PASSWORD_MIN_LENGTH (default 8)
  minPasswordLength?: number
  // where "Log in" goes; defaults to the module's `loginPath` option
  loginPath?: string
}>()

const emit = defineEmits<{
  // the new password is set
  reset: []
}>()

const { t } = useI18n()
const ui = useMongocampUi()
const route = useRoute()
const { requestPasswordReset, resetPassword } = useMongocampAuth()
const { describeServerError } = useMongocampError()
const { loginPath: configuredLoginPath } = useMongocampRoles()
const isProxyMode = useMongocampProxyMode()

type State = 'request' | 'requested' | 'reset' | 'done'
const token = ref(tokenFromQuery(route.query.token))
const state = ref<State>(token.value ? 'reset' : 'request')
const errorMessage = ref('')
const minLength = computed(() => cleanMinLength(props.minPasswordLength))
const fullWidth = { outerClass: 'w-full', innerClass: 'w-full', class: 'w-full' }

const requestData = ref({ email: '' })
const requestSchema = reactive([
  { $formkit: 'nuxtUIInput', name: 'email', label: t('nuxtUiMongocamp.register.email'), inputType: 'email', validation: 'required|email', ...fullWidth },
])
const resetData = ref({ password: '', password_confirm: '' })
const resetSchema = reactive([
  { $formkit: 'nuxtUIInput', name: 'password', label: t('nuxtUiMongocamp.resetPassword.newPassword'), inputType: 'password', validation: `required|length:${minLength.value}`, help: t('nuxtUiMongocamp.register.passwordHelp', { min: minLength.value }), ...fullWidth },
  { $formkit: 'nuxtUIInput', name: 'password_confirm', label: t('nuxtUiMongocamp.register.passwordConfirm'), inputType: 'password', validation: 'required|confirm', validationLabel: t('nuxtUiMongocamp.register.passwordConfirm'), ...fullWidth },
])

const retryAfter = async (error: unknown) => (await readServerError(error)).retryAfter

async function request() {
  errorMessage.value = ''
  try {
    // FormKit leaves an untouched input undefined
    await requestPasswordReset((requestData.value.email ?? '').trim())
    state.value = 'requested'
  }
  catch (e: unknown) {
    errorMessage.value = (await authFlowFailure(e, describeServerError, t, 'nuxtUiMongocamp.resetPassword.notAvailable', retryAfter)).message
  }
}

async function reset() {
  errorMessage.value = ''
  try {
    await resetPassword(token.value, resetData.value.password ?? '')
    resetData.value = { password: '', password_confirm: '' }
    state.value = 'done'
    emit('reset')
  }
  catch (e: unknown) {
    const failure = await authFlowFailure(e, describeServerError, t, 'nuxtUiMongocamp.resetPassword.notAvailable', retryAfter)
    if (failure.invalidLink) {
      // the link is spent: ask for a new one right here
      token.value = ''
      state.value = 'request'
      errorMessage.value = t('nuxtUiMongocamp.resetPassword.linkInvalid')
      return
    }
    errorMessage.value = failure.message
  }
}
</script>

<template>
  <div class="mongocamp-reset-password flex flex-col items-center w-full">
    <UPageCard class="w-full max-w-md">
      <slot name="header" />
      <h3
        v-if="!hideHeading"
        data-mongocamp-part="heading"
        class="text-lg font-semibold"
      >
        {{ state === 'reset' || state === 'done' ? t('nuxtUiMongocamp.resetPassword.headingReset') : t('nuxtUiMongocamp.resetPassword.heading') }}
      </h3>
      <UAlert
        v-if="isProxyMode"
        v-bind="ui.alert"
        color="info"
        icon="i-lucide-info"
        :description="t('nuxtUiMongocamp.register.proxyMode')"
      />
      <UAlert
        v-else-if="state === 'requested'"
        v-bind="ui.alert"
        color="success"
        icon="i-lucide-mail-check"
        :description="t('nuxtUiMongocamp.resetPassword.requested')"
        data-test="reset-requested"
      />
      <div
        v-else-if="state === 'done'"
        class="flex flex-col gap-3"
        data-test="reset-done"
      >
        <UAlert
          v-bind="ui.alert"
          color="success"
          icon="i-lucide-key-round"
          :description="t('nuxtUiMongocamp.resetPassword.done')"
        />
        <UButton
          :to="props.loginPath ?? configuredLoginPath"
          :label="t('nuxtUiMongocamp.register.toLogin')"
          icon="i-lucide-log-in"
          class="self-start"
        />
      </div>
      <template v-else-if="state === 'reset'">
        <FUDataEdit
          :data="resetData"
          :schema="resetSchema"
          :submit-label="t('nuxtUiMongocamp.resetPassword.resetSubmit')"
          submit-icon="i-lucide-save"
          @data-saved="reset"
        />
      </template>
      <template v-else>
        <p class="text-sm text-muted">
          {{ t('nuxtUiMongocamp.resetPassword.requestHint') }}
        </p>
        <FUDataEdit
          :data="requestData"
          :schema="requestSchema"
          :submit-label="t('nuxtUiMongocamp.resetPassword.requestSubmit')"
          submit-icon="i-lucide-mail"
          @data-saved="request"
        />
      </template>
      <div
        v-if="errorMessage && !isProxyMode"
        role="alert"
        data-mongocamp-part="error"
        class="text-sm text-error font-medium"
      >
        {{ errorMessage }}
      </div>
      <slot name="footer" />
    </UPageCard>
  </div>
</template>
