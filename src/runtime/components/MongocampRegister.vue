<script setup lang='ts'>
import { computed, reactive, ref } from 'vue'
import { useI18n, useMongocampAuth, useMongocampError, useMongocampProxyMode, useMongocampRoles, useRoute } from '#imports'
import { authFlowFailure, minPasswordLength as cleanMinLength, tokenFromQuery } from '../utils/authFlows'
import { readServerError } from '../utils/serverError'
import { useMongocampUi } from '../composables/useMongocampUi'

// Server 3.0 registration (`AUTH_REGISTRATION=open` or `invite`). With `?token=` (the link of an invitation mail) the
// registration carries the invitation: the address counts as verified and the user gets the invitation's roles.
const props = defineProps<{
  hideHeading?: boolean
  // the server's AUTH_PASSWORD_MIN_LENGTH (default 8)
  minPasswordLength?: number
  // where "Log in" goes; defaults to the module's `loginPath` option
  loginPath?: string
}>()

const emit = defineEmits<{
  // the server took the registration (202 — it says the same for an address that exists, so nothing is revealed)
  registered: [{ email: string, invited: boolean }]
}>()

const { t } = useI18n()
const ui = useMongocampUi()
const route = useRoute()
const { register } = useMongocampAuth()
const { describeServerError } = useMongocampError()
const { loginPath: configuredLoginPath } = useMongocampRoles()
const isProxyMode = useMongocampProxyMode()

const inviteToken = computed(() => tokenFromQuery(route.query.token))
const minLength = computed(() => cleanMinLength(props.minPasswordLength))
const fullWidth = { outerClass: 'w-full', innerClass: 'w-full', class: 'w-full' }

const data = ref({ email: '', displayName: '', password: '', password_confirm: '' })
const errorMessage = ref('')
const done = ref<{ email: string, invited: boolean } | null>(null)

const schema = reactive([
  { $formkit: 'nuxtUIInput', name: 'email', label: t('nuxtUiMongocamp.register.email'), inputType: 'email', validation: 'required|email', ...fullWidth },
  { $formkit: 'nuxtUIInput', name: 'displayName', label: t('nuxtUiMongocamp.register.displayName'), validation: 'length:0,200', ...fullWidth },
  { $formkit: 'nuxtUIInput', name: 'password', label: t('nuxtUiMongocamp.register.password'), inputType: 'password', validation: `required|length:${minLength.value}`, help: t('nuxtUiMongocamp.register.passwordHelp', { min: minLength.value }), ...fullWidth },
  { $formkit: 'nuxtUIInput', name: 'password_confirm', label: t('nuxtUiMongocamp.register.passwordConfirm'), inputType: 'password', validation: 'required|confirm', validationLabel: t('nuxtUiMongocamp.register.passwordConfirm'), ...fullWidth },
])

async function submit() {
  errorMessage.value = ''
  // FormKit leaves an untouched optional input undefined
  const email = (data.value.email ?? '').trim()
  const displayName = (data.value.displayName ?? '').trim()
  const invited = inviteToken.value !== ''
  try {
    await register({
      email,
      password: data.value.password,
      ...(displayName ? { displayName } : {}),
      ...(invited ? { inviteToken: inviteToken.value } : {}),
    })
    done.value = { email, invited }
    data.value = { email: '', displayName: '', password: '', password_confirm: '' }
    emit('registered', { email, invited })
  }
  catch (e: unknown) {
    const failure = await authFlowFailure(e, describeServerError, t, 'nuxtUiMongocamp.register.notAvailable', async error => (await readServerError(error)).retryAfter)
    errorMessage.value = failure.invalidLink ? t('nuxtUiMongocamp.register.inviteInvalid') : failure.message
  }
}
</script>

<template>
  <div class="mongocamp-register flex flex-col items-center w-full">
    <UPageCard class="w-full max-w-md">
      <slot name="header" />
      <h3
        v-if="!hideHeading"
        data-mongocamp-part="heading"
        class="text-lg font-semibold"
      >
        {{ inviteToken ? t('nuxtUiMongocamp.register.headingInvite') : t('nuxtUiMongocamp.register.heading') }}
      </h3>
      <UAlert
        v-if="isProxyMode"
        v-bind="ui.alert"
        color="info"
        icon="i-lucide-info"
        :description="t('nuxtUiMongocamp.register.proxyMode')"
      />
      <div
        v-else-if="done"
        class="flex flex-col gap-3"
        data-test="register-done"
      >
        <UAlert
          v-bind="ui.alert"
          color="success"
          icon="i-lucide-mail-check"
          :description="done.invited ? t('nuxtUiMongocamp.register.doneInvite') : t('nuxtUiMongocamp.register.doneOpen', { email: done.email })"
        />
        <UButton
          :to="loginPath ?? configuredLoginPath"
          :label="t('nuxtUiMongocamp.register.toLogin')"
          icon="i-lucide-log-in"
          class="self-start"
        />
      </div>
      <template v-else>
        <p
          v-if="inviteToken"
          class="text-sm text-muted"
        >
          {{ t('nuxtUiMongocamp.register.inviteHint') }}
        </p>
        <FUDataEdit
          :data="data"
          :schema="schema"
          :submit-label="t('nuxtUiMongocamp.register.submit')"
          submit-icon="i-lucide-user-plus"
          @data-saved="submit"
        />
        <div
          v-if="errorMessage"
          role="alert"
          data-mongocamp-part="error"
          class="text-sm text-error font-medium"
        >
          {{ errorMessage }}
        </div>
      </template>
      <slot name="footer" />
    </UPageCard>
  </div>
</template>
