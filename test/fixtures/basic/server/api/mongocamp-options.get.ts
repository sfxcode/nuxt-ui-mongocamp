import { defineHandler } from 'h3'
import { useRuntimeConfig } from 'nitro/runtime-config'

export default defineHandler(() => {
  return useRuntimeConfig().public.nuxtUiMongocampOptions
})
