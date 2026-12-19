<script setup lang="ts">
import { computed, h, ref, resolveComponent } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import { useI18n, useToast } from '#imports'
import { useMongocampAdminGate } from '../composables/useMongocampAdminGate'
import { useMongocampCollectionNames } from '../composables/useMongocampCollectionNames'
import { useMongocampError } from '../composables/useMongocampError'
import { useMongocampUi } from '../composables/useMongocampUi'
import { useMongocampWebhooks } from '../composables/useMongocampWebhooks'
import { actionsColumn } from '../utils/actionsColumn'
import { formatCount } from '../utils/serverInfo'
import {
  ALL_EVENTS, emptyWebhookForm, WEBHOOK_EVENTS, WEBHOOK_TIMEOUT_MAX_MS, WEBHOOK_TIMEOUT_MIN_MS, webhookForm, webhookFormProblems, webhookRequest,
  type DeliveryRow, type WebhookForm, type WebhookRow,
} from '../utils/webhooks'
import MongocampEmptyState from './MongocampEmptyState.vue'
import MongocampErrorAlert from './MongocampErrorAlert.vue'

// Outbound webhooks of server 3.0, for administrators: a signed POST per document event of the chosen collections,
// retried through the queue. The signing secret is answered only once, when the webhook is created. Webhooks declared in
// code are listed but cannot be changed here.
const props = withDefaults(defineProps<{
  hideHeading?: boolean
  hideRefresh?: boolean
}>(), {
  hideHeading: false,
  hideRefresh: false,
})

const emit = defineEmits<{
  // a webhook was created, changed or deleted, and the list was reloaded
  changed: []
}>()

const { t, locale } = useI18n()
const ui = useMongocampUi()
const toast = useToast()
const { blocked, message } = useMongocampAdminGate()
const webhooks = useMongocampWebhooks()
const collectionNames = useMongocampCollectionNames()
const { describeServerError } = useMongocampError()
const UBadge = resolveComponent('UBadge')
const UButton = resolveComponent('UButton')
const UTooltip = resolveComponent('UTooltip')

const rows = ref<WebhookRow[]>([])
const loading = ref(false)
const loadError = ref<unknown>(null)

async function refresh() {
  if (blocked.value) return
  loading.value = true
  try {
    rows.value = await webhooks.list()
    loadError.value = null
  }
  catch (e) {
    loadError.value = e
  }
  finally {
    loading.value = false
  }
}

// --- create / edit ---
const editing = ref<WebhookRow | null>(null)
const formOpen = ref(false)
const form = ref<WebhookForm>(emptyWebhookForm())
const original = ref<WebhookForm | undefined>(undefined)
const saving = ref(false)
const saveError = ref('')
const triedSave = ref(false)
const newSecret = ref('')
const problems = computed(() => webhookFormProblems(form.value))
const allEvents = computed({
  get: () => form.value.events.includes(ALL_EVENTS),
  set: (on: boolean) => {
    form.value.events = on ? [ALL_EVENTS] : [...WEBHOOK_EVENTS]
  },
})
const collectionItems = computed(() => [...new Set([...collectionNames.collections.value, ...form.value.collections])].sort())

function eventChecked(event: string): boolean {
  return form.value.events.includes(ALL_EVENTS) || form.value.events.includes(event)
}
function toggleEvent(event: string, on: boolean) {
  const events = form.value.events.filter(e => e !== ALL_EVENTS && e !== event)
  form.value.events = on ? [...events, event] : events
}

function openForm(row?: WebhookRow) {
  editing.value = row ?? null
  form.value = row ? webhookForm(row) : emptyWebhookForm()
  original.value = row ? webhookForm(row) : undefined
  saveError.value = ''
  triedSave.value = false
  newSecret.value = ''
  formOpen.value = true
  void collectionNames.load()
}

async function save() {
  triedSave.value = true
  if (problems.value.length || saving.value) return
  saving.value = true
  saveError.value = ''
  try {
    if (editing.value) {
      const changes = webhookRequest(form.value, original.value)
      if (Object.keys(changes).length) await webhooks.update(editing.value.id, changes)
      formOpen.value = false
      toast.add({ title: t('nuxtUiMongocamp.webhooks.saved'), color: 'success' })
    }
    else {
      const { secret } = await webhooks.create(webhookRequest(form.value))
      // the only time the server answers the secret: the dialog stays open to show it
      newSecret.value = secret
    }
    await refresh()
    emit('changed')
  }
  catch (e) {
    saveError.value = (await describeServerError(e, 'nuxtUiMongocamp.webhooks.saveFailed')).message
  }
  finally {
    saving.value = false
  }
}

