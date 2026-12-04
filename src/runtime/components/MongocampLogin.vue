<script setup lang='ts'>
import { consola } from 'consola'
import { ref, reactive } from 'vue'
import { useI18n, useMongocampAuth, useMongocampPaths } from '#imports'
import { ACCOUNT_DISABLED_CODE, EMAIL_UNVERIFIED_CODE, readServerError } from '../utils/serverError'
import { navigateTo, useCookie, useNuxtApp } from '#app'

const props = defineProps<{
  redirectPath?: string
  // hide the "Login" heading inside the card, e.g. when the page or the `header` slot already has one
  hideHeading?: boolean
  // 'email' (default) checks the user id as an email address; 'text' takes any MongoCamp user id (e.g. `admin`)
  userIdType?: 'email' | 'text'
  // server 3.0 with AUTH_PASSWORD_RESET=true: a "Forgot password?" link to `paths.resetPassword` (`MongocampResetPassword`)
  forgotPassword?: boolean
}>()

const { t } = useI18n()
const { login } = useMongocampAuth()
const errorMessage = ref('')
const nuxtApp = useNuxtApp()
const paths = useMongocampPaths()

const loginMail = useCookie('mongocamp_login', { maxAge: 30 * 24 * 60 * 60 })

const data = ref({ userId: loginMail.value, password: '' })
// The inputs fill the card: FormKit's wrappers and the input itself would otherwise keep their intrinsic width
const fullWidth = { outerClass: 'w-full', innerClass: 'w-full', class: 'w-full' }

const schema = reactive(
  [
    ...(props.hideHeading
      ? []
      : [{
          $el: 'h3',
          attrs: { 'data-mongocamp-part': 'heading' },
          children: t('nuxtUiMongocamp.login.heading'),
        }]),
    {
      $formkit: 'nuxtUIInput',
      name: 'userId',
      label: props.userIdType === 'text' ? t('nuxtUiMongocamp.login.user') : t('nuxtUiMongocamp.login.email'),
      validation: props.userIdType === 'text' ? 'required' : 'required|email',
      ...fullWidth,
    },
    {
      $formkit: 'nuxtUIInput',
      name: 'password',
      label: t('nuxtUiMongocamp.login.password'),
      inputType: 'password',
      validation: 'required|length:3',
      ...fullWidth,
    },
  ],
)

async function actionLogin() {
  errorMessage.value = ''
  const loginId = data.value?.userId || ''
  try {
    await login(loginId, data.value?.password)
    loginMail.value = loginId
    // `login` is a plain function reference (not a statically-recognized composable call), so
    // Nuxt's unctx build transform doesn't wrap this await — the Nuxt app context is lost by
    // the time it resolves, and a bare navigateTo() here silently no-ops. runWithContext
    // restores it explicitly around the composable call that actually needs it.
    await nuxtApp.runWithContext(() => navigateTo(props.redirectPath ?? '/'))
  }
  catch (e) {
    consola.log(e)
    // server 2.11 RATE_LIMIT_LOGIN: after too many failed logins even the right password is refused (429) for a while
    if ((e as { response?: { status?: number } } | null)?.response?.status === 429) {
      const { retryAfter } = await readServerError(e)
      errorMessage.value = retryAfter
        ? t('nuxtUiMongocamp.login.rateLimitedFor', { seconds: retryAfter })
        : t('nuxtUiMongocamp.login.rateLimited')
      return
    }
    // server 3.0: a disabled account (401 4013) and an unverified address (403 4035, AUTH_REQUIRE_VERIFIED_EMAIL) say so —
    // only after the right password, so they reveal nothing to a guesser
    const { code } = await readServerError(e)
    if (code === ACCOUNT_DISABLED_CODE) {
      errorMessage.value = t('nuxtUiMongocamp.login.accountDisabled')
      return
    }
    if (code === EMAIL_UNVERIFIED_CODE) {
      errorMessage.value = t('nuxtUiMongocamp.login.emailUnverified')
      return
    }
    errorMessage.value = t('nuxtUiMongocamp.login.error')
  }
}
</script>

<template>
  <div class="mongocamp-login flex flex-col items-center justify-center gap-4 p-4 w-full">
    <UPageCard class="w-full max-w-md">
      <!-- above the form: a logo, a title, a hint -->
      <slot name="header" />
      <FUDataEdit
        :data="data"
        :schema="schema"
        :submit-label="t('nuxtUiMongocamp.login.submit')"
        @data-saved="actionLogin"
      />
      <div
        v-if="errorMessage.length > 0"
        role="alert"
        class="mt-2 text-sm text-error font-medium"
      >
        {{ errorMessage }}
      </div>
      <ULink
        v-if="forgotPassword"
        :to="paths.resetPassword"
        class="mt-2 inline-block text-sm text-muted hover:text-default"
        data-test="forgot-password"
      >
        {{ t('nuxtUiMongocamp.login.forgotPassword') }}
      </ULink>
      <!-- below the form and its error: links, legal text -->
      <slot name="footer" />
    </UPageCard>
  </div>
</template>
