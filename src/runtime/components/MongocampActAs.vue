<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '#imports'
import { useMongocampUi } from '../composables/useMongocampUi'
import { useMongocampActAs } from '../composables/useMongocampActAs'
import useMongocampAdmin from '../composables/useMongocampAdmin'

// "Write as another user" for administrators (server 2.8 `X-AUTH-ACT-AS`, `useMongocampActAs`): pick a user and every
// write this app sends is attributed to them (`createdBy`/`owner`; the audit record names the administrator as `actedBy`).
// The permissions stay the administrator's — said next to the picker. Renders nothing for anyone who is not known to be an
// administrator (and in server proxy mode). The user list is asked on first open, never before.
const { t } = useI18n()
const ui = useMongocampUi()
const { target, active, available, set, clear } = useMongocampActAs()
const { listUsers } = useMongocampAdmin()

const users = ref<string[]>([])
const loaded = ref(false)
const loading = ref(false)
const loadFailed = ref(false)

const selected = computed({
  get: () => target.value || undefined,
  set: (value: string | undefined) => {
    if (value) set(value)
    else clear()
  },
})

async function loadUsers() {
  if (loaded.value || loading.value) return
  loading.value = true
  loadFailed.value = false
  try {
    const rows = await listUsers()
    users.value = rows.map(row => row.user).filter((name): name is string => typeof name === 'string' && name !== '').sort((a, b) => a.localeCompare(b))
    loaded.value = true
  }
  catch {
    loadFailed.value = true
  }
  finally {
    loading.value = false
  }
}

function onOpen(open: boolean) {
  if (open) void loadUsers()
}
</script>

<template>
  <div
    v-if="available"
    class="mongocamp-act-as flex flex-wrap items-center gap-2"
    data-mongocamp-part="toolbar"
  >
    <USelectMenu
      v-model="selected"
      :items="users"
      :loading="loading"
      :placeholder="t('nuxtUiMongocamp.actAs.placeholder')"
      :size="ui.controlSize"
      class="min-w-48"
      icon="i-lucide-user-pen"
      data-test="act-as-select"
      @update:open="onOpen"
    />
    <UBadge
      v-if="active"
      color="warning"
      :variant="ui.badge.variant"
      :label="t('nuxtUiMongocamp.actAs.active', { user: target })"
      icon="i-lucide-triangle-alert"
      data-test="act-as-active"
    />
    <UButton
      v-if="active"
      :label="t('nuxtUiMongocamp.actAs.clear')"
      icon="i-lucide-x"
      v-bind="ui.compactButton"
      data-test="act-as-clear"
      @click="clear"
    />
    <span
      class="text-xs text-muted"
      data-test="act-as-hint"
    >{{ t('nuxtUiMongocamp.actAs.hint') }}</span>
    <span
      v-if="loadFailed"
      class="text-xs text-error"
      data-test="act-as-load-failed"
    >{{ t('nuxtUiMongocamp.actAs.loadFailed') }}</span>
  </div>
</template>
