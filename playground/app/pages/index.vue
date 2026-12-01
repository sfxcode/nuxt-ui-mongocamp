<script setup>
const { isLoggedIn } = useMongocampAuth()

// signed in, or proxy mode (no login at all): straight to the app
if (isLoggedIn.value || useMongocampProxyMode()) {
  await navigateTo('/secured')
}
</script>

<template>
  <div class="flex flex-col items-center justify-center gap-4 pt-6">
    <MongocampLogin
      v-if="!isLoggedIn"
      redirect-path="/secured"
      user-id-type="text"
    />
  </div>
</template>
