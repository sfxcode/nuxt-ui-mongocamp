<script setup>
const route = useRoute()
const bucketName = route.params.bucket_name
// server 2.11: the declared bucket `avatars` (server/mongocamp/buckets/avatars.ts) has image presets — the server does not
// announce them, so the page names them
const presets = bucketName === 'avatars' ? { thumbnail: 'thumb', preview: 'preview' } : {}

definePageMeta({ layout: 'collection' })
</script>

<template>
  <div class="flex flex-col gap-8 p-4">
    <h2 class="text-xl font-semibold">
      {{ bucketName }}
    </h2>
    <MongocampBucketFiles
      :bucket-name="bucketName"
      :thumbnail-preset="presets.thumbnail"
      :preview-preset="presets.preview"
    />
  </div>
</template>
