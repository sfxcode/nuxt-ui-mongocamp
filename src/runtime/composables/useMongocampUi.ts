import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import { useAppConfig } from '#app'
import { resolveUi } from '../utils/uiTheme'
import type { MongocampUiTheme } from '../utils/uiTheme'

/**
 * The module's look from `app.config.ts` (key `ui` under `nuxtUiMongocamp`), merged over the defaults and checked. Reactive:
 * `updateAppConfig()` restyles the components without a reload. Components spread a role onto Nuxt UI
 * components (`v-bind="ui.iconButton"`, `h(UButton, { ...ui.value.iconButton, color: 'error' })`).
 */
export function useMongocampUi(): ComputedRef<MongocampUiTheme> {
  const appConfig = useAppConfig() as { nuxtUiMongocamp?: { ui?: unknown } }
  return computed(() => resolveUi(appConfig.nuxtUiMongocamp?.ui))
}
