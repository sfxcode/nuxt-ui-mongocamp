import { useNuxtApp, useRuntimeConfig } from '#app'
import { minimatch } from 'minimatch'
import { useMongocampAuth, useMongocampStorage } from '#imports'
import { computed } from 'vue'
import { useMongocampProxyMode } from './useMongocampProxyMode'
import { withoutLocalePrefix } from '../utils/localePrefix'

export function useMongocampRoles() {
  const config = useRuntimeConfig()
  const { isLoggedIn } = useMongocampAuth()
  const state = useMongocampStorage()

  const notAllowedPath: string = config.public.nuxtUiMongocampOptions.notAllowedPath ?? '/'
  const logoutRedirectPath: string = config.public.nuxtUiMongocampOptions.logoutRedirectPath ?? '/'
  const logoutPath: string = config.public.nuxtUiMongocampOptions.logoutPath ?? '/logout'
  const loginPath: string = config.public.nuxtUiMongocampOptions.loginPath ?? '/'
  const managerRoles: string[] = config.public.nuxtUiMongocampOptions.managerRoles ?? []
  const securedRouteParts: string[] = config.public.nuxtUiMongocampOptions.securedRouteParts ?? []
  const managementRouteParts: string[] = config.public.nuxtUiMongocampOptions.managementRouteParts ?? []
  const adminRouteParts: string[] = config.public.nuxtUiMongocampOptions.adminRouteParts ?? []

  const isAdmin = computed(() => state.value?.profile?.isAdmin ?? false)
  const roles = computed(() => state.value?.profile?.roles ?? [])
  function matchesAnyRole(allowedRoles: string[]): boolean {
    return allowedRoles.some(role => roles.value.includes(role))
  }
  const isManager = computed(() => isAdmin.value || matchesAnyRole(managerRoles))

  // For navigation and other "show it or not" decisions. In server proxy mode there is no profile, so `isAdmin` /
  // `isManager` are false there — but the api key decides, exactly as `useMongocampAdminGate` and
  // `useMongocampPermissions` assume. The route checks below deliberately keep using `isAdmin` / `isManager`.
  const isProxyMode = useMongocampProxyMode()
  const canSeeAdmin = computed(() => isProxyMode || isAdmin.value)
  const canSeeManagement = computed(() => isProxyMode || isManager.value)

  function matchesAnyPattern(route: string, patterns: string[]): boolean {
    // A trailing-slash variant is also tried so a `/**` pattern covers the directory's own
    // index route (e.g. `/secured/**` matching `/secured` itself, not just `/secured/account`)
    // — minimatch treats `**` as requiring at least one more path segment otherwise.
    return patterns.some(pattern => minimatch(route, pattern) || minimatch(`${route}/`, pattern))
  }

  function isAllowedPath(route: string): boolean {
    // Always allowed, so the middleware's own redirect targets can never cause a loop.
    if (route === notAllowedPath || route === logoutRedirectPath || route === loginPath) {
      return true
    }
    if (!isLoggedIn.value && matchesAnyPattern(route, securedRouteParts)) {
      return false
    }
    else if (!isManager.value && matchesAnyPattern(route, managementRouteParts)) {
      return false
    }
    // only if not already disallowed
    else if (!isAdmin.value && matchesAnyPattern(route, adminRouteParts)) {
      return false
    }
    return true
  }

  // The locale codes of @nuxtjs/i18n (a dependency of this module): its default strategy serves every page under
  // `/<code>/…` too, and `/de/secured/admin` must be guarded like `/secured/admin`.
  const localeCodes = ((useNuxtApp().$i18n as { availableLocales?: string[] } | undefined)?.availableLocales) ?? []

  // A route is allowed only when both its own path and the path without a locale prefix are allowed — so neither
  // `/de/secured/**` (stripped: `/secured/**`) nor a pattern that names the prefix itself (`/de/**`) can be bypassed.
  function isAllowedPathForRoute(route: string): boolean {
    const unprefixed = withoutLocalePrefix(route, localeCodes)
    return unprefixed === route ? isAllowedPath(route) : isAllowedPath(route) && isAllowedPath(unprefixed)
  }

  // `/de/logout` logs out like `/logout`
  function isLogoutRoute(route: string): boolean {
    return route === logoutPath || withoutLocalePrefix(route, localeCodes) === logoutPath
  }

  return { isLoggedIn, isAdmin, isManager, isProxyMode, canSeeAdmin, canSeeManagement, notAllowedPath, logoutRedirectPath, logoutPath, loginPath, isAllowedPathForRoute, isLogoutRoute }
}
