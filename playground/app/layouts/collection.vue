<script setup lang="ts">
// Admin shell for collection and bucket pages: the default layout's frame plus a collection sidebar.
const { isLoggedIn } = useMongocampAuth()
// proxy mode has no login: the server's api key decides, so the shell shows without a session
const isProxyMode = useMongocampProxyMode()
const hasShell = computed(() => isLoggedIn.value || isProxyMode)
const items = useNavItems()
const breadcrumbs = useMongocampBreadcrumbs()
</script>

<template>
  <div class="flex min-h-full">
    <nav
      v-if="hasShell"
      class="sticky top-16 hidden h-[calc(100vh-4rem)] w-52 shrink-0 border-r border-(--ui-border) p-3 lg:block"
    >
      <UNavigationMenu
        orientation="vertical"
        :items="items"
        class="w-full"
      />
      <MongocampServerStatus class="mt-4 border-t border-default px-2.5 pt-3" />
    </nav>
    <aside class="sticky top-16 hidden h-[calc(100vh-4rem)] w-56 shrink-0 overflow-y-auto border-r border-(--ui-border) p-3 xl:block">
      <CollectionSidebar />
    </aside>
    <div class="flex-1 min-w-0">
      <MongocampCommandPalette v-if="hasShell" />
      <!-- the sidebar needs width; below xl the same list sits above the page -->
      <UContainer class="xl:hidden">
        <details class="pt-3">
          <summary class="cursor-pointer text-sm text-dimmed">
            Collections
          </summary>
          <div class="pt-2">
            <CollectionSidebar />
          </div>
        </details>
      </UContainer>
      <UContainer>
        <UBreadcrumb
          v-if="hasShell"
          :items="breadcrumbs"
          class="pt-3"
        />
        <slot />
      </UContainer>
    </div>
  </div>
</template>