async function copySecret() {
  await navigator.clipboard.writeText(newSecret.value)
  toast.add({ title: t('nuxtUiMongocamp.webhooks.secretCopied'), color: 'success' })
}

function closeForm() {
  formOpen.value = false
}

// --- delete ---
const toDelete = ref<WebhookRow | null>(null)
const deleting = ref(false)
const deleteError = ref('')
const deleteOpen = computed({
  get: () => toDelete.value !== null,
  set: (open: boolean) => {
    if (!open && !deleting.value) toDelete.value = null
  },
})

function askDelete(row: WebhookRow) {
  deleteError.value = ''
  toDelete.value = row
}

async function confirmDelete() {
  if (!toDelete.value || deleting.value) return
  deleting.value = true
  deleteError.value = ''
  try {
    await webhooks.remove(toDelete.value.id)
    toDelete.value = null
    await refresh()
    emit('changed')
  }
  catch (e) {
    deleteError.value = (await describeServerError(e)).message
  }
  finally {
    deleting.value = false
  }
}

// --- deliveries ---
const deliveriesOf = ref<WebhookRow | null>(null)
const deliveries = ref<DeliveryRow[]>([])
const deliveriesLoading = ref(false)
const deliveriesError = ref<unknown>(null)
const deliveriesOpen = computed({
  get: () => deliveriesOf.value !== null,
  set: (open: boolean) => {
    if (!open) deliveriesOf.value = null
  },
})

async function loadDeliveries() {
  if (!deliveriesOf.value) return
  deliveriesLoading.value = true
  try {
    deliveries.value = await webhooks.deliveries(deliveriesOf.value.id)
    deliveriesError.value = null
  }
  catch (e) {
    deliveriesError.value = e
  }
  finally {
    deliveriesLoading.value = false
  }
}

function openDeliveries(row: WebhookRow) {
  deliveriesOf.value = row
  deliveries.value = []
  void loadDeliveries()
}

// --- table ---
const time = (ms: number) => (ms ? new Date(ms).toLocaleString(locale.value) : '—')
const eventLabel = (event: string) => (event === ALL_EVENTS ? t('nuxtUiMongocamp.webhooks.allEvents') : event.replace('document:', ''))

function iconButton(icon: string, label: string, onClick: () => void, test: string, color?: string) {
  return h(UTooltip, { text: label }, () => h(UButton, {
    icon,
    ...ui.value.iconButton,
    ...(color ? { color } : {}),
    'aria-label': label,
    'data-test': test,
    onClick,
  }))
}

