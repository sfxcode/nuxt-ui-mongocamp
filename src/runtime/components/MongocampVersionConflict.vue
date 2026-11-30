<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18n } from '#imports'
import { useMongocampUi } from '../composables/useMongocampUi'
import MongocampDocumentCompare from './MongocampDocumentCompare.vue'

// Server 2.3, a version conflict (409): someone changed the document while it was being edited. Shows the stored
// document next to what it becomes with the user's changes applied on top, names the fields both sides changed, and lets
// the user apply their changes anyway, discard them, or go back to editing. Presentational: the parent computes the merge
// (`utils/versionConflict.ts`) and does the saving.
withDefaults(defineProps<{
  /** The document as it is stored now (the 409's `current`). */
  stored: Record<string, unknown>
  /** The stored document with the user's changes applied — what "apply" will store. */
  merged: Record<string, unknown>
  /** Paths both sides changed; applying keeps the user's value there. */
  conflicts: string[]
  saving?: boolean
  error?: string
}>(), {
  saving: false,
  error: '',
})

const emit = defineEmits<{
  apply: []
  discard: []
}>()

const open = defineModel<boolean>('open', { default: false })

const { t } = useI18n()
const ui = useMongocampUi()
const onlyDifferences = ref(true)

watch(open, (isOpen) => {
  if (isOpen) onlyDifferences.value = true
})

function keepEditing() {
  open.value = false
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('nuxtUiMongocamp.versionConflict.title')"
    :dismissible="!saving"
    :ui="{ content: 'mongocamp-version-conflict ' + ui.modal.xl, footer: ui.modal.footer }"
  >
    <template #body>
      <UAlert
        :color="conflicts.length > 0 ? 'warning' : 'info'"
        :variant="ui.alert.variant"
        :icon="conflicts.length > 0 ? 'i-lucide-git-merge' : 'i-lucide-info'"
        :title="t('nuxtUiMongocamp.versionConflict.changedMeanwhile')"
        :description="conflicts.length > 0
          ? t('nuxtUiMongocamp.versionConflict.overlap', { fields: conflicts.join(', ') })
          : t('nuxtUiMongocamp.versionConflict.noOverlap')"
        data-test="conflict-summary"
      />
      <MongocampDocumentCompare
        v-model:only-differences="onlyDifferences"
        class="mt-4"
        :left="stored"
        :right="merged"
        :left-label="t('nuxtUiMongocamp.versionConflict.storedLabel')"
        :right-label="t('nuxtUiMongocamp.versionConflict.mergedLabel')"
      />
      <UAlert
        v-if="error"
        class="mt-3"
        color="error"
        :variant="ui.alert.variant"
        icon="i-lucide-circle-alert"
        :description="error"
        data-mongocamp-part="error"
      />
    </template>
    <template #footer>
      <UButton
        :label="t('nuxtUiMongocamp.versionConflict.keepEditing')"
        v-bind="ui.dialogCancel"
        :disabled="saving"
        data-test="conflict-keep-editing"
        @click="keepEditing"
      />
      <UButton
        :label="t('nuxtUiMongocamp.versionConflict.discard')"
        icon="i-lucide-undo-2"
        v-bind="ui.secondaryAction"
        :disabled="saving"
        data-test="conflict-discard"
        @click="emit('discard')"
      />
      <UButton
        :label="t('nuxtUiMongocamp.versionConflict.apply')"
        icon="i-lucide-git-merge"
        :color="conflicts.length > 0 ? 'warning' : 'primary'"
        :loading="saving"
        data-test="conflict-apply"
        @click="emit('apply')"
      />
    </template>
  </UModal>
</template>
