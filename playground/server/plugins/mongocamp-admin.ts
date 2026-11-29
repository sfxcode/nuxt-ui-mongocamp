import { definePlugin } from 'nitro'
import { useRuntimeConfig } from 'nitro/runtime-config'

// The embedded server creates the user `admin` with a random password (printed at the first start). The playground makes sure the
// user of its .env (MONGOCAMP_ADMIN_USER / MONGOCAMP_ADMIN_PASSWORD) exists as administrator with that password, so the login form
// and scripts/mongocamp-probe.mjs work against a fresh database. Does nothing with an external server (MONGOCAMP_EXTERNAL=true).
export default definePlugin(async () => {
  const config = useRuntimeConfig()
  const { userId, password } = (config.playgroundAdmin ?? {}) as { userId?: string, password?: string }
  if (!config.mongocampServer?.enabled || !userId || !password) {
    return
  }
  try {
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
      console.info(`[playground] created the administrator ${userId} of .env in the embedded database`)
    }
  }
  catch (error) {
    // a helper of the playground must never stop the application
    console.warn('[playground] could not prepare the administrator of .env:', error instanceof Error ? error.message : error)
  }
})