const columns = computed<TableColumn<WebhookRow>[]>(() => [
  {
    id: 'url',
    header: t('nuxtUiMongocamp.webhooks.columnUrl'),
    cell: ({ row }) => h('div', { class: 'flex flex-col gap-1' }, [
      h('span', { class: 'font-mono text-xs break-all' }, row.original.url),
      row.original.declared ? h(UBadge, { label: t('nuxtUiMongocamp.webhooks.declared'), color: 'neutral', ...ui.value.badge, class: 'self-start' }) : null,
    ]),
  },
  {
    id: 'events',
    header: t('nuxtUiMongocamp.webhooks.columnEvents'),
    cell: ({ row }) => h('div', { class: 'flex flex-wrap gap-1' }, row.original.events.map(event => h(UBadge, { label: eventLabel(event), color: 'primary', ...ui.value.badge }))),
  },
  {
    id: 'collections',
    header: t('nuxtUiMongocamp.webhooks.columnCollections'),
    cell: ({ row }) => row.original.collections.length
      ? h('span', row.original.collections.join(', '))
      : h('span', { class: 'text-muted' }, t('nuxtUiMongocamp.webhooks.allCollections')),
  },
  {
    id: 'state',
    header: t('nuxtUiMongocamp.webhooks.columnState'),
    cell: ({ row }) => {
      const { active, disabledAt, failures } = row.original
      const badge = h(UBadge, {
        'label': t(active ? 'nuxtUiMongocamp.webhooks.active' : disabledAt ? 'nuxtUiMongocamp.webhooks.switchedOff' : 'nuxtUiMongocamp.webhooks.inactive'),
        'color': active ? 'success' : disabledAt ? 'error' : 'neutral',
        ...ui.value.badge,
        'title': disabledAt ? t('nuxtUiMongocamp.webhooks.switchedOffHint', { time: time(disabledAt) }) : undefined,
        'data-test': 'webhook-state',
      })
      return h('div', { class: 'flex flex-col gap-1' }, [
        badge,
        failures ? h('span', { class: 'text-xs text-error tabular-nums' }, t('nuxtUiMongocamp.webhooks.failures', { count: formatCount(failures) })) : null,
      ])
    },
  },
  {
    ...actionsColumn(t('nuxtUiMongocamp.common.actions')),
    cell: ({ row }) => h('div', { 'class': 'flex justify-end gap-1', 'data-mongocamp-part': 'row-actions' }, [
      iconButton('i-lucide-history', t('nuxtUiMongocamp.webhooks.deliveries'), () => openDeliveries(row.original), 'webhook-deliveries'),
      row.original.declared ? null : iconButton('i-lucide-pencil', t('nuxtUiMongocamp.webhooks.edit'), () => openForm(row.original), 'webhook-edit'),
      row.original.declared ? null : iconButton('i-lucide-trash-2', t('nuxtUiMongocamp.webhooks.delete'), () => askDelete(row.original), 'webhook-delete', 'error'),
    ]),
  },
])

const deliveryColumns = computed<TableColumn<DeliveryRow>[]>(() => [
  { id: 'at', header: t('nuxtUiMongocamp.webhooks.columnAt'), cell: ({ row }) => h('span', { class: 'tabular-nums' }, time(row.original.at)) },
  { id: 'event', header: t('nuxtUiMongocamp.webhooks.columnEvent'), cell: ({ row }) => h('span', `${eventLabel(row.original.event)} · ${row.original.collection}`) },
  {
    id: 'result',
    header: t('nuxtUiMongocamp.webhooks.columnResult'),
    cell: ({ row }) => h('div', { class: 'flex flex-col gap-0.5' }, [
      h(UBadge, {
        'label': row.original.status ? String(row.original.status) : t('nuxtUiMongocamp.webhooks.noAnswer'),
        'color': row.original.ok ? 'success' : 'error',
        ...ui.value.badge,
        'class': 'self-start',
        'data-test': 'delivery-result',
      }),
      row.original.error ? h('span', { class: 'text-xs text-error break-words' }, row.original.error) : null,
    ]),
  },
  { id: 'attempt', header: t('nuxtUiMongocamp.webhooks.columnAttempt'), cell: ({ row }) => h('span', { class: 'tabular-nums' }, String(row.original.attempt)) },
  { id: 'duration', header: t('nuxtUiMongocamp.webhooks.columnDuration'), cell: ({ row }) => h('span', { class: 'tabular-nums text-muted' }, `${formatCount(row.original.durationMs)} ms`) },
])

if (!blocked.value) void refresh()

defineExpose({ refresh })
</script>

