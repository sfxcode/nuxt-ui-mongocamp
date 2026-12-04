<template>
  <div class="flex flex-col gap-8 p-4">
    <MongocampWebhooks>
      <template #toolbar>
        <UTooltip text="The playground's own receiver: http://localhost:3000/api/playground/webhook (add ?fail=1 for failing deliveries)">
          <UIcon
            name="i-lucide-info"
            class="text-muted"
          />
        </UTooltip>
      </template>
    </MongocampWebhooks>
  </div>
</template>
