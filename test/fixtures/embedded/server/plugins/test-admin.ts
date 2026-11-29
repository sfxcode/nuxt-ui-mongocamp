import { definePlugin } from 'nitro'
import { useRuntimeConfig } from 'nitro/runtime-config'

// Same as the playground's mongocamp-admin plugin: makes sure the fixture's administrator exists with a known password.
export default definePlugin(async () => {
  const { userId, password } = useRuntimeConfig().testAdmin as { userId: string, password: string }
  const core = await useMongocampCore()
  const holder = core.context.auth.mongoHolder
  if (!holder) {
    return
  }
  if (await holder.findUserOption(userId)) {
    await holder.updatePassword(userId, password)
  }
  else {
    await holder.addUser({ userId, password, apiKey: null, roles: ['adminRole'] })
  }
})
