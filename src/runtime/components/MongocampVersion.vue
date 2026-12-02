<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n, useMongocampProxyMode, useMongocampStorage, useMongocampSystem } from '#imports'
import { useNuxtApp } from '#app'
import { useMongocampUi } from '../composables/useMongocampUi'
import { coreVersionOf } from '../utils/serverInfo'

const props = withDefaults(defineProps<{
  /** Hide the MongoDB version badge (it is also hidden while the server cannot tell, e.g. before login). */
  hideDatabase?: boolean
}>(), { hideDatabase: false })

const { t } = useI18n()
const ui = useMongocampUi()
const { $mongocampVersion } = useNuxtApp()
const { getServerInfo, getCapabilities } = useMongocampSystem()
const state = useMongocampStorage()
const isProxyMode = useMongocampProxyMode()

// `$mongocampVersion` is provided by the module's runtime plugin as a Ref
const version = computed(() => $mongocampVersion.value)
// server 2.8: the core that runs; in the badge only when its version is not the application's, always in the tooltip
const core = computed(() => coreVersionOf(version.value))

// Both routes need a login (the version endpoint does not), so ask only once there is a session or in proxy mode, and
// never show an error. `GET /system/info` (the full version) is for administrators; everybody else gets the major
// version from `GET /system/capabilities`.
const mongoDbVersion = ref<string | null>(null)
// a token, not a profile: a logout blanks the session and keeps an empty profile
const canAsk = computed(() => !props.hideDatabase && (isProxyMode || !!state.value?.token))

async function loadDatabaseVersion(): Promise<string | null> {
  if (isProxyMode || state.value?.profile?.isAdmin === true) {
    try {
      const full = (await getServerInfo()).mongoDbVersion
      if (full) return full
    }
    catch {
      // fall back to the major version below
    }
  }
  try {
    const major = (await getCapabilities()).mongoDbMajor
    return major ? String(major) : null
  }
  catch {
    return null
  }
}

watch(canAsk, async (ask) => {
  mongoDbVersion.value = ask ? await loadDatabaseVersion() : null
}, { immediate: true })
</script>

<template>
  <span class="mongocamp-version inline-flex items-center gap-1.5">
    <UBadge
      v-if="version"
      color="primary"
      :variant="ui.badge.variant"
      icon="i-lucide-database"
      :title="core ? t('nuxtUiMongocamp.version.core', { name: core.name, version: core.version }) : undefined"
      data-testid="mongocamp-version"
    >
      {{ version.name }} v{{ version.version }}<template v-if="core?.differs">
        · core v{{ core.version }}
      </template>
    </UBadge>
    <UBadge
      v-else
      color="neutral"
      :variant="ui.badge.variant"
      icon="i-lucide-database-zap"
    >
      {{ t('nuxtUiMongocamp.version.unavailable') }}
    </UBadge>
    <UBadge
      v-if="mongoDbVersion"
      color="neutral"
      :variant="ui.badge.variant"
      icon="i-simple-icons-mongodb"
      data-testid="mongodb-version"
    >
      MongoDB {{ mongoDbVersion }}
    </UBadge>
  </span>
</template>
