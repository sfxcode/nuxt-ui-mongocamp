<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '#imports'
import {
  buildFilterQuery,
  countActiveConditions,
  operatorLabelKey,
  operatorsFor,
  valueCountFor,
} from '../utils/filterBuilder'
import type { FilterCondition, FilterFieldType, FilterGroup, FilterOperator } from '../utils/filterBuilder'
import { suggestionOptions, wantsSuggestions } from '../utils/filterSuggestions'
import { useMongocampUi } from '../composables/useMongocampUi'

const props = defineProps<{
  // the fields a condition can target, with the type that decides which operators it offers
  fields: { key: string, type: FilterFieldType }[]
  // optional: the values a text field really has, offered while typing an exact-match value. Asked for
  // when the value input is focused; the parent decides what to cache and may answer with [] (no
  // suggestions — e.g. too many distinct values to be useful). A rejection just means no suggestions.
  loadDistinct?: (field: string) => Promise<string[]>
}>()

// the draft being edited — the parent owns it so it survives the panel being hidden and shown
const model = defineModel<FilterGroup>({ required: true })

// `apply` carries the finished Lucene string ('' = no filter), so a parent never has to know the rules
const emit = defineEmits<{ apply: [query: string] }>()

const { t } = useI18n()
const ui = useMongocampUi()

let idCounter = 0
function newId(): string {
  return `filter-${Date.now()}-${idCounter++}`
}

const fieldTypes = computed<Record<string, FilterFieldType>>(() =>
  Object.fromEntries(props.fields.map(f => [f.key, f.type])),
)

const fieldItems = computed(() => props.fields.map(f => ({ label: f.key, value: f.key })))

function typeOf(field: string): FilterFieldType {
  return fieldTypes.value[field] ?? 'string'
}

function operatorItems(type: FilterFieldType) {
  return operatorsFor(type).map(operator => ({ label: t(operatorLabelKey(operator, type)), value: operator }))
}

const matchItems = computed(() => [
  { label: t('nuxtUiMongocamp.filterBuilder.matchAll'), value: 'all' },
  { label: t('nuxtUiMongocamp.filterBuilder.matchAny'), value: 'any' },
])

const query = computed(() => buildFilterQuery(model.value, fieldTypes.value))
const ignoredCount = computed(() => model.value.conditions.length - countActiveConditions(model.value, fieldTypes.value))

function setConditions(conditions: FilterCondition[]) {
  model.value = { ...model.value, conditions }
}

function updateCondition(index: number, patch: Partial<FilterCondition>) {
  setConditions(model.value.conditions.map((c, i) => (i === index ? { ...c, ...patch } : c)))
}

function addCondition() {
  const field = props.fields[0]
  if (!field) return
  setConditions([...model.value.conditions, { id: newId(), field: field.key, operator: operatorsFor(field.type)[0]! }])
}

function removeCondition(index: number) {
  setConditions(model.value.conditions.filter((_, i) => i !== index))
}

// a different field can be a different type, so its old operator and values may no longer make sense
function changeField(index: number, field: string) {
  const operators = operatorsFor(typeOf(field))
  const current = model.value.conditions[index]!
  updateCondition(index, {
    field,
    operator: operators.includes(current.operator) ? current.operator : operators[0]!,
    value: '',
    value2: '',
  })
}

// suggestions per field, filled the first time a value input of that field gets focus
const suggestions = ref<Record<string, string[]>>({})
const loading = new Set<string>()

async function ensureSuggestions(condition: FilterCondition) {
  if (!props.loadDistinct || !wantsSuggestions(typeOf(condition.field), condition.operator) || loading.has(condition.field)) return
  loading.add(condition.field)
  try {
    suggestions.value = { ...suggestions.value, [condition.field]: await props.loadDistinct(condition.field) }
  }
  catch {
    suggestions.value = { ...suggestions.value, [condition.field]: [] }
  }
  finally {
    loading.delete(condition.field)
  }
}

function listId(condition: FilterCondition): string | undefined {
  return props.loadDistinct && wantsSuggestions(typeOf(condition.field), condition.operator) ? `${condition.id}-suggestions` : undefined
}

function setMatch(match: 'all' | 'any') {
  model.value = { ...model.value, match }
}

function setNegate(negate: boolean) {
  model.value = { ...model.value, negate }
}

function apply() {
  emit('apply', query.value)
}

function clearAll() {
  setConditions([])
  emit('apply', '')
}
</script>

