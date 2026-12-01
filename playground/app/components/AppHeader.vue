<script setup lang="ts">
const { isLoggedIn } = useMongocampAuth()
// proxy mode has no login: the server's api key decides, so the shell shows without a session
const isProxyMode = useMongocampProxyMode()
const hasShell = computed(() => isLoggedIn.value || isProxyMode)
const items = useNavItems()
const { locale, setLocale } = useI18n()
</script>

<template>
  <UHeader title="Nuxt UI MongoCamp">
    <template #right>
      <UButton
        :label="locale.toUpperCase()"
        icon="i-lucide-languages"
        color="neutral"
        variant="ghost"
        aria-label="Switch language"
        @click="setLocale(locale === 'en' ? 'de' : 'en')"
      />
      <UColorModeButton />
      <UButton
        v-if="isLoggedIn"
        label="Logout"
        icon="i-lucide-log-out"
        color="neutral"
        variant="ghost"
        to="/logout"
      />
    </template>

    <template #body>
      <UNavigationMenu
        v-if="hasShell"
        orientation="vertical"
        :items="items"
        class="-mx-2.5"
      />
    </template>
  </UHeader>
</template>
