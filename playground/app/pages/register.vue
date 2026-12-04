<template>
  <div class="flex flex-col items-center gap-4 pt-6">
    <MongocampRegister>
      <template #footer>
        <ULink
          to="/"
          class="mt-2 text-sm text-muted"
        >
          Back to the login
        </ULink>
      </template>
    </MongocampRegister>
    <p class="text-xs text-muted">
      The confirmation link is printed in the console of the dev server.
    </p>
  </div>
</template>
