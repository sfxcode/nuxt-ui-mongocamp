<script setup lang='ts'>
import { onMounted, ref } from 'vue'
import { useI18n, useMongocampAuth, useMongocampError, useMongocampProxyMode, useMongocampRoles, useRoute } from '#imports'
import { navigateTo, useNuxtApp } from '#app'
import { authFlowFailure, tokenFromQuery } from '../utils/authFlows'
import { ACCOUNT_DISABLED_CODE, readServerError } from '../utils/serverError'
import { useMongocampUi } from '../composables/useMongocampUi'

// Server 3.0 (`AUTH_PASSWORDLESS=true`): the page of the mailed login link (`/login-link?token=`). It logs in once on
// mount (the link and the mail's code are one token — the first use ends both) and goes on like `MongocampLogin`.
const props = defineProps<{
  // where to go after the login (like MongocampLogin's `redirectPath`)
  redirectPath?: string
  // where "To the login" goes; defaults to the module's `loginPath` option
  loginPath?: string
  hideHeading?: boolean
}>()

const { t } = useI18n()
const ui = useMongocampUi()
const route = useRoute()
const nuxtApp = useNuxtApp()
const { loginWithLink } = useMongocampAuth()
const { describeServerError } = useMongocampError()
const { loginPath: configuredLoginPath } = useMongocampRoles()
const isProxyMode = useMongocampProxyMode()

const token = tokenFromQuery(route.query.token)
const working = ref(token !== '' && !isProxyMode)
const errorMessage = ref(token || isProxyMode ? '' : t('nuxtUiMongocamp.loginLink.missing'))

onMounted(async () => {
  if (!working.value) return
  try {
    await loginWithLink({ token })
    await nuxtApp.runWithContext(() => navigateTo(props.redirectPath ?? '/'))
  }
  catch (e: unknown) {
    const { code, retryAfter } = await readServerError(e)
    const failure = await authFlowFailure(e, describeServerError, t, 'nuxtUiMongocamp.login.passwordlessOff', async () => retryAfter)
    errorMessage.value = failure.invalidLink
      ? t('nuxtUiMongocamp.loginLink.invalid')
      : code === ACCOUNT_DISABLED_CODE ? t('nuxtUiMongocamp.login.accountDisabled') : failure.message
    working.value = false
  }
})
</script>

<template>
  <div class="mongocamp-login-link flex flex-col items-center w-full">
    <UPageCard class="w-full max-w-md">
      <slot name="header" />
      <h3
        v-if="!hideHeading"
        data-mongocamp-part="heading"
        class="text-lg font-semibold"
      >
        {{ t('nuxtUiMongocamp.loginLink.heading') }}
      </h3>
      <UAlert
        v-if="isProxyMode"
        v-bind="ui.alert"
        color="info"
        icon="i-lucide-info"
        :description="t('nuxtUiMongocamp.register.proxyMode')"
      />
      <div
        v-else-if="working"
        class="flex items-center gap-2 text-sm text-muted"
        data-test="login-link-working"
      >
        <UIcon
          name="i-lucide-loader-circle"
          class="animate-spin"
        />
        {{ t('nuxtUiMongocamp.loginLink.working') }}
      </div>
      <div
        v-else
        class="flex flex-col gap-3"
      >
        <div
          role="alert"
          data-mongocamp-part="error"
          class="text-sm text-error font-medium"
        >
          {{ errorMessage }}
        </div>
        <UButton
          :to="props.loginPath ?? configuredLoginPath"
          :label="t('nuxtUiMongocamp.loginLink.toLogin')"
          icon="i-lucide-log-in"
          class="self-start"
        />
      </div>
      <slot name="footer" />
    </UPageCard>
  </div>
</template>
