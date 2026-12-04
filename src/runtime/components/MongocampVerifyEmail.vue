<script setup lang='ts'>
import { onMounted, reactive, ref } from 'vue'
import { useI18n, useMongocampAuth, useMongocampError, useMongocampProxyMode, useMongocampRoles, useRoute } from '#imports'
import { authFlowFailure, tokenFromQuery } from '../utils/authFlows'
import { readServerError } from '../utils/serverError'
import { useMongocampUi } from '../composables/useMongocampUi'

// Server 3.0: the page of the verification link (`/verify-email?token=`). With a token it verifies once on mount; without
// one, or when the link is used or expired (400, code 4403), it offers to mail a new link.
const props = defineProps<{
  hideHeading?: boolean
  // where "Log in" goes; defaults to the module's `loginPath` option
  loginPath?: string
}>()

const emit = defineEmits<{
  verified: []
}>()

const { t } = useI18n()
const ui = useMongocampUi()
const route = useRoute()
const { verifyEmail, requestEmailVerification } = useMongocampAuth()
const { describeServerError } = useMongocampError()
const { loginPath: configuredLoginPath } = useMongocampRoles()
const isProxyMode = useMongocampProxyMode()

type State = 'verifying' | 'verified' | 'request' | 'requested'
const token = tokenFromQuery(route.query.token)
const state = ref<State>(token && !isProxyMode ? 'verifying' : 'request')
const errorMessage = ref('')
const data = ref({ email: '' })
const fullWidth = { outerClass: 'w-full', innerClass: 'w-full', class: 'w-full' }
const schema = reactive([
  { $formkit: 'nuxtUIInput', name: 'email', label: t('nuxtUiMongocamp.register.email'), inputType: 'email', validation: 'required|email', ...fullWidth },
])

const retryAfter = async (error: unknown) => (await readServerError(error)).retryAfter

onMounted(async () => {
  if (state.value !== 'verifying') return
  try {
    await verifyEmail(token)
    state.value = 'verified'
    emit('verified')
  }
  catch (e: unknown) {
    const failure = await authFlowFailure(e, describeServerError, t, 'nuxtUiMongocamp.verifyEmail.notAvailable', retryAfter)
    errorMessage.value = failure.invalidLink ? t('nuxtUiMongocamp.verifyEmail.linkInvalid') : failure.message
    state.value = 'request'
  }
})

async function requestLink() {
  errorMessage.value = ''
  try {
    await requestEmailVerification((data.value.email ?? '').trim())
    state.value = 'requested'
  }
  catch (e: unknown) {
    errorMessage.value = (await authFlowFailure(e, describeServerError, t, 'nuxtUiMongocamp.verifyEmail.notAvailable', retryAfter)).message
  }
}
</script>

<template>
  <div class="mongocamp-verify-email flex flex-col items-center w-full">
    <UPageCard class="w-full max-w-md">
      <slot name="header" />
      <h3
        v-if="!hideHeading"
        data-mongocamp-part="heading"
        class="text-lg font-semibold"
      >
        {{ t('nuxtUiMongocamp.verifyEmail.heading') }}
      </h3>
      <UAlert
        v-if="isProxyMode"
        v-bind="ui.alert"
        color="info"
        icon="i-lucide-info"
        :description="t('nuxtUiMongocamp.register.proxyMode')"
      />
      <div
        v-else-if="state === 'verifying'"
        class="flex items-center gap-2 text-sm text-muted"
        data-test="verify-working"
      >
        <UIcon
          name="i-lucide-loader-circle"
          class="animate-spin"
        />
        {{ t('nuxtUiMongocamp.verifyEmail.verifying') }}
      </div>
      <div
        v-else-if="state === 'verified'"
        class="flex flex-col gap-3"
        data-test="verify-done"
      >
        <UAlert
          v-bind="ui.alert"
          color="success"
          icon="i-lucide-badge-check"
          :description="t('nuxtUiMongocamp.verifyEmail.verified')"
        />
        <UButton
          :to="props.loginPath ?? configuredLoginPath"
          :label="t('nuxtUiMongocamp.register.toLogin')"
          icon="i-lucide-log-in"
          class="self-start"
        />
      </div>
      <UAlert
        v-else-if="state === 'requested'"
        v-bind="ui.alert"
        color="success"
        icon="i-lucide-mail-check"
        :description="t('nuxtUiMongocamp.verifyEmail.requested')"
        data-test="verify-requested"
      />
      <template v-else>
        <p class="text-sm text-muted">
          {{ t('nuxtUiMongocamp.verifyEmail.requestHint') }}
        </p>
        <FUDataEdit
          :data="data"
          :schema="schema"
          :submit-label="t('nuxtUiMongocamp.verifyEmail.requestSubmit')"
          submit-icon="i-lucide-mail"
          @data-saved="requestLink"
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
