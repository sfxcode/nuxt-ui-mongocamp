<script setup lang='ts'>
import { consola } from 'consola'
import { computed, ref, reactive } from 'vue'
import { useI18n, useMongocampAuth, useMongocampPaths } from '#imports'
import { ACCOUNT_DISABLED_CODE, AUTH_LINK_INVALID_CODE, EMAIL_UNVERIFIED_CODE, readServerError } from '../utils/serverError'
import { statusOf } from '../utils/authFlows'
import { navigateTo, useCookie, useNuxtApp } from '#app'

const props = defineProps<{
  redirectPath?: string
  // hide the "Login" heading inside the card, e.g. when the page or the `header` slot already has one
  hideHeading?: boolean
  // 'email' (default) checks the user id as an email address; 'text' takes any MongoCamp user id (e.g. `admin`)
  userIdType?: 'email' | 'text'
  // server 3.0 with AUTH_PASSWORD_RESET=true: a "Forgot password?" link to `paths.resetPassword` (`MongocampResetPassword`)
  forgotPassword?: boolean
  // server 3.0 with AUTH_PASSWORDLESS=true: `true` adds "E-mail me a sign-in code" (code from the mail, or its link —
  // `MongocampLoginLink`), `'only'` offers nothing else
  passwordless?: boolean | 'only'
}>()

const { t } = useI18n()
const { login, requestLoginLink, loginWithLink } = useMongocampAuth()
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

// Passwordless (server 3.0): 'request' = the address, 'code' = the 6 digits of the mail (the mail's link logs in too)
const mode = ref<'password' | 'request' | 'code'>(props.passwordless === 'only' ? 'request' : 'password')
const codeEmail = ref('')
const requestData = ref({ email: loginMail.value ?? '' })
const codeData = ref({ code: '' })
const requestSchema = reactive([
  { $formkit: 'nuxtUIInput', name: 'email', label: t('nuxtUiMongocamp.login.email'), inputType: 'email', validation: 'required|email', ...fullWidth },
])
const codeSchema = reactive([
  {
    $formkit: 'nuxtUIInput',
    name: 'code',
    label: t('nuxtUiMongocamp.login.code'),
    inputMode: 'numeric',
    autocomplete: 'one-time-code',
    validation: 'required|matches:/^[0-9]{6}$/',
    validationMessages: { matches: t('nuxtUiMongocamp.login.codeFormat') },
    help: t('nuxtUiMongocamp.login.codeHelp'),
    ...fullWidth,
  },
])
const showHeading = computed(() => !props.hideHeading && mode.value !== 'password')

function switchMode(next: 'password' | 'request') {
  errorMessage.value = ''
  mode.value = next
}

async function passwordlessFailure(e: unknown, notOnKey: string) {
  if (statusOf(e) === 429) {
    const { retryAfter } = await readServerError(e)
    return retryAfter ? t('nuxtUiMongocamp.login.rateLimitedFor', { seconds: retryAfter }) : t('nuxtUiMongocamp.login.rateLimited')
  }
  if (statusOf(e) === 404) return t(notOnKey)
  const { code } = await readServerError(e)
  if (code === AUTH_LINK_INVALID_CODE) return t('nuxtUiMongocamp.login.codeInvalid')
  if (code === ACCOUNT_DISABLED_CODE) return t('nuxtUiMongocamp.login.accountDisabled')
  return t('nuxtUiMongocamp.login.error')
}

async function actionRequestCode() {
  errorMessage.value = ''
  const email = (requestData.value.email ?? '').trim()
  try {
    // always 202: the page cannot tell whether the address has an account
    await requestLoginLink(email)
    codeEmail.value = email
    codeData.value = { code: '' }
    mode.value = 'code'
  }
  catch (e) {
    errorMessage.value = await passwordlessFailure(e, 'nuxtUiMongocamp.login.passwordlessOff')
  }
}

async function actionLoginWithCode() {
  errorMessage.value = ''
  try {
    await loginWithLink({ email: codeEmail.value, code: (codeData.value.code ?? '').trim() })
    loginMail.value = codeEmail.value
    await nuxtApp.runWithContext(() => navigateTo(props.redirectPath ?? '/'))
  }
  catch (e) {
    errorMessage.value = await passwordlessFailure(e, 'nuxtUiMongocamp.login.passwordlessOff')
  }
}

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
        v-if="mode === 'password'"
        :data="data"
        :schema="schema"
        :submit-label="t('nuxtUiMongocamp.login.submit')"
        @data-saved="actionLogin"
      />
      <template v-else>
        <h3
          v-if="showHeading"
          data-mongocamp-part="heading"
        >
          {{ t('nuxtUiMongocamp.login.passwordlessHeading') }}
        </h3>
        <FUDataEdit
          v-if="mode === 'request'"
          :data="requestData"
          :schema="requestSchema"
          :submit-label="t('nuxtUiMongocamp.login.requestCode')"
          submit-icon="i-lucide-mail"
          data-test="passwordless-request"
          @data-saved="actionRequestCode"
        />
        <template v-else>
          <p
            class="text-sm text-muted"
            data-test="passwordless-sent"
          >
            {{ t('nuxtUiMongocamp.login.codeSent', { email: codeEmail }) }}
          </p>
          <FUDataEdit
            :data="codeData"
            :schema="codeSchema"
            :submit-label="t('nuxtUiMongocamp.login.submit')"
            data-test="passwordless-code"
            @data-saved="actionLoginWithCode"
          />
          <UButton
            :label="t('nuxtUiMongocamp.login.requestAgain')"
            variant="link"
            color="neutral"
            class="self-start px-0"
            @click="switchMode('request')"
          />
        </template>
      </template>
      <div
        v-if="errorMessage.length > 0"
        role="alert"
        class="mt-2 text-sm text-error font-medium"
      >
        {{ errorMessage }}
      </div>
      <div
        v-if="passwordless && passwordless !== 'only'"
        class="mt-2"
      >
        <UButton
          v-if="mode === 'password'"
          :label="t('nuxtUiMongocamp.login.usePasswordless')"
          icon="i-lucide-mail"
          variant="link"
          color="neutral"
          class="px-0"
          data-test="use-passwordless"
          @click="switchMode('request')"
        />
        <UButton
          v-else
          :label="t('nuxtUiMongocamp.login.usePassword')"
          icon="i-lucide-key-round"
          variant="link"
          color="neutral"
          class="px-0"
          data-test="use-password"
          @click="switchMode('password')"
        />
      </div>
      <ULink
        v-if="forgotPassword && mode === 'password'"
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