<template>
  <div class="mongocamp-filter-builder flex flex-col gap-3 rounded-md border border-default p-3">
    <p
      v-if="fields.length === 0"
      class="text-sm text-dimmed"
    >
      {{ t('nuxtUiMongocamp.filterBuilder.noFields') }}
    </p>

    <template v-else>
      <div
        v-if="model.conditions.length > 1"
        class="flex items-center gap-2 text-sm"
      >
        <span>{{ t('nuxtUiMongocamp.filterBuilder.matchLabel') }}</span>
        <USelect
          :model-value="model.match"
          :items="matchItems"
          :size="ui.controlSize"
          class="w-44"
          :aria-label="t('nuxtUiMongocamp.filterBuilder.matchLabel')"
          @update:model-value="(value: string) => setMatch(value as 'all' | 'any')"
        />
      </div>

      <UCheckbox
        v-if="model.conditions.length > 0"
        :model-value="model.negate ?? false"
        :label="t('nuxtUiMongocamp.filterBuilder.negate')"
        :description="t('nuxtUiMongocamp.filterBuilder.negateHint')"
        @update:model-value="(value: boolean | 'indeterminate') => setNegate(value === true)"
      />

      <p
        v-if="model.conditions.length === 0"
        class="text-sm text-dimmed"
      >
        {{ t('nuxtUiMongocamp.filterBuilder.noConditions') }}
      </p>

      <div
        v-for="(condition, index) in model.conditions"
        :key="condition.id"
        class="flex flex-wrap items-center gap-2"
      >
        <USelect
          :model-value="condition.field"
          :items="fieldItems"
          :size="ui.controlSize"
          class="w-44"
          :aria-label="t('nuxtUiMongocamp.filterBuilder.field')"
          @update:model-value="(value: string) => changeField(index, value)"
        />
        <USelect
          :model-value="condition.operator"
          :items="operatorItems(typeOf(condition.field))"
          :size="ui.controlSize"
          class="w-44"
          :aria-label="t('nuxtUiMongocamp.filterBuilder.operator')"
          @update:model-value="(value: string) => updateCondition(index, { operator: value as FilterOperator })"
        />
        <template v-if="valueCountFor(condition.operator) > 0">
          <UInput
            :model-value="condition.value ?? ''"
            :type="typeOf(condition.field) === 'date-time' ? 'date' : 'text'"
            :inputmode="typeOf(condition.field) === 'number' ? 'decimal' : undefined"
            :placeholder="condition.operator === 'oneOf' ? t('nuxtUiMongocamp.filterBuilder.listPlaceholder') : undefined"
            :list="listId(condition)"
            :size="ui.controlSize"
            class="w-48"
            :aria-label="t('nuxtUiMongocamp.filterBuilder.value')"
            @focus="ensureSuggestions(condition)"
            @update:model-value="(value: string | number | undefined) => updateCondition(index, { value: String(value ?? '') })"
          />
          <datalist
            v-if="listId(condition)"
            :id="listId(condition)"
          >
            <option
              v-for="option in suggestionOptions(suggestions[condition.field] ?? [], condition.operator, condition.value ?? '')"
              :key="option.value"
              :value="option.value"
              :label="option.label"
            />
          </datalist>
          <template v-if="valueCountFor(condition.operator) === 2">
            <span class="text-sm text-dimmed">{{ t('nuxtUiMongocamp.filterBuilder.and') }}</span>
            <UInput
              :model-value="condition.value2 ?? ''"
              :type="typeOf(condition.field) === 'date-time' ? 'date' : 'text'"
              :inputmode="typeOf(condition.field) === 'number' ? 'decimal' : undefined"
              :size="ui.controlSize"
              class="w-48"
              :aria-label="t('nuxtUiMongocamp.filterBuilder.valueTo')"
              @update:model-value="(value: string | number | undefined) => updateCondition(index, { value2: String(value ?? '') })"
            />
          </template>
        </template>
        <UButton
          icon="i-lucide-x"
          v-bind="ui.iconButton"
          :aria-label="t('nuxtUiMongocamp.filterBuilder.remove')"
          @click="removeCondition(index)"
        />
      </div>

      <p
        v-if="ignoredCount > 0"
        class="text-xs text-warning"
      >
        {{ t('nuxtUiMongocamp.filterBuilder.ignoredRows', { count: ignoredCount }, ignoredCount) }}
      </p>

      <div
        v-if="query"
        class="flex items-baseline gap-2 text-xs"
      >
        <span class="shrink-0 text-dimmed">{{ t('nuxtUiMongocamp.filterBuilder.query') }}</span>
        <code class="break-all font-mono">{{ query }}</code>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2">
        <UButton
          icon="i-lucide-plus"
          v-bind="ui.iconButton"
          :label="t('nuxtUiMongocamp.filterBuilder.addCondition')"
          @click="addCondition"
        />
        <div class="flex items-center gap-2">
          <UButton
            v-bind="ui.iconButton"
            :label="t('nuxtUiMongocamp.filterBuilder.clearAll')"
            @click="clearAll"
          />
          <UButton
            :size="ui.controlSize"
            :label="t('nuxtUiMongocamp.filterBuilder.apply')"
            @click="apply"
          />
        </div>
      </div>
    </template>
  </div>
</template>
