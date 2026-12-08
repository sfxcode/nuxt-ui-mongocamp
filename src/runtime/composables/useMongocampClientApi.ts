import { useRuntimeConfig } from '#app'
import { useMongocampApi, useMongocampStorage, useState } from '#imports'
import { ACT_AS_STATE_KEY, NO_ACT_AS, createActAsMiddleware, installActAsMiddleware } from '../utils/actAs'
import type { ActAsState } from '../utils/actAs'
import { installPermissionDeniedMiddleware } from '../utils/permissionDenied'
import { useMongocampProxyApi } from './useMongocampProxyApi'

// Drop-in for the dependency's `useMongocampApi()` that every other composable/component in
// this module should call instead: picks the browser-session client (the default) or this
// module's local-proxy client, based on the `useServerProxy` module option, so the same call
// sites work unmodified in either auth mode.
export function useMongocampClientApi() {
  const config = useRuntimeConfig()
  const useServerProxy = config.public.nuxtUiMongocampOptions?.useServerProxy ?? false
  if (useServerProxy) return useMongocampProxyApi()
  // session mode: a missing grant answers 401, which the dependency would take for a dead session and log the user out
  // for; the middleware turns exactly that 401 into the 403 it should be (utils/permissionDenied.ts)
  const apis = installPermissionDeniedMiddleware(useMongocampApi())
  // "write as another user" (administrators, useMongocampActAs): the header on writes while a target is set; the 401 of an
  // unknown target must not log the administrator out either (utils/actAs.ts)
  const state = useState<ActAsState>(ACT_AS_STATE_KEY, () => ({ ...NO_ACT_AS }))
  const storage = useMongocampStorage()
  return installActAsMiddleware(apis, createActAsMiddleware(
    () => state.value,
    () => storage.value?.profile?.user ?? '',
    () => {
      state.value = { ...NO_ACT_AS }
    },
  ))
}
