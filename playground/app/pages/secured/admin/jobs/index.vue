<script setup>
const jobs = ref()
const toast = useToast()

// server 3.0 job queue (plan 39): demo jobs — one succeeds on its third attempt, one ends as a dead letter
async function enqueueDemo() {
  await $fetch('/api/playground/enqueue', { method: 'POST' })
  toast.add({ title: 'Two demo jobs are queued', color: 'success' })
  await jobs.value?.refresh()
}
</script>

<template>
  <div class="flex flex-col gap-8 p-4">
    <MongocampJobs
      ref="jobs"
      :auto-refresh="5"
    >
      <template #toolbar>
        <UButton
          icon="i-lucide-list-plus"
          label="Enqueue demo jobs"
          color="neutral"
          variant="outline"
          @click="enqueueDemo"
        />
      </template>
    </MongocampJobs>
  </div>
</template>
