<script setup>
const paths = useMongocampPaths()
</script>

<template>
  <div class="flex flex-col gap-8 p-4">
    <h1 class="text-2xl font-semibold">
      Admin
    </h1>
    <div class="flex gap-4">
      <UButton
        label="Users"
        icon="i-lucide-users"
        to="/secured/admin/users"
        variant="outline"
        size="lg"
      />
      <UButton
        label="Roles"
        icon="i-lucide-shield"
        to="/secured/admin/roles"
        variant="outline"
        size="lg"
      />
      <UButton
        label="Permissions"
        icon="i-lucide-key-round"
        to="/secured/admin/permissions"
        variant="outline"
        size="lg"
      />
      <UButton
        label="Overview"
        icon="i-lucide-gauge"
        to="/secured/admin/overview"
        variant="outline"
        size="lg"
      />
      <UButton
        label="Collections"
        icon="i-lucide-database"
        :to="paths.collections"
        variant="outline"
        size="lg"
      />
      <UButton
        label="Jobs"
        icon="i-lucide-clock"
        to="/secured/admin/jobs"
        variant="outline"
        size="lg"
      />
      <UButton
        label="Databases"
        icon="i-lucide-server"
        to="/secured/admin/databases"
        variant="outline"
        size="lg"
      />
    </div>
  </div>
</template>
