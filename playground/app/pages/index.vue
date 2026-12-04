<script setup>
const { isLoggedIn } = useMongocampAuth()

// signed in, or proxy mode (no login at all): straight to the app
if (isLoggedIn.value || useMongocampProxyMode()) {
  await navigateTo('/secured')
}
</script>

<template>
  <div class="flex flex-col items-center justify-center gap-4 pt-6">
    <!-- server 3.0 (plan 39): the playground's server has reset, login by e-mail and open registration switched on -->
    <MongocampLogin
      v-if="!isLoggedIn"
      redirect-path="/secured"
      user-id-type="text"
      forgot-password
      passwordless
    >
      <template #footer>
        <ULink
          to="/register"
          class="mt-2 block text-sm text-muted"
        >
          Create an account
        </ULink>
      </template>
    </MongocampLogin>
  </div>
</template>