<template>
  <MongocampEmptyState
    v-if="blocked"
    class="mongocamp-webhooks"
    icon="i-lucide-shield-alert"
    :title="message"
    data-test="admin-only"
  />
  <div
    v-else
    class="mongocamp-webhooks flex flex-col gap-4"
  >
    <div class="flex items-center justify-between gap-4">
      <h2
        v-if="!hideHeading"
        data-mongocamp-part="heading"
        class="text-xl font-semibold"
      >
        {{ t('nuxtUiMongocamp.webhooks.heading') }}
      </h2>
      <div
        data-mongocamp-part="toolbar"
        class="ml-auto flex flex-wrap items-center justify-end gap-2"
      >
        <UTooltip
          v-if="!props.hideRefresh"
          :text="t('nuxtUiMongocamp.common.refresh')"
        >
          <UButton
            icon="i-lucide-refresh-cw"
            v-bind="ui.toolbarButton"
            :loading="loading"
            :aria-label="t('nuxtUiMongocamp.common.refresh')"
            @click="refresh"
          />
        </UTooltip>
        <slot name="toolbar" />
        <UButton
          icon="i-lucide-plus"
          :label="t('nuxtUiMongocamp.webhooks.add')"
          data-test="webhook-add"
          @click="openForm()"
        />
      </div>
    </div>
    <p class="text-sm text-muted">
      {{ t('nuxtUiMongocamp.webhooks.hint') }}
    </p>

    <MongocampErrorAlert
      :error="loadError"
      @retry="refresh"
    />

    <UTable
      data-mongocamp-part="table"
      :data="rows"
      :columns="columns"
      :loading="loading"
    >
      <template #empty>
        <MongocampEmptyState
          v-if="!loadError"
          data-mongocamp-part="empty"
          icon="i-lucide-webhook"
          :title="t('nuxtUiMongocamp.webhooks.empty')"
        />
      </template>
    </UTable>

    <UModal
      v-model:open="formOpen"
      :title="editing ? t('nuxtUiMongocamp.webhooks.editTitle') : t('nuxtUiMongocamp.webhooks.addTitle')"
      :dismissible="!saving"
      :ui="{ content: ui.modal.lg, footer: ui.modal.footer }"
    >
      <template #body>
        <div
          v-if="newSecret"
          class="flex flex-col gap-2"
          data-test="webhook-secret"
        >
          <p class="text-sm text-warning">
            {{ t('nuxtUiMongocamp.webhooks.secretOnce') }}
          </p>
          <div class="flex items-center gap-2">
            <UInput
              :model-value="newSecret"
              readonly
              class="flex-1 font-mono text-xs"
              :aria-label="t('nuxtUiMongocamp.webhooks.secret')"
            />
            <UButton
              icon="i-lucide-copy"
              :label="t('nuxtUiMongocamp.common.copy')"
              v-bind="ui.secondaryAction"
              @click="copySecret"
            />
          </div>
        </div>
        <div
          v-else
          class="flex flex-col gap-4"
        >
          <UFormField
            :label="t('nuxtUiMongocamp.webhooks.url')"
            :help="t('nuxtUiMongocamp.webhooks.urlHelp')"
            :error="triedSave && problems.find(p => p.startsWith('url')) ? t(`nuxtUiMongocamp.webhooks.problem.${problems.find(p => p.startsWith('url'))}`) : undefined"
            required
          >
            <UInput
              v-model="form.url"
              class="w-full"
              placeholder="https://hooks.example.org/orders"
              data-test="webhook-url"
            />
          </UFormField>
          <UFormField
            :label="t('nuxtUiMongocamp.webhooks.columnEvents')"
            :error="triedSave && problems.includes('events') ? t('nuxtUiMongocamp.webhooks.problem.events') : undefined"
          >
            <div class="flex flex-col gap-2">
              <UCheckbox
                v-model="allEvents"
                :label="t('nuxtUiMongocamp.webhooks.allEvents')"
                data-test="webhook-all-events"
              />
              <div class="flex flex-wrap gap-x-4 gap-y-1 pl-6">
                <UCheckbox
                  v-for="event in WEBHOOK_EVENTS"
                  :key="event"
                  :model-value="eventChecked(event)"
                  :disabled="allEvents"
                  :label="event"
                  @update:model-value="(on: boolean | 'indeterminate') => toggleEvent(event, on === true)"
                />
              </div>
            </div>
          </UFormField>
          <UFormField
            :label="t('nuxtUiMongocamp.webhooks.columnCollections')"
            :help="t('nuxtUiMongocamp.webhooks.collectionsHelp')"
          >
            <USelectMenu
              v-model="form.collections"
              :items="collectionItems"
              multiple
              :placeholder="t('nuxtUiMongocamp.webhooks.allCollections')"
              class="w-full"
              data-test="webhook-collections"
            />
          </UFormField>
          <USwitch
            v-model="form.includeDocuments"
            :label="t('nuxtUiMongocamp.webhooks.includeDocuments')"
            :description="t('nuxtUiMongocamp.webhooks.includeDocumentsHelp')"
          />
          <UFormField
            :label="t('nuxtUiMongocamp.webhooks.timeout')"
            :help="t('nuxtUiMongocamp.webhooks.timeoutHelp', { min: WEBHOOK_TIMEOUT_MIN_MS, max: formatCount(WEBHOOK_TIMEOUT_MAX_MS) })"
            :error="triedSave && problems.includes('timeout') ? t('nuxtUiMongocamp.webhooks.problem.timeout', { min: WEBHOOK_TIMEOUT_MIN_MS, max: formatCount(WEBHOOK_TIMEOUT_MAX_MS) }) : undefined"
          >
            <UInputNumber
              v-model="form.timeoutMs"
              :min="WEBHOOK_TIMEOUT_MIN_MS"
              :max="WEBHOOK_TIMEOUT_MAX_MS"
              :step="100"
              :placeholder="t('nuxtUiMongocamp.webhooks.timeoutDefault')"
              :format-options="{ useGrouping: false }"
              class="w-full"
              data-test="webhook-timeout"
            />
          </UFormField>
          <USwitch
            v-if="editing"
            v-model="form.active"
            :label="t('nuxtUiMongocamp.webhooks.active')"
            :description="editing.disabledAt ? t('nuxtUiMongocamp.webhooks.switchOnAgain') : undefined"
          />
          <UAlert
            v-if="saveError"
            color="error"
            :variant="ui.alert.variant"
            icon="i-lucide-circle-alert"
            :description="saveError"
          />
        </div>
      </template>
      <template #footer>
        <UButton
          v-if="newSecret"
          :label="t('nuxtUiMongocamp.common.dismiss')"
          @click="closeForm"
        />
        <template v-else>
          <UButton
            :label="t('nuxtUiMongocamp.common.cancel')"
            v-bind="ui.dialogCancel"
            :disabled="saving"
            @click="closeForm"
          />
          <UButton
            :label="editing ? t('nuxtUiMongocamp.common.saveChanges') : t('nuxtUiMongocamp.webhooks.create')"
            icon="i-lucide-save"
            :loading="saving"
            data-test="webhook-save"
            @click="save"
          />
        </template>
      </template>
    </UModal>

    <UModal
      v-model:open="deleteOpen"
      :title="t('nuxtUiMongocamp.webhooks.deleteTitle')"
      :dismissible="!deleting"
      :ui="{ footer: ui.modal.footer }"
    >
      <template #body>
        <p>{{ t('nuxtUiMongocamp.webhooks.confirmDelete', { url: toDelete?.url ?? '' }) }}</p>
        <UAlert
          v-if="deleteError"
          class="mt-3"
          color="error"
          :variant="ui.alert.variant"
          icon="i-lucide-circle-alert"
          :description="deleteError"
        />
      </template>
      <template #footer>
        <UButton
          :label="t('nuxtUiMongocamp.common.cancel')"
          v-bind="ui.dialogCancel"
          :disabled="deleting"
          @click="deleteOpen = false"
        />
        <UButton
          :label="t('nuxtUiMongocamp.common.delete')"
          v-bind="ui.dangerAction"
          :loading="deleting"
          data-test="webhook-confirm-delete"
          @click="confirmDelete"
        />
      </template>
    </UModal>

    <USlideover
      v-model:open="deliveriesOpen"
      :title="t('nuxtUiMongocamp.webhooks.deliveriesTitle')"
      :description="deliveriesOf?.url"
      :ui="{ content: ui.modal.xl }"
    >
      <template #body>
        <div
          class="flex flex-col gap-3"
          data-test="webhook-deliveries-list"
        >
          <div class="flex items-center justify-between gap-2">
            <p class="text-sm text-muted">
              {{ t('nuxtUiMongocamp.webhooks.deliveriesHint') }}
            </p>
            <UButton
              icon="i-lucide-refresh-cw"
              v-bind="ui.iconButton"
              :loading="deliveriesLoading"
              :aria-label="t('nuxtUiMongocamp.common.refresh')"
              @click="loadDeliveries"
            />
          </div>
          <MongocampErrorAlert
            :error="deliveriesError"
            @retry="loadDeliveries"
          />
          <UTable
            :data="deliveries"
            :columns="deliveryColumns"
            :loading="deliveriesLoading"
          >
            <template #empty>
              <MongocampEmptyState
                v-if="!deliveriesError"
                icon="i-lucide-send"
                :title="t('nuxtUiMongocamp.webhooks.noDeliveries')"
              />
            </template>
          </UTable>
        </div>
      </template>
    </USlideover>
  </div>
</template>
