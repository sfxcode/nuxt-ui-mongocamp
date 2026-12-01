<script setup lang="ts">
import { computed, h, resolveComponent } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import type { Grant } from '@sfxcode/nuxt-mongocamp-server'
import { useI18n } from '#imports'
import { useMongocampUi } from '../composables/useMongocampUi'
import { grantKind } from '../utils/grantMatching'

// Read-only list of grants (used by the user and role detail drawers). Editing stays in MongocampRoleGrants.
// Collection grants and bucket grants (server 2.6: BUCKET / BUCKET_META open a bucket's files) are listed apart.
const props = defineProps<{
  grants: Grant[]
}>()

const { t } = useI18n()
const ui = useMongocampUi()

const UBadge = resolveComponent('UBadge')

const isBucketGrant = (grant: Grant) => {
  const kind = grantKind(grant)
  return kind === 'bucket' || kind === 'bucketMeta'
}
const collectionGrants = computed(() => props.grants.filter(grant => !isBucketGrant(grant)))
const bucketGrants = computed(() => props.grants.filter(isBucketGrant))

function flag(value: boolean) {
  return h(UBadge, {
    label: value ? t('nuxtUiMongocamp.common.yes') : t('nuxtUiMongocamp.common.no'),
    color: value ? 'success' : 'neutral',
    variant: ui.value.badge.variant,
  })
}

function columnsFor(section: 'collections' | 'buckets'): TableColumn<Grant>[] {
  return [
    { accessorKey: 'name', header: section === 'buckets' ? t('nuxtUiMongocamp.roleGrants.columnBucket') : t('nuxtUiMongocamp.roleGrants.columnCollection') },
    {
      accessorKey: 'grantType',
      header: t('nuxtUiMongocamp.roleGrants.columnType'),
      cell: ({ row }) => h(UBadge, {
        label: section === 'buckets'
          ? (grantKind(row.original) === 'bucketMeta' ? t('nuxtUiMongocamp.roleGrants.typeBucketMeta') : t('nuxtUiMongocamp.roleGrants.typeBucket'))
          : row.original.grantType,
        color: 'neutral',
        variant: ui.value.badge.variant,
      }),
    },
    { accessorKey: 'read', header: t('nuxtUiMongocamp.roleGrants.columnRead'), cell: ({ row }) => flag(row.original.read) },
    { accessorKey: 'write', header: t('nuxtUiMongocamp.roleGrants.columnWrite'), cell: ({ row }) => flag(row.original.write) },
    { accessorKey: 'administrate', header: t('nuxtUiMongocamp.roleGrants.columnAdmin'), cell: ({ row }) => flag(row.original.administrate) },
  ]
}
const collectionColumns = computed(() => columnsFor('collections'))
const bucketColumns = computed(() => columnsFor('buckets'))
</script>

<template>
  <div class="mongocamp-grant-list flex flex-col gap-3">
    <section data-test="grant-list-collections">
      <h4
        v-if="bucketGrants.length"
        class="text-sm font-semibold"
      >
        {{ t('nuxtUiMongocamp.roleGrants.sectionCollections') }}
      </h4>
      <UTable
        data-mongocamp-part="table"
        :data="collectionGrants"
        :columns="collectionColumns"
      >
        <template #empty>
          <MongocampEmptyState :title="t('nuxtUiMongocamp.empty.grants')" />
        </template>
      </UTable>
    </section>
    <section
      v-if="bucketGrants.length"
      data-test="grant-list-buckets"
    >
      <h4 class="text-sm font-semibold">
        {{ t('nuxtUiMongocamp.roleGrants.sectionBuckets') }}
      </h4>
      <UTable
        data-mongocamp-part="table"
        :data="bucketGrants"
        :columns="bucketColumns"
      />
    </section>
  </div>
</template>
