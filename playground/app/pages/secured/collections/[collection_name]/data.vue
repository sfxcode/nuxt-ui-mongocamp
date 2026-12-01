<script setup>
const route = useRoute()
const collectionName = route.params.collection_name
// a lookup link ("orders of this customer") opens the table filtered: `?filter=<lucene>` (and `?matchCase=true`)
const filter = computed(() => (typeof route.query.filter === 'string' && route.query.filter !== '' ? route.query.filter : undefined))
const matchCase = computed(() => route.query.matchCase === 'true')

const paths = useMongocampPaths()

definePageMeta({ layout: 'collection' })
</script>

<template>
  <div class="flex flex-col gap-8 p-4">
    <CollectionTabs :collection-name="collectionName" />
    <MongocampCollectionData
      :collection-name="collectionName"
      :initial-filter="filter"
      :initial-match-case="matchCase"
      :aggregate-path="paths.collections"
    />
  </div>
</template>
