<script setup lang='ts'>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { navigateTo, useI18n, useMongocampError, useMongocampRoles, useMongocampSession } from '#imports'
import { useMongocampUi } from '../composables/useMongocampUi'

const props = defineProps<{
  error: unknown
  title?: string
  // where "Log in again" goes after clearing the session; defaults to the module's `loginPath` option
  loginPath?: string
  // set by a parent that knows the request only fails because of the filter it sent (the server's 400)
  filterRejected?: boolean
}>()

const emit = defineEmits<{ retry: [], clearFilters: [] }>()

const { t } = useI18n()
const ui = useMongocampUi()
const { describeError, describeServerError } = useMongocampError()

const { invalidateSession } = useMongocampSession()
const { loginPath: configuredLoginPath } = useMongocampRoles()

// Starts with the synchronous description and is upgraded once the server's own `{ code, msg }` body has been read
// (a refused operator, an invalid filter, a 404 say what the server said). A newer error wins over a slow lookup.
const described = ref(describeError(props.error))
watch(() => props.error, async (error) => {
  described.value = describeError(error)
  const withServerText = await describeServerError(error)
  if (props.error === error) described.value = withServerText
}, { immediate: true })

const sessionGone = computed(() => described.value.kind === 'unauthorized')

// server 2.11: a 429 says how long to wait (Retry-After) — Retry stays disabled and counts down until then
const waitLeft = ref(0)
let countdown: ReturnType<typeof setInterval> | undefined
function stopCountdown() {
  if (countdown !== undefined) clearInterval(countdown)
  countdown = undefined
}
watch(() => described.value.retryAfter, (seconds) => {
  stopCountdown()
  waitLeft.value = seconds ?? 0
  if (!seconds) return
  countdown = setInterval(() => {
    waitLeft.value = Math.max(0, waitLeft.value - 1)
    if (waitLeft.value === 0) stopCountdown()
  }, 1000)
}, { immediate: true })
onBeforeUnmount(stopCountdown)

const description = computed(() => {
  if (props.filterRejected) {
    const reason = described.value.kind === 'invalid'
      ? ` ${t('nuxtUiMongocamp.errors.serverMessage', { message: described.value.message })}`
      // server 2.10: a field rule hides a field the filter uses — our own text names it
      : described.value.kind === 'accessDenied' ? ` ${described.value.message}` : ''
    return t('nuxtUiMongocamp.errors.filterRejected') + reason
  }
  // a plain 401 reads "session has expired"; server 3.0 may say why (account disabled, session ended for safety)
  if (sessionGone.value) return described.value.message
  return described.value.message
})

// server 2.5: the key of the server's log line for a failed answer — worth copying into a support request
async function copyRequestId() {
  if (!described.value.requestId) return
  try {
    await navigator.clipboard.writeText(described.value.requestId)
  }
  catch {
    // the id stays visible to copy by hand
  }
}

// The session has to be cleared *before* leaving: while the cookie still holds the dead token the app
// believes it is logged in, and a login page that redirects logged-in users would bounce straight back.
async function loginAgain() {
  await invalidateSession()
  await navigateTo(props.loginPath ?? configuredLoginPath)
}
</script>

<template>
  <UAlert
    v-if="error"
    class="mongocamp-error-alert"
    data-mongocamp-part="error"
    color="error"
    :variant="ui.alert.variant"
    icon="i-lucide-circle-alert"
    :title="filterRejected ? t('nuxtUiMongocamp.errors.filterRejectedTitle') : (title ?? t('nuxtUiMongocamp.errors.loadFailedTitle'))"
    :description="description"
  >
    <template
      v-if="described.requestId"
      #description
    >
      {{ description }}
      <span
        class="mt-1 flex items-center gap-1 text-xs"
        data-test="request-id"
      >
        {{ t('nuxtUiMongocamp.errors.requestId') }}
        <code class="font-mono">{{ described.requestId }}</code>
        <UButton
          icon="i-lucide-copy"
          v-bind="{ ...ui.compactButton, color: 'error' }"
          :aria-label="t('nuxtUiMongocamp.errors.copyRequestId')"
          data-test="copy-request-id"
          @click="copyRequestId"
        />
      </span>
    </template>
    <template #actions>
      <UButton
        v-if="filterRejected"
        :label="t('nuxtUiMongocamp.errors.clearFilters')"
        v-bind="{ ...ui.alertAction, color: 'error' }"
        icon="i-lucide-filter-x"
        @click="emit('clearFilters')"
      />
      <UButton
        v-else-if="sessionGone"
        :label="t('nuxtUiMongocamp.errors.loginAgain')"
        v-bind="{ ...ui.alertAction, color: 'error' }"
        icon="i-lucide-log-in"
        @click="loginAgain"
      />
      <UButton
        v-else
        :label="waitLeft > 0 ? t('nuxtUiMongocamp.errors.retryIn', { seconds: waitLeft }) : t('nuxtUiMongocamp.common.retry')"
        v-bind="{ ...ui.alertAction, color: 'error' }"
        icon="i-lucide-refresh-cw"
        :disabled="waitLeft > 0"
        data-test="error-retry"
        @click="emit('retry')"
      />
    </template>
  </UAlert>
</template>
